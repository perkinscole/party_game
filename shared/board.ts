// The board's layout and prices, which the server and the big screen both need.
import type { BoardMove, ItemUse } from './protocol.ts';

export type Space = 'start' | 'cash' | 'loss' | 'slap' | 'gut' | 'shop';

/** The loop, from the mouth all the way round to the exit, which is next to the mouth. */
export const SPACES: readonly Space[] = [
  'start', 'cash', 'cash', 'slap', 'loss', 'cash', 'gut',
  'cash', 'shop', 'cash', 'loss', 'slap', 'cash', 'cash',
  'gut', 'loss', 'cash', 'slap', 'cash', 'loss', 'cash',
  'shop', 'cash', 'gut', 'loss', 'cash', 'slap', 'cash',
];

export const START_CASH = 500;
export const KIDNEY_PRICE = 1500;
/** What a green space gives and a red space takes. */
export const SPACE_CASH = 300;
export const LAP_CASH = 300;
export const DUEL_CASH = 500;

export type Item = 'laxative' | 'steroids' | 'spoon';
export const ITEMS: Record<Item, { name: string; price: number; text: string }> = {
  laxative: { name: 'Laxative', price: 300, text: 'A rival spends a turn on the toilet and cannot move.' },
  steroids: { name: 'Steroids', price: 400, text: 'Hit two blocks and move the total.' },
  spoon: { name: 'Rusty spoon', price: 800, text: 'Scoop out a rival’s Golden Kidney. Works half the time.' },
};

export const TURN_CHOICES = [3, 5, 8, 12] as const;

// How long each part of a move takes on the big screen.
export const ITEM_MS = 2200;
export const HIT_MS = 1700;
export const STEP_MS = 270;
export const SETTLE_MS = 2200;

/** When the walking starts: first items are used, then everyone hits their block. */
export function walkFrom(uses: ItemUse[]): number {
  return uses.length * ITEM_MS + HIT_MS;
}

export function moveMs(uses: ItemUse[], moves: BoardMove[]): number {
  return walkFrom(uses) + Math.max(0, ...moves.map((m) => m.path.length)) * STEP_MS + SETTLE_MS;
}
