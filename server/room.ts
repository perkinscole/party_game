import { randomInt, randomUUID } from 'node:crypto';
import {
  BUTTONS, CLOSE_KICKED, CLOSE_REPLACED, FACE_PREFIX, MAX_FACE_BYTES, MAX_NAME, MAX_PLAYERS,
} from '../shared/protocol.ts';
import { FILL_TO, NEEDS } from '../shared/tuning.ts';
import type {
  Game, HostToServer, PhoneToServer, PlayerInfo, ServerToHost, ServerToPhone,
} from '../shared/protocol.ts';
import { Bot, BOT_NAMES } from './bots.ts';
import type { Content } from './content.ts';
import { DEFAULT_TIMES, Show } from './show.ts';
import type { Times } from './show.ts';

/** The part of a WebSocket the room needs. */
export interface Socket {
  send(data: string): void;
  close(code?: number, reason?: string): void;
}

interface Player extends PlayerInfo {
  token: string;
  socket: Socket | null;
  lostAt: number;
}

export const COLORS = [
  '#ff5a5f', '#3ec1ff', '#ffd23f', '#5fe06b', '#c27bff',
  '#ff9f1c', '#2de2c5', '#ff7ac6', '#a8e000', '#7f9bff',
  '#e8b48a', '#f4f4f4', '#b0a8b9', '#d9a800', '#00b894',
];

// No I or O, which look like 1 and 0 across a room.
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

