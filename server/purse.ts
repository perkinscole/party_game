import type { Item } from '../shared/board.ts';
import { dollars } from '../shared/money.ts';
import type { ScoreRow, Standing } from '../shared/protocol.ts';

interface Owned { cash: number; kidneys: number; item: Item | null; earned: Map<string, number> }

/** Everything the players own, and what they got it for. */
export class Purse {
  private owned = new Map<number, Owned>();

  clear(): void {
    this.owned.clear();
  }

  has(id: number): boolean {
    return this.owned.has(id);
  }

  of(id: number): Owned {
    let owned = this.owned.get(id);
    if (!owned) {
      owned = { cash: 0, kidneys: 0, item: null, earned: new Map() };
      this.owned.set(id, owned);
    }
    return owned;
  }

  /** Gives or takes cash. Nobody can owe, so it returns what really changed hands. */
  award(id: number, amount: number, reason: string): number {
    const owned = this.of(id);
    const change = Math.max(amount, -owned.cash);
    if (!change || !Number.isFinite(change)) return 0;
    owned.cash += change;
    owned.earned.set(reason, (owned.earned.get(reason) ?? 0) + change);
    return change;
  }

  /** The leader comes first: most kidneys, then most cash. */
  compare = (a: number, b: number): number => {
    const [x, y] = [this.of(a), this.of(b)];
    return y.kidneys - x.kidneys || y.cash - x.cash;
  };

  standing(id: number): Standing {
    const { cash, kidneys, item } = this.of(id);
    return { id, cash, kidneys, item };
  }

  row(id: number): ScoreRow {
    const { cash, kidneys, earned } = this.of(id);
    const amounts = [...earned].filter(([, amount]) => amount);
    return {
      id, cash, kidneys,
      gained: amounts.reduce((sum, [, amount]) => sum + amount, 0),
      // The biggest three. More would not fit next to 14 other players.
      reasons: amounts.sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 3)
        .map(([reason, amount]) => `${reason} ${dollars(amount)}`),
    };
  }

  /** Forgets the reasons, but not the money. */
  settle(): void {
    for (const owned of this.owned.values()) owned.earned.clear();
  }
}
