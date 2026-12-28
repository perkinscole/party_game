import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { createApp } from './app.ts';
import { loadContent } from './content.ts';
import { lanAddresses } from './lan.ts';
import { makeCode, Room } from './room.ts';

const port = Number(process.env.PORT ?? 3000);
const urls = lanAddresses().map((address) => `http://${address}:${port}`);
const room = new Room(makeCode(), urls, loadContent(resolve(import.meta.dirname, '../content')));
const server = createApp(room, resolve(import.meta.dirname, '../dist'));

server.on('error', (err: NodeJS.ErrnoException) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${port} is busy. Close the other copy of the game, or set PORT to another number.`);
    process.exit(1);
  }
  throw err;
});

server.listen(port, () => {
  const host = `http://localhost:${port}/host`;
  console.log(`\nBig screen:  ${host}`);
  console.log(`Phones:      ${urls[0] ?? '(no Wi-Fi or network connection found)'}`);
  console.log(`Game code:   ${room.code}\n`);
  if (!process.env.NO_OPEN) openBrowser(host);
});

function openBrowser(url: string): void {
  const [command, args] = process.platform === 'darwin' ? ['open', [url]] as const
    : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] as const
    : ['xdg-open', [url]] as const;
  // If there is no browser to open, the address is already printed above.
  spawn(command, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}