export function makeCode(): string {
  return Array.from({ length: 4 }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join('');
}

function cleanName(name: unknown): string {
  if (typeof name !== 'string') return '';
  const printable = name.replace(/[\p{Cc}\p{Cf}]/gu, '').replace(/\s+/g, ' ').trim();
  return [...printable].slice(0, MAX_NAME).join('').trim();
}

function cleanFace(face: unknown): string {
  return typeof face === 'string' && face.startsWith(FACE_PREFIX) && face.length <= MAX_FACE_BYTES
    ? face : '';
}

function axis(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(-1, Math.min(1, value)) : 0;
}

export class Room {
  readonly code: string;
  readonly urls: string[];
  private players = new Map<number, Player>();
  private bySocket = new Map<Socket, Player>();
  private host: Socket | null = null;
  private nextId = 1;
  private show: Show;
  private content: Content;

  constructor(code: string, urls: string[], content: Content, times: Times = DEFAULT_TIMES) {
    this.code = code;
    this.urls = urls;
    this.content = content;
    this.show = new Show({
      players: () => [...this.players.values()],
      toPhone: (id, msg) => {
        const phone = this.players.get(id)?.socket;
        if (phone) toPhone(phone, msg);
      },
      toHost: (msg) => this.toHost(msg),
    }, content.prompts, times);
  }

  /** Stops the timers, so that a finished room does not keep the program alive. */
  close(): void {
    this.show.stop();
  }

  setHost(socket: Socket): void {
    const old = this.host;
    this.host = socket;
    old?.close(CLOSE_REPLACED, 'opened elsewhere');
    this.toHost({
      t: 'room', code: this.code, urls: this.urls,
      players: [...this.players.values()].map(info),
    });
    this.show.hostArrived();
  }

  fromHost(socket: Socket, msg: HostToServer): void {
    if (socket !== this.host) return;
    switch (msg.t) {
      case 'addBot': return this.addBot();
      case 'start': return this.start(msg.game, msg.turns);
      case 'skip': return this.show.skip();
      case 'stop': return this.show.stop();
      case 'brawlOver': return this.show.brawlOver(msg);
    }
    const player = this.players.get(msg.id);
    if (!player) return;
    if (msg.t === 'fell') {
      if (player.socket) toPhone(player.socket, { t: 'fell' });
      this.show.fell(player.id);
    } else if (msg.t === 'kick') {
      const phone = player.socket;
      this.remove(player);
      phone?.close(CLOSE_KICKED, 'removed by the host');
    }
  }

  fromPhone(socket: Socket, msg: PhoneToServer): void {
    if (msg.t === 'join') return this.join(socket, msg);
    const player = this.bySocket.get(socket);
    if (!player) return;
    if (msg.t === 'move') {
      this.toHost({ t: 'move', id: player.id, x: axis(msg.x), y: axis(msg.y) });
    } else if (msg.t === 'button' && BUTTONS.includes(msg.button)) {
      this.toHost({ t: 'button', id: player.id, button: msg.button, down: msg.down === true });
    } else if (msg.t === 'tap') {
      if (this.show.tap(player.id)) this.toHost({ t: 'button', id: player.id, button: 'punch', down: true });
    } else if (msg.t === 'menu') {
      this.show.pick(player.id, msg.key, msg.choice);
    } else if (msg.t === 'answer') {
      this.show.answer(player.id, msg.key, msg.text);
    } else if (msg.t === 'vote') {
      this.show.vote(player.id, msg.key, msg.choice);
    }
  }

  closed(socket: Socket): void {
    if (socket === this.host) {
      this.host = null;
      return;
    }
    const player = this.bySocket.get(socket);
    if (!player) return;
    this.bySocket.delete(socket);
    player.socket = null;
    player.connected = false;
    player.lostAt = Date.now();
    this.toHost({ t: 'player', player: info(player) });
    this.show.playersChanged();
  }

  /** One person can try any game. Bots fill in when there are too few players. */
  private start(game: Game, turns: number): void {
    if (!this.show.inLobby || !Object.hasOwn(NEEDS, game) || !this.players.size) return;
    if (this.players.size < NEEDS[game]) {
      while (this.players.size < FILL_TO) this.addBot();
    }
    this.show.start(game, turns);
  }

  private addBot(): void {
    if (this.players.size >= MAX_PLAYERS) return;
    const taken = new Set([...this.players.values()].map((p) => p.name));
    const name = BOT_NAMES.find((n) => !taken.has(n)) ?? 'Bot';
    this.add(name, '', new Bot(this, this.content.botAnswers), true);
  }

  private join(socket: Socket, msg: Extract<PhoneToServer, { t: 'join' }>): void {
    if (this.bySocket.has(socket)) return;
    const refuse = (reason: string) => toPhone(socket, { t: 'refused', reason });

    if (typeof msg.code !== 'string' || msg.code.trim().toUpperCase() !== this.code) {
      return refuse('That code is wrong. Check the big screen.');
    }

    const known = typeof msg.token === 'string'
      ? [...this.players.values()].find((p) => p.token === msg.token) : undefined;
    const name = cleanName(msg.name);

    if (known) {
      const old = known.socket;
      if (old) this.bySocket.delete(old);
      if (name) known.name = name;
      known.face = cleanFace(msg.face) || known.face;
      this.attach(known, socket);
      old?.close(CLOSE_REPLACED, 'opened elsewhere');
      return;
    }

    if (!name) return refuse('Type a name first.');
    if (this.players.size >= MAX_PLAYERS && !this.freeSeat()) {
      return refuse(`The game is full (${MAX_PLAYERS} players).`);
    }
    this.add(name, cleanFace(msg.face), socket, false);
  }

  private add(name: string, face: string, socket: Socket, bot: boolean): void {
    const used = new Set([...this.players.values()].map((p) => p.color));
    const player: Player = {
      id: this.nextId++,
      token: randomUUID(),
      name,
      color: COLORS.find((c) => !used.has(c))!,
      face,
      bot,
      connected: true,
      socket: null,
      lostAt: 0,
    };
    this.players.set(player.id, player);
    this.attach(player, socket);
  }

  private attach(player: Player, socket: Socket): void {
    player.socket = socket;
    player.connected = true;
    this.bySocket.set(socket, player);
    toPhone(socket, {
      t: 'joined', id: player.id, token: player.token, name: player.name, color: player.color,
    });
    this.toHost({ t: 'player', player: info(player) });
    this.show.arrived(player.id);
  }

  /** Gives away the seat of a bot, or else of whoever has been disconnected longest. */
  private freeSeat(): boolean {
    const bot = [...this.players.values()].find((p) => p.bot);
    if (bot) {
      this.remove(bot);
      return true;
    }
    const gone = [...this.players.values()].filter((p) => !p.connected);
    if (gone.length === 0) return false;
    this.remove(gone.reduce((a, b) => (a.lostAt <= b.lostAt ? a : b)));
    return true;
  }

  private remove(player: Player): void {
    this.players.delete(player.id);
    if (player.socket) this.bySocket.delete(player.socket);
    this.toHost({ t: 'left', id: player.id });
    this.show.playersChanged();
  }

  private toHost(msg: ServerToHost): void {
    this.host?.send(JSON.stringify(msg));
  }
}

function toPhone(socket: Socket, msg: ServerToPhone): void {
  socket.send(JSON.stringify(msg));
}

function info({ id, name, color, face, connected, bot }: Player): PlayerInfo {
  return { id, name, color, face, connected, bot };
}
