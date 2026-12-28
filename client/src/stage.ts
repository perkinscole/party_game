import { DUEL_CASH, KIDNEY_PRICE, LAP_CASH, SPACE_CASH } from '../../shared/board.ts';
import type { Space } from '../../shared/board.ts';
import { dollars } from '../../shared/money.ts';
import type { Duel, PlayerInfo, ShowState } from '../../shared/protocol.ts';
import { SPACE_COLORS } from './board.ts';
import type { Setting } from './sets.ts';

/** What the main menu says about each game. */
export const MENU = {
  board: { title: 'Main game', text: 'Cross the board, win minigames and buy Golden Kidneys' },
  polite: { title: 'Polite Company', text: 'Finish the sentence, then vote' },
  gas: { title: 'Gas Attack', text: 'Fart rivals off a shrinking plate' },
} as const;

const RULES = {
  board: {
    title: 'The body',
    rules: `You have been swallowed. Hit a block on your phone and everyone moves at once. Reach a Golden Kidney with ${dollars(KIDNEY_PRICE)} and you buy it on the spot.`,
    pays: 'Most Golden Kidneys wins. Minigames after every turn pay the cash.',
  },
  polite: {
    title: 'Polite Company',
    rules: 'Finish the sentence on your phone. The table votes for its favorite.',
    pays: 'Every vote pays cash.',
  },
  gas: {
    title: 'Gas Attack',
    rules: 'Hold the button to build gas and let go to launch. Your blast shoves whoever is behind you. Punch and jump to stay alive. Hold too long and you soil yourself.',
    pays: 'Outlast people for cash. Every knockout pays $200.',
  },
} as const;

const LEGEND: [Space, string, string][] = [
  ['cash', '+$', `Gain ${dollars(SPACE_CASH)}`],
  ['loss', '−$', `Lose ${dollars(SPACE_CASH)}`],
  ['slap', 'SLAP', `Slap a rival for ${dollars(DUEL_CASH)}`],
  ['shop', 'SHOP', 'Buy something nasty'],
  ['gut', '?', 'Something goes wrong'],
  ['start', 'GO', `${dollars(LAP_CASH)} for every lap`],
];

/** The board's cards leave the middle of the screen clear, and the others cover it. */
const HUD = new Set<ShowState['phase']>(['roll', 'move', 'choose', 'duel', 'event']);

type Child = Node | string;

function el(tag: string, className = '', ...children: Child[]): HTMLElement {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
}

/** Draws the cards that cover the arena between fights. */
export class StageView {
  private root: HTMLElement;
  private players: ReadonlyMap<number, PlayerInfo>;
  private endsAt = 0;
  private clock = el('p', 'timer');
  private goTimer = 0;
  private slaps = new Map<number, number>();

  constructor(root: HTMLElement, players: ReadonlyMap<number, PlayerInfo>) {
    this.root = root;
    this.players = players;
    setInterval(() => this.tick(), 200);
  }

  show(state: ShowState, setting: Setting): void {
    this.slaps.clear();
    this.root.className = `${setting} ${state.phase}${HUD.has(state.phase) ? ' hud' : ''}`;
    const cards = this.cards(state);
    this.root.hidden = cards.length === 0;
    this.root.replaceChildren(...cards);
    clearTimeout(this.goTimer);
    if (state.phase === 'duel' && !state.over) {
      this.goTimer = window.setTimeout(() => { this.root.querySelector('h2')!.textContent = 'Slap!'; }, state.startsIn);
    }
    this.endsAt = 'msLeft' in state ? performance.now() + state.msLeft : 0;
    this.tick();
  }

  /** Counts a slap while a duel is on. The server has the final say. */
  slap(id: number): void {
    const count = (this.slaps.get(id) ?? 0) + 1;
    this.slaps.set(id, count);
    for (const node of this.root.querySelectorAll(`[data-slaps="${id}"]`)) node.textContent = String(count);
  }

  private duel({ by, on, taps, winner, cash }: Duel, over: boolean): HTMLElement {
    const side = (id: number, count: number) => {
      const score = el('b', 'slaps', String(count));
      score.dataset.slaps = String(id);
      return el('div', winner === id ? 'side won' : 'side', this.chip(id), score);
    };
    return el('div', 'pair', side(by, taps[0]), el('span', 'versus', !over ? 'VS' : winner === null ? 'DRAW' : `+${dollars(cash)}`), side(on, taps[1]));
  }

  private tick(): void {
    this.clock.textContent = String(Math.max(0, Math.ceil((this.endsAt - performance.now()) / 1000)));
  }

  private chip(id: number): HTMLElement {
    const player = this.players.get(id);
    const chip = el('span', 'chip', player?.name ?? 'Someone who left');
    chip.style.background = player?.color ?? '#aaa';
    return chip;
  }

