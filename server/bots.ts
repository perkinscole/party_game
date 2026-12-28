import type { PhoneToServer, ServerToPhone } from '../shared/protocol.ts';
import type { Room, Socket } from './room.ts';

export const BOT_NAMES = [
  'Gary', 'Big Linda', 'Pus', 'Moist Tim', 'Nana', 'Dirt', 'Clenchy', 'Uncle Rot',
  'Wet Sock', 'Debra', 'Goblin', 'Ham', 'Lord Gas', 'Sweaty', 'Chunks',
];

/**
 * A fake phone that writes, votes, rolls and slaps. Its fighting is done on the big screen,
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
    } else if (screen.kind === 'menu') {
      // Only turning a shop down comes without a note. Bots save up for kidneys half the time.
      const no = screen.options.find((o) => !o.note);
      const { choice } = no && Math.random() < 0.5 ? no : pick(screen.options)!;
      this.later(screen.msLeft, { t: 'menu', key: screen.key, choice });
    } else if (screen.kind === 'mash') {
      this.mash(Date.now() + screen.startsIn, Date.now() + screen.msLeft);
    }
  }

  close(): void {
    clearTimeout(this.timer);
  }

  /** Slaps about as fast as a person who has had a drink. */
  private mash(from: number, until: number): void {
    const wait = Math.max(0, from - Date.now()) + 110 + Math.random() * 130;
    this.timer = setTimeout(() => {
      this.room.fromPhone(this, { t: 'tap' });
      if (Date.now() < until) this.mash(from, until);
    }, wait);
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
