import QRCode from 'qrcode';
import type { HostToServer, PlayerInfo, ServerToHost } from '../../shared/protocol.ts';
import { CLOSE_REPLACED, MAX_PLAYERS } from '../../shared/protocol.ts';
import { Arena } from './arena.ts';
import {
  onSoundReady, playFart, playJoin, playJump, playLand, playPunch, playSplash, playSwing, toggleMusic, unlockSound,
} from './sound.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const arena = await Arena.create($<HTMLCanvasElement>('view'), {
  fell(id) {
    playSplash();
    send({ t: 'fell', id });
  },
  farted: playFart,
  swung: playSwing,
  punched: playPunch,
  jumped: playJump,
  landed: playLand,
});

const players = new Map<number, PlayerInfo>();
let socket: WebSocket | null = null;

function send(msg: HostToServer): void {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(msg));
}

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
    case 'press':
      arena.press(msg.id, msg.button);
      break;
  }
}

function showRoom(code: string, urls: string[]): void {
  const [url, ...others] = urls;
  $('code').textContent = code;
  $('url').textContent = url ? url.replace('http://', '') : 'No Wi-Fi found';
  $('others').textContent = others.length
    ? `You can also try: ${others.map((u) => u.replace('http://', '')).join(', ')}` : '';
  $('qr').hidden = !url;
  if (url) QRCode.toCanvas($<HTMLCanvasElement>('qr'), `${url}/?code=${code}`, { margin: 1, width: 480 });
}

function showRoster(): void {
  $('count').textContent = `${players.size} of ${MAX_PLAYERS} players`;
  $('players').replaceChildren(...[...players.values()].map((player) => {
    const button = document.createElement('button');
    button.textContent = player.name;
    button.style.background = player.color;
    button.classList.toggle('away', !player.connected);
    button.title = `Remove ${player.name}`;
    button.addEventListener('click', () => send({ t: 'kick', id: player.id }));
    return button;
  }));
}

onSoundReady(() => { $('sound').hidden = true; });
addEventListener('pointerdown', unlockSound);
addEventListener('keydown', (event) => {
  unlockSound();
  if (event.key.toLowerCase() === 'h' && !event.repeat) document.body.classList.toggle('hide-lobby');
  if (event.key.toLowerCase() === 'm' && !event.repeat) toggleMusic();
});

connect();
arena.run();