  private cards(state: ShowState): HTMLElement[] {
    switch (state.phase) {
      case 'lobby':
      case 'brawl':
      case 'move':
        return [];
      case 'roll':
        return [el('div', 'bar', el('h2', '', `Turn ${state.turn} of ${state.turns}`), el('p', '', 'Hit a block on your phone'), this.clock)];
      case 'choose':
        return [el('div', 'bar', el('h2', '', 'Shopping and slapping'), el('p', '', `Waiting for ${this.names(state.waiting)}`), this.clock)];
      case 'duel':
        return [
          el('div', 'bar', el('h2', '', state.over ? 'Slapped' : 'Get ready'),
            el('p', '', state.over ? '' : 'Tap as fast as you can. The most slaps wins.'), ...(state.over ? [] : [this.clock])),
          el('div', 'duels', ...state.duels.map((d) => this.duel(d, state.over))),
        ];
      case 'event':
        return [el('div', 'news', el('h1', '', state.title), el('p', '', state.text))];
      case 'intro': {
        const { title, rules, pays } = RULES[state.game];
        return [
          el('h1', '', title), el('p', 'rules', rules),
          ...(state.game === 'board' ? [el('div', 'legend', ...LEGEND.map(([kind, sign, text]) => {
            const badge = el('b', '', sign);
            badge.style.color = SPACE_COLORS[kind];
            return el('div', '', badge, text);
          }))] : []),
          el('p', 'pays', state.game === 'board' ? pays : `${pays} ${state.solo ? 'The richest player wins.' : 'Cash buys Golden Kidneys.'}`), this.clock,
        ];
      }
      case 'write':
        return [
          el('h1', '', 'Finish the sentence'), this.clock,
          el('p', '', `Waiting for ${state.waiting.length} ${state.waiting.length === 1 ? 'guest' : 'guests'}`),
        ];
      case 'vote':
        return [
          el('h2', '', state.prompt),
          el('div', 'answers', ...state.answers.map((text) => el('div', 'answer', el('p', 'text', text)))),
          this.clock, el('p', '', `Vote on your phone. ${state.voted} of ${state.voters} votes in.`),
        ];
      case 'reveal':
        return [
          el('h2', '', state.prompt),
          el('div', 'answers', ...state.answers.map((a) => el(
            'div', a.winner ? 'answer winner' : 'answer',
            el('p', 'text', a.text), el('div', 'chips', this.chip(a.author)),
            el('p', 'worth', `+${dollars(a.cash)}`),
            el('div', 'chips', ...a.voters.map((id) => this.chip(id))),
          ))),
          ...(state.knockout ? [el('p', 'stamp', 'Every single vote!')] : []),
          ...(state.answers.length === 1 ? [el('p', '', 'Nobody else answered. Wins by default.')] : []),
        ];
      case 'scores': {
        const board = el('div', 'scores', ...state.rows.map((row, i) => el(
          'div', 'score', `${i + 1}`, this.chip(row.id), kidneys(row.kidneys), el('span', 'total', dollars(row.cash)),
          el('span', 'gain', ...row.reasons.flatMap((r, n) => [n ? ', ' : '', el('span', '', r)])),
        )));
        board.classList.toggle('full', state.rows.length > 8);
        board.style.setProperty('--rows', String(state.rows.length > 8 ? Math.ceil(state.rows.length / 2) : state.rows.length));
        if (!state.final) return [el('h1', '', 'Standings'), board];
        const [best] = state.rows;
        const back = el('p', 'pays', 'Press R to play again, or Enter for the main menu');
        if (!best?.kidneys && !best?.cash) return [el('h1', '', 'Everyone loses'), board, back];
        const winners = state.rows.filter((r) => r.kidneys === best.kidneys && r.cash === best.cash)
          .map((r) => this.players.get(r.id)?.name ?? '?');
        return [
          el('h1', '', `${winners.join(' and ')} ${winners.length > 1 ? 'win' : 'wins'}!`),
          el('p', '', state.solo ? `${dollars(best.cash)} of pure talent` : best.kidneys
            ? `${best.kidneys} Golden ${best.kidneys === 1 ? 'Kidney' : 'Kidneys'} and ${dollars(best.cash)}`
            : 'Nobody has a kidney, so the richest wins'),
          board, back,
        ];
      }
    }
  }

  private names(ids: number[]): string {
    const names = ids.slice(0, 3).map((id) => this.players.get(id)?.name ?? '?').join(', ');
    return ids.length > 3 ? `${names} and ${ids.length - 3} more` : names;
  }
}

/** A gold badge with the number of kidneys, or nothing. */
export function kidneys(count: number): HTMLElement {
  return el('span', count ? 'kidneys' : 'kidneys none', ...(count ? [el('i'), String(count)] : []));
}
