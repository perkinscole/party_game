import QRCode from 'qrcode';
import type { HostToServer, PlayerInfo, ServerToHost, ShowState } from '../../shared/protocol.ts';
import { CLOSE_REPLACED, MAX_PLAYERS } from '../../shared/protocol.ts';
import { MIN_PLAYERS } from '../../shared/tuning.ts';
import { dollars } from '../../shared/money.ts';
import { Arena } from './arena.ts';
import type { Mood } from './arena.ts';
import type { Setting } from './sets.ts';
import {
  onSoundReady, playFart, playJoin, playJump, playLand, playPunch, playSplash, playSwing, playTune,
  toggleMusic, unlockSound,
} from './sound.ts';
import { StageView } from './stage.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const players = new Map<number, PlayerInfo>();
let socket: WebSocket | null = null;
let show: ShowState = { phase: 'lobby' };
let cash = new Map<number, number>();

function send(msg: HostToServer): void {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(msg));
}

let bannerTimer = 0;
function banner(text: string, ms = 1800): void {
  $('banner').textContent = text;
  $('banner').hidden = false;
  clearTimeout(bannerTimer);
  bannerTimer = window.setTimeout(() => { $('banner').hidden = true; }, ms);
}

const arena = await Arena.create($<HTMLCanvasElement>('view'), {
  fell(id) {
    playSplash();
    send({ t: 'fell', id });
  },
  farted: playFart,
  swung: playSwing,
  hit: playPunch,
  jumped: playJump,
  landed: playLand,
  banner,
  over(round, order, dunks) {
    send({ t: 'brawlOver', round, order, dunks });
  },
});
const stage = new StageView($('stage'), players);

function connect(): void {
  const ws = new WebSocket(`ws://${location.host}/ws/host`);
  socket = ws;
  ws.onopen = () => { $('notice').hidden = true; };
  ws.onmessage = (event) => receive(JSON.parse(event.data));
  ws.onclose = (event) => {
    const replaced = event.code === CLOSE_REPLACED;
    $('notice').textContent = replaced
      ? 'The big screen is open in another tab.' : 'The game program has stopped. Start it again.';
    $('notice').hidden = false;
    if (!replaced) setTimeout(connect, 1500);
  };
}

function receive(msg: ServerToHost): void {
  switch (msg.t) {
    case 'room':
      for (const id of players.keys()) arena.remove(id);
      players.clear();
      showRoom(msg.code, msg.urls);
      for (const player of msg.players) {
        players.set(player.id, player);
        arena.set(player);
      }
      // A brawl that was running on the old page starts over on this one.
      show = { phase: 'lobby' };
      arena.roam('island');
      showRoster();
      break;
    case 'player':
      if (!players.has(msg.player.id)) playJoin();
      players.set(msg.player.id, msg.player);
      arena.set(msg.player);
      showRoster();
      break;
    case 'left':
      players.delete(msg.id);
      arena.remove(msg.id);
      showRoster();
      break;
    case 'move':
      arena.move(msg.id, msg.x, msg.y);
      break;
    case 'button':
      arena.button(msg.id, msg.button, msg.down);
      break;
    case 'show':
      cash = new Map(msg.cash);
      showPhase(msg.show);
      showRoster();
      break;
  }
}

function settingOf(state: ShowState): Setting {
  switch (state.phase) {
    case 'lobby': return 'island';
    case 'brawl': return 'bathroom';
    case 'intro':
    case 'scores': return state.game === 'gas' ? 'bathroom' : 'dinner';
    default: return 'dinner';
  }
}

/** Writers stare at their phones, and winners hop. */
function moodsOf(state: ShowState): Map<number, Mood> {
  if (state.phase === 'write') return new Map(state.waiting.map((id) => [id, 'busy']));
  if (state.phase === 'reveal') return new Map(state.answers.filter((a) => a.winner).map((a) => [a.author, 'happy']));
  return new Map();
}

function showPhase(next: ShowState): void {
  const last = show;
  show = next;
  const setting = settingOf(next);
  stage.show(next, setting);
  playTune(setting);
  arena.quiet = next.phase !== 'lobby' && next.phase !== 'brawl';
  if (arena.quiet) $('banner').hidden = true;
  document.body.classList.toggle('playing', next.phase !== 'lobby');
  $('corner').hidden = next.phase === 'lobby';
  if (next.phase === 'brawl') {
    // The same round is sent again whenever a phone comes back.
    if (last.phase !== 'brawl' || last.round !== next.round) arena.brawl(next.ids, next.round, next.rounds);
  } else if (setting === 'dinner') {
    arena.dinner(moodsOf(next));
  } else if (last.phase !== next.phase) {
    arena.roam(setting);
    $('banner').hidden = true;
  }
}

function showRoom(code: string, urls: string[]): void {
  const [url, ...others] = urls;
  const short = url ? url.replace('http://', '') : 'No Wi-Fi found';
  $('code').textContent = code;
  $('url').textContent = short;
  $('corner-code').textContent = `Join at ${short} with ${code}`;
  $('others').textContent = others.length
    ? `You can also try: ${others.map((u) => u.replace('http://', '')).join(', ')}` : '';
  $('qr').hidden = !url;
  if (url) QRCode.toCanvas($<HTMLCanvasElement>('qr'), `${url}/?code=${code}`, { margin: 1, width: 480 });
}

function showRoster(): void {
  $('count').textContent = `${players.size} of ${MAX_PLAYERS} players`;
  $<HTMLButtonElement>('start').disabled = players.size < MIN_PLAYERS;
  $<HTMLButtonElement>('add-bot').disabled = players.size >= MAX_PLAYERS;
  $('players').replaceChildren(...[...players.values()].map((player) => {
    const button = document.createElement('button');
    button.textContent = show.phase === 'lobby' ? player.name : `${player.name}  ${dollars(cash.get(player.id) ?? 0)}`;
    button.style.background = player.color;
    button.classList.toggle('away', !player.connected);
    button.title = `Remove ${player.name}`;
    button.addEventListener('click', () => send({ t: 'kick', id: player.id }));
    return button;
  }));
}

onSoundReady(() => { $('sound').hidden = true; });
for (const [id, t] of [['start', 'start'], ['add-bot', 'addBot'], ['skip', 'skip'], ['stop', 'stop']] as const) {
  $(id).addEventListener('click', (event) => {
    (event.currentTarget as HTMLElement).blur(); // So that Enter does not press it again.
    send({ t });
  });
}
addEventListener('pointerdown', unlockSound);
addEventListener('keydown', (event) => {
  unlockSound();
  if (event.repeat) return;
  if (event.key.toLowerCase() === 'h') document.body.classList.toggle('hide-lobby');
  if (event.key.toLowerCase() === 'm') toggleMusic();
  if (event.key === 'Enter') {
    if (show.phase === 'lobby') send({ t: 'start' });
    else if (show.phase === 'scores' && show.final) send({ t: 'stop' });
  }
});

connect();
arena.run();
