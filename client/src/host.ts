import QRCode from 'qrcode';
import { ITEMS, moveMs, TURN_CHOICES } from '../../shared/board.ts';
import type { Game, HostToServer, PlayerInfo, ServerToHost, ShowState, Standing } from '../../shared/protocol.ts';
import { CLOSE_REPLACED, MAX_PLAYERS } from '../../shared/protocol.ts';
import { FILL_TO, NEEDS } from '../../shared/tuning.ts';
import { dollars } from '../../shared/money.ts';
import { Arena } from './arena.ts';
import type { Mood } from './arena.ts';
import type { Setting } from './sets.ts';
import {
  onSoundReady, playBlock, playCash, playFanfare, playFart, playHop, playJoin, playJump, playLand, playLoss,
  playPunch, playSplash, playSweep, playSwing, playTune, toggleMusic, unlockSound,
} from './sound.ts';
import { kidneys, MENU, StageView } from './stage.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const players = new Map<number, PlayerInfo>();
let socket: WebSocket | null = null;
let show: ShowState = { phase: 'lobby' };
let standings = new Map<number, Standing>();
let turns: number = TURN_CHOICES[1];
let selected: Game = 'board';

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

const nameOf = (id: number) => players.get(id)?.name ?? 'Someone';

// Names and signs are painted onto pictures, which cannot swap fonts later.
await Promise.all(['56px "Russo One"', '600 20px "Saira Semi Condensed"'].map((font) => document.fonts.load(font)));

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
  over(order, dunks) {
    if (show.phase === 'brawl') send({ t: 'brawlOver', key: show.key, order, dunks });
  },
  used({ by, item, on, worked }) {
    const victim = on === null ? '' : nameOf(on);
    if (item === 'steroids') banner(`${nameOf(by)} is on steroids`);
    else if (item === 'laxative') banner(`${nameOf(by)} spiked ${victim}’s drink. ${victim} is stuck on the toilet.`, 2100);
    else if (worked) banner(`${nameOf(by)} scooped out ${victim}’s Golden Kidney`, 2100);
    else banner(`${nameOf(by)} went for ${victim}’s kidney, but the ${ITEMS[item].name.toLowerCase()} snapped`, 2100);
    if (item === 'laxative') playFart(1);
    else playPunch();
  },
  hitBlock: playBlock,
  hopped: playHop,
  paid(amount) {
    if (amount > 0) playCash();
    else playLoss();
  },
  bought(id) {
    playFanfare();
    banner(`${nameOf(id)} bought a Golden Kidney!`, 2600);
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
      if (show.phase === 'duel') stage.slap(msg.id);
      break;
    case 'show':
      standings = new Map(msg.standings.map((s) => [s.id, s]));
      showPhase(msg.show);
      showRoster();
      break;
  }
}

