import {
  BUTTONS, CLOSE_KICKED, CLOSE_REPLACED, FACE_PREFIX, MAX_FACE_BYTES,
} from '../../shared/protocol.ts';
import type { PhoneToServer, ServerToPhone } from '../../shared/protocol.ts';
import { COOLDOWN_MS } from '../../shared/tuning.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const joinForm = $<HTMLFormElement>('join');
const codeInput = $<HTMLInputElement>('code');
const nameInput = $<HTMLInputElement>('name');
const face = $<HTMLCanvasElement>('face');
const errorText = $('error');
const pad = $('pad');
const statusText = $('status');
const stick = $('stick');
const knob = $('knob');
const over = $('over');

// Private browsing can refuse storage. The game still works, but a reload loses the player.
function load(key: string): string {
  try { return localStorage.getItem(key) ?? ''; } catch { return ''; }
}
function save(key: string, value: string): void {
  try { localStorage.setItem(key, value); } catch { /* see above */ }
}

// ---- Joining ----

let socket: WebSocket | null = null;
let joined = false;
let retryMs = 500;
let resuming = false;

codeInput.value = (new URLSearchParams(location.search).get('code') ?? '').toUpperCase().slice(0, 4);
nameInput.value = load('name');

function show(screen: HTMLElement): void {
  for (const el of [joinForm, pad, over]) el.hidden = el !== screen;
}

function connect(first: Extract<PhoneToServer, { t: 'join' }>): void {
  const ws = new WebSocket(`ws://${location.host}/ws/phone`);
  socket = ws;
  ws.onopen = () => ws.send(JSON.stringify(first));
  ws.onmessage = (event) => receive(JSON.parse(event.data));
  ws.onclose = (event) => {
    if (socket !== ws) return;
    socket = null;
    if (event.code === CLOSE_KICKED) return finish('The host threw you out.');
    if (event.code === CLOSE_REPLACED) return finish('You opened the game somewhere else.');
    if (joined) {
      statusText.textContent = 'Reconnecting…';
      setTimeout(rejoin, retryMs);
      retryMs = Math.min(retryMs * 1.6, 4000);
    } else if (!errorText.textContent) {
      errorText.textContent = 'Cannot reach the game. Are you on the same Wi-Fi?';
    }
  };
}

function rejoin(): void {
  if (socket || !joined) return;
  connect({ t: 'join', code: load('code'), token: load('token') });
}

function receive(msg: ServerToPhone): void {
  if (msg.t === 'joined') {
    joined = true;
    resuming = false;
    retryMs = 500;
    sent = { x: 0, y: 0 }; // The big screen stops players who drop out.
    save('token', msg.token);
    document.documentElement.style.setProperty('--me', msg.color);
    $('me').textContent = msg.name;
    statusText.textContent = '';
    show(pad);
  } else if (msg.t === 'refused') {
    // Also reached when the game was restarted while this phone was away.
    joined = false;
    const ws = socket;
    socket = null;
    ws?.close();
    errorText.textContent = resuming ? '' : msg.reason;
    resuming = false;
    show(joinForm);
  } else if (msg.t === 'fell') {
    navigator.vibrate?.(250);
    document.body.classList.remove('hit');
    void document.body.offsetWidth; // Restarts the animation.
    document.body.classList.add('hit');
  }
}

function finish(text: string): void {
  joined = false;
  save('token', '');
  $('over-text').textContent = text;
  show(over);
}

joinForm.addEventListener('submit', (event) => {
  event.preventDefault();
  if (socket) return;
  errorText.textContent = '';
  save('name', nameInput.value);
  (document.activeElement as HTMLElement | null)?.blur();
  const code = codeInput.value.trim().toUpperCase();
  // A token only counts in the game that issued it.
  const token = load('code') === code ? load('token') : undefined;
  save('code', code);
  connect({
    t: 'join', code, name: nameInput.value, face: exportFace(), token,
  });
});
$('again').addEventListener('click', () => {
  errorText.textContent = '';
  show(joinForm);
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) rejoin();
});

// ---- Face drawing ----

const PENS = ['#1d1326', '#ffffff', '#e0245e', '#2f6bff', '#3aa655'];
const ctx = face.getContext('2d')!;
ctx.lineCap = ctx.lineJoin = 'round';
ctx.lineWidth = 13;
let pen = PENS[0];
let drawn = false;

