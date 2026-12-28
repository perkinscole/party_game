import type { PlayerInfo, ShowState } from '../../shared/protocol.ts';

const RULES = {
  awful: ['Say Something Awful', 'Finish the prompt on your phone with the worst thing you can think of. Then everyone votes for the funniest answer.'],
  gas: ['Gas Attack', 'Hold the button to build gas and let go to launch. Your blast hurts whoever is behind you. Punch and jump to stay alive. Hold too long and you soil yourself. Last one on the plate wins.'],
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

  show(state: ShowState): void {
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
        const [title, rules] = RULES[state.game];
        return [el('h1', '', title), el('p', 'rules', rules), this.clock];
      }
      case 'write':
        return [
          el('h1', '', 'Write something awful'), this.clock,
          el('p', '', 'Still thinking:'), el('div', 'chips', ...state.waiting.map((id) => this.chip(id))),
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
            el('p', 'worth', `+${a.teeth} teeth`),
            el('div', 'chips', ...a.voters.map((id) => this.chip(id))),
          ))),
          ...(state.knockout ? [el('p', 'stamp', 'KNOCKOUT!')] : []),
          ...(state.answers.length === 1 ? [el('p', '', 'Nobody else answered. Wins by default.')] : []),
        ];
      case 'scores': {
        const board = el('div', 'scores', ...state.rows.map((row, i) => el(
          'div', 'score', `${i + 1}.`, this.chip(row.id), el('span', 'total', `${row.teeth}`),
          el('span', 'gain', row.gained ? `+${row.gained}` : ''),
        )));
        board.style.setProperty('--rows', String(state.rows.length > 8 ? Math.ceil(state.rows.length / 2) : state.rows.length));
        if (!state.final) return [el('h1', '', 'Teeth so far'), board];
        const best = state.rows[0]?.teeth ?? 0;
        if (best === 0) return [el('h1', '', 'Everyone loses'), board, el('p', '', 'Press Enter to go back to the lobby')];
        const winners = state.rows.filter((r) => r.teeth === best).map((r) => this.players.get(r.id)?.name ?? '?');
        return [
          el('h1', '', `${winners.join(' and ')} ${winners.length > 1 ? 'win' : 'wins'}!`), board,
          el('p', '', 'Press Enter to go back to the lobby'),
        ];
      }
    }
  }
}
