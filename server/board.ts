import { KIDNEY_PRICE, LAP_CASH, SPACE_CASH, SPACES } from '../shared/board.ts';
import { dollars } from '../shared/money.ts';
import type { BoardMove, BoardState } from '../shared/protocol.ts';
import { shuffle } from './polite.ts';
import type { Purse } from './purse.ts';

const BURP = 4;

export interface GutEvent { title: string; text: string }

/** Where everyone stands on the board, and what the spaces do. */
export class Board {
  private at = new Map<number, number>();
  private kidneys: number[] = [];
  private purse: Purse;
  private random: () => number;

  constructor(purse: Purse, random: () => number = Math.random) {
    this.purse = purse;
    this.random = random;
  }

  /** Bigger parties get more kidneys to fight over. */
  start(players: number): void {
    this.at.clear();
    this.kidneys = [];
    for (let i = 0; i < Math.ceil(players / 5); i++) this.kidneys.push(this.newKidney());
  }

  spaceOf(id: number): number {
    return this.at.get(id) ?? 0;
  }

  state(ids: number[]): BoardState {
    return { at: ids.map((id) => [id, this.spaceOf(id)]), kidneys: [...this.kidneys] };
  }

  /**
   * Walks everyone at once, step by step, so that a kidney goes to whoever
   * gets there first. When two arrive together, the one who is behind buys it.
   */
  move(rolls: Map<number, number[]>): BoardMove[] {
    const moves = [...rolls].map(([id, numbers]): BoardMove => {
      const from = this.spaceOf(id);
      const steps = numbers.reduce((sum, n) => sum + n, 0);
      const path = Array.from({ length: steps }, (_, i) => (from + i + 1) % SPACES.length);
      return { id, rolls: numbers, path, bought: [], landed: 0 };
    });
    const longest = Math.max(0, ...moves.map((m) => m.path.length));
    for (let step = 0; step < longest; step++) {
      const walking = moves.filter((m) => step < m.path.length)
        .sort((a, b) => this.purse.compare(b.id, a.id));
      for (const move of walking) {
        const space = move.path[step];
        this.at.set(move.id, space);
        if (space === 0) this.purse.award(move.id, LAP_CASH, 'Made it out');
        const kidney = this.kidneys.indexOf(space);
        if (kidney < 0 || this.purse.of(move.id).cash < KIDNEY_PRICE) continue;
        this.purse.award(move.id, -KIDNEY_PRICE, 'Golden Kidney');
        this.purse.of(move.id).kidneys++;
        this.kidneys[kidney] = this.newKidney(space);
        move.bought.push({ step, from: space, to: this.kidneys[kidney] });
      }
    }
    for (const move of moves) {
      if (!move.path.length) continue;
      const space = SPACES[this.spaceOf(move.id)];
      if (space === 'cash') move.landed = this.purse.award(move.id, SPACE_CASH, 'Green spaces');
      if (space === 'loss') move.landed = this.purse.award(move.id, -SPACE_CASH, 'Red spaces');
    }
    return moves;
  }

  /** Something in the gut goes wrong, set off by whoever stepped on it. */
  gutEvent(ids: number[], nameOf: (id: number) => string): GutEvent {
    // The tapeworm has nobody to rob until someone has cash.
    const leader = [...ids].sort(this.purse.compare)[0];
    const last = [...ids].sort(this.purse.compare).at(-1)!;
    const loot = Math.min(1000, Math.floor(this.purse.of(leader).cash / 200) * 100);
    const kinds = loot && leader !== last ? 3 : 2;
    switch (Math.floor(this.random() * kinds)) {
      case 0:
        for (const id of ids) this.at.set(id, Math.max(0, this.spaceOf(id) - BURP));
        return { title: 'Burp', text: `The body burps and blows everyone back ${BURP} spaces.` };
      case 1: {
        const spaces = shuffle(ids.map((id) => this.spaceOf(id)));
        ids.forEach((id, i) => this.at.set(id, spaces[i]));
        return { title: 'Flood', text: 'A wave of something warm washes everyone onto somebody else’s space.' };
      }
      default:
        this.purse.award(leader, -loot, 'Tapeworm');
        this.purse.award(last, loot, 'Tapeworm');
        return { title: 'Tapeworm', text: `A tapeworm robs ${nameOf(leader)} of ${dollars(loot)} and coughs it up for ${nameOf(last)}.` };
    }
  }

  /** Kidneys only sit on money spaces, away from the old spot and each other. */
  private newKidney(old = 0): number {
    const free = SPACES.map((_, i) => i).filter((i) => {
      const ahead = (i - old + SPACES.length) % SPACES.length;
      return (SPACES[i] === 'cash' || SPACES[i] === 'loss') && !this.kidneys.includes(i) && ahead >= 5;
    });
    return free[Math.floor(this.random() * free.length)];
  }
}