for (const color of PENS) {
  const button = document.createElement('button');
  button.type = 'button';
  button.style.background = color;
  button.setAttribute('aria-label', `Pen ${color}`);
  button.addEventListener('click', () => pickPen(color));
  $('pens').append(button);
}
function pickPen(color: string): void {
  pen = color;
  [...$('pens').children].forEach((b, i) => b.setAttribute('aria-pressed', String(PENS[i] === color)));
}
pickPen(pen);

function facePoint(event: PointerEvent): [number, number] {
  const box = face.getBoundingClientRect();
  return [
    ((event.clientX - box.left) / box.width) * face.width,
    ((event.clientY - box.top) / box.height) * face.height,
  ];
}
let last: [number, number] | null = null;
face.addEventListener('pointerdown', (event) => {
  face.setPointerCapture(event.pointerId);
  last = facePoint(event);
  stroke(last);
});
face.addEventListener('pointermove', (event) => {
  if (last) stroke(facePoint(event));
});
for (const type of ['pointerup', 'pointercancel']) face.addEventListener(type, () => { last = null; });

function stroke(to: [number, number]): void {
  ctx.strokeStyle = pen;
  ctx.beginPath();
  ctx.moveTo(...last!);
  ctx.lineTo(...to);
  ctx.stroke();
  last = to;
  drawn = true;
}
$('clear').addEventListener('click', () => {
  ctx.clearRect(0, 0, face.width, face.height);
  drawn = false;
});

function exportFace(): string | undefined {
  if (!drawn) return undefined;
  for (const size of [256, 128, 64]) {
    const small = document.createElement('canvas');
    small.width = small.height = size;
    small.getContext('2d')!.drawImage(face, 0, 0, size, size);
    const url = small.toDataURL('image/png');
    if (url.startsWith(FACE_PREFIX) && url.length <= MAX_FACE_BYTES) return url;
  }
  return undefined;
}

// ---- Controls ----

const SEND_MS = 45;
let want = { x: 0, y: 0 };
let sent = { x: 0, y: 0 };

function send(msg: PhoneToServer): void {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(msg));
}
setInterval(() => {
  if (!joined || (want.x === sent.x && want.y === sent.y)) return;
  sent = want;
  send({ t: 'move', ...want });
}, SEND_MS);

function setStick(x: number, y: number): void {
  const length = Math.hypot(x, y);
  if (length > 1) { x /= length; y /= length; }
  knob.style.transform = `translate(${x * 75}%, ${y * 75}%)`;
  want = length < 0.12 ? { x: 0, y: 0 } : { x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 };
}
let stickPointer: number | null = null;
function moveStick(event: PointerEvent): void {
  const box = stick.getBoundingClientRect();
  setStick(
    (event.clientX - box.left - box.width / 2) / (box.width * 0.36),
    (event.clientY - box.top - box.height / 2) / (box.height * 0.36),
  );
}
stick.addEventListener('pointerdown', (event) => {
  stickPointer = event.pointerId;
  stick.setPointerCapture(event.pointerId);
  moveStick(event);
});
stick.addEventListener('pointermove', (event) => {
  if (event.pointerId === stickPointer) moveStick(event);
});
for (const type of ['pointerup', 'pointercancel'] as const) {
  stick.addEventListener(type, (event) => {
    if (event.pointerId !== stickPointer) return;
    stickPointer = null;
    setStick(0, 0);
  });
}

for (const button of BUTTONS) {
  let readyAt = 0;
  $(button).addEventListener('pointerdown', () => {
    if (performance.now() < readyAt) return;
    readyAt = performance.now() + COOLDOWN_MS[button];
    send({ t: 'press', button });
    navigator.vibrate?.(button === 'fart' ? 60 : 25);
    $(button).classList.add('resting');
    setTimeout(() => $(button).classList.remove('resting'), COOLDOWN_MS[button]);
  });
}

// iPhones otherwise zoom on a double tap or pinch in the middle of a fight.
for (const type of ['gesturestart', 'dblclick', 'contextmenu']) {
  document.addEventListener(type, (event) => event.preventDefault());
}

// Phones reload pages they left in the background, so put the player straight back in.
if (load('token') && load('code') && [load('code'), ''].includes(codeInput.value)) {
  codeInput.value = load('code');
  resuming = true;
  connect({ t: 'join', code: load('code'), token: load('token') });
}
