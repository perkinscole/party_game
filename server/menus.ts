import type { MenuOption, PhoneScreen } from '../shared/protocol.ts';

export interface Menu {
  title: string;
  options: (Omit<MenuOption, 'choice'> & { run: () => void })[];
}

/** Questions waiting on each phone. A player answers theirs one at a time. */
export class Menus {
  private waiting = new Map<number, { key: number; menu: Menu }[]>();
  private nextKey = 1;

  clear(): void {
    this.waiting.clear();
  }

  /** Asks after anything else this player still has to answer. */
  ask(id: number, menu: Menu): void {
    const queue = this.waiting.get(id) ?? [];
    queue.push({ key: this.nextKey++, menu });
    this.waiting.set(id, queue);
  }

  pending(id: number): boolean {
    return Boolean(this.waiting.get(id)?.length);
  }

  screen(id: number, msLeft: number): PhoneScreen | null {
    const first = this.waiting.get(id)?.[0];
    if (!first) return null;
    return {
      kind: 'menu', key: first.key, title: first.menu.title, msLeft,
      options: first.menu.options.map(({ text, note, color }, choice) => ({ choice, text, note, color })),
    };
  }

  /** Returns false for a late or made-up answer. */
  pick(id: number, key: unknown, choice: unknown): boolean {
    const queue = this.waiting.get(id);
    if (!queue?.length || queue[0].key !== key || typeof choice !== 'number') return false;
    const option = queue[0].menu.options[choice];
    if (!option) return false;
    queue.shift();
    option.run();
    return true;
  }
}
