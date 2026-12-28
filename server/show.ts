import { MAX_ANSWER, MIN_FOR_POLITE, MIN_PLAYERS } from '../shared/tuning.ts';
import type {
  Game, HostToServer, PhoneScreen, PlayerInfo, ServerToHost, ServerToPhone, ShowState,
} from '../shared/protocol.ts';
import { dollars } from '../shared/money.ts';
import { pairUp, shuffle, tally } from './polite.ts';
import type { Match, Tally } from './polite.ts';

/** What the show needs from the room. */
export interface Stage {
  players(): PlayerInfo[];
  toPhone(id: number, msg: ServerToPhone): void;
  toHost(msg: ServerToHost): void;
}

export interface Times {
  intro: number; writeOne: number; writeTwo: number; vote: number; reveal: number; scores: number;
}
export const DEFAULT_TIMES: Times = {
  intro: 7000, writeOne: 60_000, writeTwo: 90_000, vote: 20_000, reveal: 8000, scores: 9000,
};

type Phase =
  | { name: 'lobby' }
  | { name: 'intro'; game: Game }
  | { name: 'write' }
  | { name: 'vote'; match: Match }
  | { name: 'reveal'; match: Match; result: Tally }
  | { name: 'brawl'; round: number; rounds: number; ids: number[]; dead: Set<number> }
  | { name: 'scores'; game: Game; final: boolean };

/** Runs one show from the lobby to the final scoreboard. */
export class Show {
  private stage: Stage;
  private prompts: string[];
  private times: Times;
  private unused: string[] = [];
  private phase: Phase = { name: 'lobby' };
  private matches: Match[] = [];
  private cash = new Map<number, number>();
  /** What each player earned since the last scoreboard, by reason. */
  private earned = new Map<number, Map<string, number>>();
  private timer: NodeJS.Timeout | undefined;
  private deadline = 0;
  private next: (() => void) | null = null;
  private sentScreens = new Map<number, string>();

  constructor(stage: Stage, prompts: string[], times: Times) {
    this.stage = stage;
    this.prompts = prompts;
    this.times = times;
  }

  // ---- Called by the big screen ----

  start(): void {
    if (this.phase.name !== 'lobby' || this.stage.players().length < MIN_PLAYERS) return;
    this.cash.clear();
    this.earned.clear();
    if (this.stage.players().length >= MIN_FOR_POLITE) {
      this.enter({ name: 'intro', game: 'polite' }, this.times.intro, () => this.write());
    } else {
      this.introGas();
    }
  }

  skip(): void {
    this.next?.();
  }

  stop(): void {
    this.enter({ name: 'lobby' });
  }

  hostArrived(): void {
    this.toHost();
  }

  fell(id: number): void {
    if (this.phase.name !== 'brawl') return;
    this.phase.dead.add(id);
    this.toPhone(id);
  }

  brawlOver(msg: Extract<HostToServer, { t: 'brawlOver' }>): void {
    const { phase } = this;
    if (phase.name !== 'brawl' || msg.round !== phase.round) return;
    const last = msg.order.length - 1;
    msg.order.forEach((id, place) => {
      const survived = last > 0 ? Math.round((100 * (last - place)) / last) * 10 : 1000;
      if (place === 0) this.award(id, survived + 300, `Won round ${phase.round}`);
      else this.award(id, survived, 'Survival');
    });
    for (const [id, count] of msg.dunks) this.award(id, count * 200, 'Knockouts');
    if (phase.round < phase.rounds) this.brawl(phase.round + 1, phase.rounds);
    else this.finish();
  }

  // ---- Called when phones come, go or answer ----

  arrived(id: number): void {
    this.sentScreens.delete(id);
    this.toPhone(id);
    this.toHost();
  }

  playersChanged(): void {
    if (this.phase.name === 'write') this.checkWriting();
    else if (this.phase.name === 'vote') this.checkVotes();
  }

