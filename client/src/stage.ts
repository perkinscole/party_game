import { dollars } from '../../shared/money.ts';
import type { PlayerInfo, ShowState } from '../../shared/protocol.ts';
import type { Setting } from './sets.ts';

const RULES = {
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

  constructor(root: HTMLElement, players: ReadonlyMap<number, PlayerInfo>) {
    this.root = root;
    this.players = players;
    setInterval(() => this.tick(), 200);
  }

  show(state: ShowState, setting: Setting): void {
    this.root.className = `${setting} ${state.phase}`;
    const cards = this.cards(state);
    this.root.hidden = cards.length === 0;
    this.root.replaceChildren(...cards);
    this.endsAt = 'msLeft' in state ? performance.now() + state.msLeft : 0;
    this.tick();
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
        return [];
      case 'intro': {
        const { title, rules, pays } = RULES[state.game];
        return [
          el('h1', '', title), el('p', 'rules', rules),
          el('p', 'pays', `${pays} The richest player at the end wins the show.`), this.clock,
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
          'div', 'score', `${i + 1}.`, this.chip(row.id), el('span', 'total', dollars(row.cash)),
          el('span', 'gain', row.reasons.join(', ')),
        )));
        board.style.setProperty('--rows', String(state.rows.length > 8 ? Math.ceil(state.rows.length / 2) : state.rows.length));
        if (!state.final) return [el('h1', '', 'Cash so far'), board];
        const best = state.rows[0]?.cash ?? 0;
        if (best === 0) return [el('h1', '', 'Everyone loses'), board, el('p', '', 'Press Enter to go back to the lobby')];
        const winners = state.rows.filter((r) => r.cash === best).map((r) => this.players.get(r.id)?.name ?? '?');
        return [
          el('h1', '', `${winners.join(' and ')} ${winners.length > 1 ? 'win' : 'wins'} with ${dollars(best)}!`), board,
          el('p', '', 'Press Enter to go back to the lobby'),
        ];
      }
    }
  }
}
