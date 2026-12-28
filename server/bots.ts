import type { PhoneToServer, ServerToPhone } from '../shared/protocol.ts';
import type { Room, Socket } from './room.ts';

export const BOT_NAMES = [
  'Gary', 'Big Linda', 'Pus', 'Moist Tim', 'Nana', 'Dirt', 'Clenchy', 'Uncle Rot',
  'Wet Sock', 'Debra', 'Goblin', 'Ham', 'Lord Gas', 'Sweaty', 'Chunks',
];

/**
 * A fake phone that writes and votes. Its fighting is done on the big screen,
 * which is the only place that knows where everyone stands.
 */
export class Bot implements Socket {
  private room: Room;
  private answers: string[];
  private timer: NodeJS.Timeout | undefined;

  constructor(room: Room, answers: string[]) {
    this.room = room;
    this.answers = answers;
  }

  send(data: string): void {
    const msg = JSON.parse(data) as ServerToPhone;
    if (msg.t !== 'screen') return;
    clearTimeout(this.timer);
    const { screen } = msg;
    if (screen.kind === 'write') {
      this.later(screen.msLeft, { t: 'answer', key: screen.key, text: pick(this.answers) ?? 'Butts' });
    } else if (screen.kind === 'vote') {
      this.later(screen.msLeft, { t: 'vote', key: screen.key, choice: pick(screen.options)!.choice });
    }
  }

  close(): void {
    clearTimeout(this.timer);
  }

  /** Answers after a short think, well inside the time limit. */
  private later(msLeft: number, msg: PhoneToServer): void {
    const wait = Math.min(1500 + Math.random() * 4000, msLeft * 0.5);
    this.timer = setTimeout(() => this.room.fromPhone(this, msg), wait);
  }
}

function pick<T>(list: T[]): T | undefined {
  return list[Math.floor(Math.random() * list.length)];
}