  answer(id: number, key: number, text: unknown): void {
    const match = this.matches[key];
    if (this.phase.name !== 'write' || !match?.authors.includes(id) || match.answers.has(id)) return;
    if (typeof text !== 'string') return;
    const clean = [...text.replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ').trim()]
      .slice(0, MAX_ANSWER).join('');
    if (!clean) return;
    match.answers.set(id, clean);
    this.toPhone(id);
    this.checkWriting();
  }

  vote(id: number, key: number, choice: unknown): void {
    const { phase } = this;
    if (phase.name !== 'vote' || this.matches.indexOf(phase.match) !== key) return;
    const { match } = phase;
    if (typeof choice !== 'number' || !match.options[choice]) return;
    if (!this.voters(match).includes(id) || match.votes.has(id)) return;
    if (match.options[choice].author === id) return;
    match.votes.set(id, choice);
    this.toPhone(id);
    this.checkVotes();
  }

  // ---- Polite Company ----

  private write(): void {
    const groups = pairUp(shuffle(this.stage.players().map((p) => p.id)));
    this.matches = groups.map((authors) => ({
      prompt: this.drawPrompt(), authors, answers: new Map(), options: [], votes: new Map(),
    }));
    const each = this.matches.filter((m) => m.authors.includes(groups[0][0])).length;
    this.enter({ name: 'write' }, each > 1 ? this.times.writeTwo : this.times.writeOne, () => this.voteOn(0));
  }

  private drawPrompt(): string {
    if (!this.unused.length) this.unused = shuffle(this.prompts);
    return this.unused.pop() ?? 'All I need is ____.';
  }

  private stillWriting(): number[] {
    return this.stage.players()
      .filter((p) => p.connected && this.matches.some((m) => m.authors.includes(p.id) && !m.answers.has(p.id)))
      .map((p) => p.id);
  }

  private checkWriting(): void {
    if (this.stillWriting().length) this.toHost();
    else this.next?.();
  }

  private voteOn(index: number): void {
    const match = this.matches[index];
    if (!match) return this.scores('polite', false, () => this.introGas());
    match.options = shuffle([...match.answers].map(([author, text]) => ({ author, text })));
    if (match.options.length === 0) return this.voteOn(index + 1);
    if (match.options.length === 1) return this.reveal(index);
    this.enter({ name: 'vote', match }, this.times.vote, () => this.reveal(index));
  }

  /** Authors sit out, unless that leaves nobody to vote. Then they pick a rival's answer. */
  private voters(match: Match): number[] {
    const here = this.stage.players().filter((p) => p.connected).map((p) => p.id);
    const others = here.filter((id) => !match.authors.includes(id));
    if (others.length) return others;
    return here.filter((id) => match.options.some((o) => o.author !== id));
  }

  private checkVotes(): void {
    if (this.phase.name !== 'vote') return;
    const { match } = this.phase;
    if (this.voters(match).every((id) => match.votes.has(id))) this.next?.();
    else this.toHost();
  }

  private reveal(index: number): void {
    const match = this.matches[index];
    const result = tally(match);
    match.options.forEach((o, i) => this.award(o.author, result.cash[i], 'Votes'));
    this.enter({ name: 'reveal', match, result }, this.times.reveal, () => this.voteOn(index + 1));
  }

  // ---- Gas Attack ----

  private introGas(): void {
    const rounds = this.stage.players().length <= 4 ? 3 : 2;
    this.enter({ name: 'intro', game: 'gas' }, this.times.intro, () => this.brawl(1, rounds));
  }

  private brawl(round: number, rounds: number): void {
    const ids = this.stage.players().filter((p) => p.connected).map((p) => p.id);
    if (ids.length < MIN_PLAYERS) return this.finish();
    // The big screen ends the round. Skipping goes straight to the scores.
    this.enter({ name: 'brawl', round, rounds, ids, dead: new Set() });
    this.next = () => this.finish();
  }

  // ---- Scores ----

  private award(id: number, amount: number, reason: string): void {
    if (!amount || !Number.isFinite(amount) || !this.stage.players().some((p) => p.id === id)) return;
    this.cash.set(id, (this.cash.get(id) ?? 0) + amount);
    const reasons = this.earned.get(id) ?? new Map<string, number>();
    reasons.set(reason, (reasons.get(reason) ?? 0) + amount);
    this.earned.set(id, reasons);
  }

  private scores(game: Game, final: boolean, next: () => void): void {
    this.enter({ name: 'scores', game, final }, final ? 0 : this.times.scores, () => {
      this.earned.clear();
      next();
    });
  }

  private finish(): void {
    this.scores('gas', true, () => this.stop());
  }

  // ---- Moving on and telling everyone ----

  /** With no time given, the phase lasts until something else ends it. */
  private enter(phase: Phase, ms = 0, next: (() => void) | null = null): void {
    clearTimeout(this.timer);
    this.phase = phase;
    this.next = next;
    this.deadline = Date.now() + ms;
    if (ms && next) this.timer = setTimeout(next, ms);
    this.toHost();
    for (const player of this.stage.players()) this.toPhone(player.id);
  }

  private msLeft(): number {
    return Math.max(0, this.deadline - Date.now());
  }

  private toHost(): void {
    this.stage.toHost({ t: 'show', show: this.state(), cash: [...this.cash] });
  }

  private state(): ShowState {
    const { phase } = this;
    const msLeft = this.msLeft();
    switch (phase.name) {
      case 'lobby': return { phase: 'lobby' };
      case 'intro': return { phase: 'intro', game: phase.game, msLeft };
      case 'write': return { phase: 'write', waiting: this.stillWriting(), msLeft };
      case 'vote': {
        const { prompt, options, votes } = phase.match;
        return {
          phase: 'vote', prompt, answers: options.map((o) => o.text),
          voted: votes.size, voters: this.voters(phase.match).length, msLeft,
        };
      }
      case 'reveal': {
        const { match, result } = phase;
        return {
          phase: 'reveal', prompt: match.prompt, knockout: result.knockout, msLeft,
          answers: match.options.map((o, i) => ({
            text: o.text, author: o.author, cash: result.cash[i], winner: result.winners[i],
            voters: [...match.votes].filter(([, choice]) => choice === i).map(([voter]) => voter),
          })),
        };
      }
      case 'brawl': return { phase: 'brawl', round: phase.round, rounds: phase.rounds, ids: phase.ids };
      case 'scores': return {
        phase: 'scores', game: phase.game, final: phase.final, msLeft,
        rows: this.stage.players()
          .map((p) => {
            const earned = [...(this.earned.get(p.id) ?? [])];
            return {
              id: p.id, cash: this.cash.get(p.id) ?? 0,
              gained: earned.reduce((sum, [, amount]) => sum + amount, 0),
              reasons: earned.map(([reason, amount]) => `${reason} ${dollars(amount)}`),
            };
          })
          .sort((a, b) => b.cash - a.cash),
      };
    }
  }

  /** Sends a phone its screen, but only when it changed, so typing is never interrupted. */
  private toPhone(id: number): void {
    const screen = this.screen(id);
    const key = JSON.stringify({ ...screen, msLeft: 0 });
    if (this.sentScreens.get(id) === key) return;
    this.sentScreens.set(id, key);
    this.stage.toPhone(id, { t: 'screen', screen });
  }

  private screen(id: number): PhoneScreen {
    const { phase } = this;
    const msLeft = this.msLeft();
    switch (phase.name) {
      case 'lobby': return { kind: 'pad', dead: false };
      case 'intro': return { kind: 'wait', text: 'Look at the big screen' };
      case 'write': {
        const mine = this.matches.filter((m) => m.authors.includes(id));
        const todo = mine.find((m) => !m.answers.has(id));
        if (!todo) return { kind: 'wait', text: mine.length ? 'Sent' : 'You can vote in a moment' };
        return {
          kind: 'write', key: this.matches.indexOf(todo), prompt: todo.prompt,
          number: mine.indexOf(todo) + 1, of: mine.length, msLeft,
        };
      }
      case 'vote': {
        const { match } = phase;
        if (match.votes.has(id)) return { kind: 'wait', text: 'Vote counted' };
        if (!this.voters(match).includes(id)) return { kind: 'wait', text: 'Your answer is on the big screen' };
        return {
          kind: 'vote', key: this.matches.indexOf(match), prompt: match.prompt, msLeft,
          options: match.options.map((o, choice) => ({ choice, text: o.text, author: o.author }))
            .filter((o) => o.author !== id).map(({ choice, text }) => ({ choice, text })),
        };
      }
      case 'reveal': return { kind: 'wait', text: 'Look at the big screen' };
      case 'brawl': return phase.ids.includes(id)
        ? { kind: 'pad', dead: phase.dead.has(id) }
        : { kind: 'wait', text: 'You are in the next round' };
      case 'scores': {
        return { kind: 'wait', text: `You have ${dollars(this.cash.get(id) ?? 0)}` };
      }
    }
  }
}
