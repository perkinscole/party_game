// Fills the game with fake players: npm run bots -- 14
import WebSocket from 'ws';

const count = Number(process.argv[2] ?? 14);
const port = Number(process.env.PORT ?? 3000);
const { code } = await (await fetch(`http://localhost:${port}/api/room`)).json() as { code: string };

const NAMES = ['Gary', 'Big Linda', 'Pus', 'Moist Tim', 'Nana', 'Dirt', 'Clenchy', 'Uncle Rot',
  'Wet Sock', 'Debra', 'Goblin', 'Ham', 'Lord Gas', 'Sweaty', 'Chunks'];

for (let i = 0; i < count; i++) {
  const ws = new WebSocket(`ws://localhost:${port}/ws/phone`);
  const send = (msg: object) => {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
  };
  ws.on('open', () => send({ t: 'join', code, name: NAMES[i % NAMES.length] }));
  ws.on('error', (err) => console.error(`Bot ${i + 1}: ${err.message}`));
  ws.on('message', (data) => {
    const msg = JSON.parse(data.toString());
    if (msg.t === 'refused') console.error(`Bot ${i + 1}: ${msg.reason}`);
    if (msg.t !== 'joined') return;
    let angle = Math.random() * Math.PI * 2;
    setInterval(() => {
      angle += (Math.random() - 0.5) * 1.6;
      send({ t: 'move', x: Math.cos(angle) * 0.8, y: Math.sin(angle) * 0.8 });
      const roll = Math.random();
      if (roll < 0.05) send({ t: 'press', button: 'fart' });
      else if (roll < 0.2) send({ t: 'press', button: 'punch' });
      else if (roll < 0.26) send({ t: 'press', button: 'jump' });
    }, 150);
  });
}
console.log(`${count} bots joining ${code}. Press Ctrl+C to remove them.`);