function settingOf(state: ShowState): Setting {
  switch (state.phase) {
    case 'lobby': return 'island';
    case 'brawl': return 'bathroom';
    case 'roll':
    case 'move':
    case 'choose':
    case 'duel':
    case 'event': return 'board';
    case 'intro':
    case 'scores': return state.game === 'board' || (state.phase === 'scores' && state.final && !state.solo) ? 'board'
      : state.game === 'gas' ? 'bathroom' : 'dinner';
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
  if (last.phase !== next.phase && next.phase !== 'lobby') playSweep();
  arena.quiet = next.phase !== 'lobby' && next.phase !== 'brawl';
  if (arena.quiet) $('banner').hidden = true;
  document.body.classList.toggle('playing', next.phase !== 'lobby');
  $('corner').hidden = next.phase === 'lobby';
  const over = next.phase === 'scores' && next.final;
  $('again').hidden = !over;
  $('skip').hidden = over;
  if (next.phase === 'brawl') {
    // The same round is sent again whenever a phone comes back.
    if (last.phase !== 'brawl' || last.key !== next.key) arena.brawl(next.ids, next.round, next.rounds);
  } else if (setting === 'board') {
    showBoard(next);
  } else if (setting === 'dinner') {
    arena.dinner(moodsOf(next));
  } else if (last.phase !== next.phase) {
    arena.roam(setting);
    $('banner').hidden = true;
  }
}

function showBoard(state: ShowState): void {
  if (!('board' in state)) {
    // Behind the rules and the final scores, everyone waits at the start.
    arena.board({ at: [...players.keys()].map((id) => [id, 0]), kidneys: [] }, null, []);
    return;
  }
  const move = state.phase === 'move' ? {
    uses: state.uses, moves: state.moves,
    startedAt: performance.now() + state.msLeft - moveMs(state.uses, state.moves),
  } : null;
  arena.board(state.board, move, state.phase === 'duel' ? state.duels : []);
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
  showMenu();
  $<HTMLButtonElement>('add-bot').disabled = players.size >= MAX_PLAYERS;
  const inLobby = show.phase === 'lobby';
  const ranked = [...players.values()];
  if (!inLobby) {
    const worth = (id: number) => standings.get(id) ?? { kidneys: 0, cash: 0 };
    ranked.sort((a, b) => worth(b.id).kidneys - worth(a.id).kidneys || worth(b.id).cash - worth(a.id).cash);
  }
  $('players').replaceChildren(...ranked.map((player) => {
    const button = document.createElement('button');
    const name = document.createElement('span');
    name.className = 'who';
    name.textContent = player.name;
    button.append(name);
    const owned = standings.get(player.id);
    if (!inLobby && owned) {
      const money = document.createElement('span');
      money.className = 'money';
      money.textContent = dollars(owned.cash);
      if (owned.item) {
        const item = document.createElement('small');
        item.textContent = ITEMS[owned.item].name;
        button.append(item);
      }
      button.append(kidneys(owned.kidneys), money);
    }
    button.style.setProperty('--who', player.color);
    button.classList.toggle('away', !player.connected);
    button.title = `Remove ${player.name}`;
    button.addEventListener('click', () => send({ t: 'kick', id: player.id }));
    return button;
  }));
}

const GAMES = Object.keys(MENU) as Game[];
const SETTINGS: Record<Game, Setting> = { board: 'board', polite: 'dinner', gas: 'bathroom' };

function play(game: Game): void {
  selected = game;
  if (players.size) send({ t: 'start', game, turns });
}

/** Runs the last game once more, straight from its final scoreboard. */
function again(): void {
  if (show.phase !== 'scores') return;
  const game = show.solo ? show.game : 'board';
  send({ t: 'stop' });
  play(game);
}
$('again').addEventListener('click', () => {
  $('again').blur();
  again();
});

function select(game: Game): void {
  selected = game;
  showMenu();
}

/** The cards stay the same elements, so that a player joining never swallows a click. */
const cards = new Map(GAMES.map((game) => {
  const card = document.createElement('div');
  card.className = `card ${game}`;
  const button = document.createElement('button');
  button.className = 'play';
  const image = document.createElement('img');
  image.src = arena.snapshot(SETTINGS[game]);
  image.alt = '';
  const title = document.createElement('b');
  title.textContent = MENU[game].title;
  const text = document.createElement('span');
  button.append(image, title, text);
  button.addEventListener('click', () => {
    button.blur(); // So that Enter does not press it again.
    play(game);
  });
  card.addEventListener('pointerenter', () => select(game));
  button.addEventListener('focus', () => select(game));
  card.append(button);
  $('menu').append(card);
  return [game, { card, button, text }];
}));

const lengths = document.createElement('div');
lengths.className = 'lengths';
lengths.append('Turns', ...TURN_CHOICES.map((count) => {
  const button = document.createElement('button');
  button.textContent = String(count);
  button.addEventListener('click', () => {
    turns = count;
    button.blur();
    showMenu();
  });
  return button;
}));
cards.get('board')!.card.append(lengths);

function showMenu(): void {
  for (const [game, { card, button, text }] of cards) {
    card.classList.toggle('selected', game === selected);
    button.disabled = !players.size;
    text.textContent = !players.size ? 'Join with a phone or add a bot'
      : players.size < NEEDS[game] ? `Bots fill in to make ${FILL_TO}` : MENU[game].text;
  }
  for (const button of lengths.querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(button.textContent === String(turns)));
  }
}
showMenu();

onSoundReady(() => { $('sound').hidden = true; });
const presses: Record<string, HostToServer> = {
  'add-bot': { t: 'addBot' }, skip: { t: 'skip' }, stop: { t: 'stop' },
};
for (const [id, press] of Object.entries(presses)) {
  $(id).addEventListener('click', (event) => {
    (event.currentTarget as HTMLElement).blur(); // So that Enter does not press it again.
    send(press);
  });
}
addEventListener('pointerdown', unlockSound);
addEventListener('keydown', (event) => {
  unlockSound();
  if (event.repeat) return;
  if (event.key.toLowerCase() === 'h') document.body.classList.toggle('hide-lobby');
  if (event.key.toLowerCase() === 'm') toggleMusic();
  if (event.key.toLowerCase() === 'r' && show.phase === 'scores' && show.final) again();
  if (event.key.toLowerCase() === 'g') arena.glow = !arena.glow;
  if (show.phase === 'lobby' && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
    const step = event.key === 'ArrowRight' ? 1 : GAMES.length - 1;
    select(GAMES[(GAMES.indexOf(selected) + step) % GAMES.length]);
  }
  // A focused button handles Enter by itself.
  if (event.key === 'Enter' && !(event.target instanceof HTMLButtonElement)) {
    if (show.phase === 'lobby') play(selected);
    else if (show.phase === 'scores' && show.final) send({ t: 'stop' });
  }
});

connect();
arena.run();
