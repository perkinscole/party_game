import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, test } from 'node:test';
import WebSocket from 'ws';
import { createApp } from '../server/app.ts';
import { lanAddresses } from '../server/lan.ts';
import { COLORS, Room } from '../server/room.ts';
import { CLOSE_KICKED, CLOSE_REPLACED, MAX_PLAYERS } from '../shared/protocol.ts';

let room: Room;
let port: number;
let server: ReturnType<typeof createApp>;
const open: Client[] = [];

class Client {
  ws: WebSocket;
  private queue: any[] = [];
  private waiting: ((msg: any) => void)[] = [];
  constructor(path: string, headers: Record<string, string> = {}) {
    this.ws = new WebSocket(`ws://127.0.0.1:${port}${path}`, { headers });
    this.ws.on('message', (data) => {
      const msg = JSON.parse(data.toString());
      if (msg.t === 'show' || msg.t === 'screen') return; // Covered by show.test.ts.
      const next = this.waiting.shift();
      if (next) next(msg);
      else this.queue.push(msg);
    });
    open.push(this);
  }
  next(): Promise<any> {
    if (this.queue.length) return Promise.resolve(this.queue.shift());
    return new Promise((resolve) => this.waiting.push(resolve));
  }
  send(msg: object): void {
    this.ws.send(JSON.stringify(msg));
  }
}

async function phone(join: object): Promise<{ client: Client; reply: any }> {
  const client = new Client('/ws/phone');
  await once(client.ws, 'open');
  client.send({ t: 'join', code: 'ABCD', ...join });
  return { client, reply: await client.next() };
}

async function host(): Promise<Client> {
  const client = new Client('/ws/host');
  assert.equal((await client.next()).t, 'room');
  return client;
}

async function start(): Promise<void> {
  room = new Room('ABCD', ['http://192.168.1.2:3000'], { prompts: ['Prompt A', 'Prompt B', 'Prompt C'], botAnswers: ['Ham'] });
  server = createApp(room, import.meta.dirname);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  port = (server.address() as AddressInfo).port;
}
async function stop(): Promise<void> {
  for (const c of open.splice(0)) c.ws.terminate();
  room.close();
  server.close();
  server.closeAllConnections();
  await once(server, 'close');
}
before(start);
beforeEach(async () => { await stop(); await start(); });
after(stop);

test('a phone joins with the code in any case and the big screen hears about it', async () => {
  const big = await host();
  const { reply } = await phone({ code: ' abcd ', name: '  Big   Linda the Third ' });
  assert.equal(reply.t, 'joined');
  assert.equal(reply.name, 'Big Linda th');
  const seen = await big.next();
  assert.equal(seen.player.id, reply.id);
  assert.equal(seen.player.connected, true);
  assert.equal('token' in seen.player, false);
});

test('a wrong code or an empty name is refused', async () => {
  assert.equal((await phone({ code: 'ZZZZ', name: 'Gary' })).reply.t, 'refused');
  assert.equal((await phone({ name: '   ' })).reply.t, 'refused');
});

test('15 players get 15 colors and the 16th is refused', async () => {
  const replies = [];
  for (let i = 0; i < MAX_PLAYERS; i++) replies.push((await phone({ name: `P${i}` })).reply);
  assert.equal(new Set(replies.map((r) => r.color)).size, MAX_PLAYERS);
  assert.equal(new Set(COLORS).size, MAX_PLAYERS);
  assert.match((await phone({ name: 'Late' })).reply.reason, /full/);
});

test('a full game gives a new player the seat of someone who left', async () => {
  const big = await host();
  const first = await phone({ name: 'P0' });
  await big.next();
  for (let i = 1; i < MAX_PLAYERS; i++) {
    await phone({ name: `P${i}` });
    await big.next();
  }
  first.client.ws.close();
  assert.equal((await big.next()).player.connected, false);
  assert.equal((await phone({ name: 'Late' })).reply.t, 'joined');
  assert.deepEqual(await big.next(), { t: 'left', id: first.reply.id });
});

test('a dropped phone rejoins as the same player', async () => {
  const big = await host();
  const first = await phone({ name: 'Gary' });
  await big.next();
  first.client.ws.close();
  await big.next();
  const again = await phone({ token: first.reply.token });
  assert.deepEqual(again.reply, first.reply);
  assert.equal((await big.next()).player.connected, true);
});

test('opening the game in a second tab closes the first', async () => {
  const first = await phone({ name: 'Gary' });
  const closed = once(first.client.ws, 'close');
  const second = await phone({ token: first.reply.token });
  assert.equal(second.reply.id, first.reply.id);
  assert.equal((await closed)[0], CLOSE_REPLACED);
});

test('moves are limited to the stick range and bad messages are ignored', async () => {
  const big = await host();
  const { client, reply } = await phone({ name: 'Gary' });
  await big.next();
  client.ws.send('not json');
  client.send({ t: 'move', x: 99, y: 'up' });
  assert.deepEqual(await big.next(), { t: 'move', id: reply.id, x: 1, y: 0 });
  client.send({ t: 'button', button: 'explode', down: true });
  client.send({ t: 'button', button: 'punch', down: true });
  assert.deepEqual(await big.next(), { t: 'button', id: reply.id, button: 'punch', down: true });
});

test('the host can remove a player', async () => {
  const big = await host();
  const { client, reply } = await phone({ name: 'Gary' });
  await big.next();
  const closed = once(client.ws, 'close');
  big.send({ t: 'kick', id: reply.id });
  assert.deepEqual(await big.next(), { t: 'left', id: reply.id });
  assert.equal((await closed)[0], CLOSE_KICKED);
});

test('a page from another website cannot connect', async () => {
  const client = new Client('/ws/host', { origin: 'https://example.com' });
  const [err] = await once(client.ws, 'error');
  assert.match(err.message, /403/);
});

test('files outside the built game are not served', async () => {
  const res = await fetch(`http://127.0.0.1:${port}/..%2f..%2fpackage.json`);
  assert.equal(res.status, 404);
});

test('the Wi-Fi address is listed before virtual and VPN ones', () => {
  const v4 = (address: string) => [{ address, family: 'IPv4', internal: false }] as any;
  assert.deepEqual(lanAddresses({
    docker0: v4('172.17.0.1'), 'vEthernet (WSL)': v4('192.168.240.1'), 'Wi-Fi': v4('192.168.1.20'),
  }), ['192.168.1.20', '192.168.240.1', '172.17.0.1']);
});

test('bots fill in when one person starts a game that needs more', async () => {
  const screen = await host();
  await phone({ name: 'Cole' });
  await screen.next();
  screen.send({ t: 'start', game: 'nonsense', turns: 5 });
  screen.send({ t: 'start', game: 'polite', turns: 5 });
  for (let i = 0; i < 3; i++) assert.equal((await screen.next()).player.bot, true);
  // A second press while the game runs adds nobody.
  screen.send({ t: 'start', game: 'polite', turns: 5 });
  screen.send({ t: 'kick', id: 1 });
  assert.equal((await screen.next()).t, 'left');
});
