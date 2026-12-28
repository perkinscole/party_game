import {
  DUEL_CASH, ITEMS, moveMs, SPACES, START_CASH, TURN_CHOICES,
} from '../shared/board.ts';
import type { Item } from '../shared/board.ts';
import { MAX_ANSWER, MIN_FOR_POLITE, MIN_PLAYERS, NEEDS } from '../shared/tuning.ts';
import type {
  BoardMove, BoardState, Duel, Game, HostToServer, ItemUse, PhoneScreen, PlayerInfo, ServerToHost, ServerToPhone,
  ShowState, Standing,
} from '../shared/protocol.ts';
import { dollars } from '../shared/money.ts';
import { Board } from './board.ts';
import type { GutEvent } from './board.ts';
import { Menus } from './menus.ts';
import type { Menu } from './menus.ts';
import { pairUp, shuffle, tally } from './polite.ts';
import type { Match, Tally } from './polite.ts';
import { Purse } from './purse.ts';

/** What the show needs from the room. */
export interface Stage {
  players(): PlayerInfo[];
  toPhone(id: number, msg: ServerToPhone): void;
  toHost(msg: ServerToHost): void;
}

export interface Times {
  intro: number; again: number; roll: number; choose: number; ready: number; mash: number; slapped: number; event: number;
  writeOne: number; writeTwo: number; vote: number; reveal: number; scores: number;
}
export const DEFAULT_TIMES: Times = {
  intro: 9000, again: 4000, roll: 20_000, choose: 15_000, ready: 3000, mash: 6000, slapped: 4500, event: 6500,
  writeOne: 60_000, writeTwo: 90_000, vote: 20_000, reveal: 8000, scores: 9000,
};

type Phase =
  | { name: 'lobby' }
  | { name: 'intro'; game: Game }
  | { name: 'roll' }
  | { name: 'move'; before: BoardState; owned: Standing[]; uses: ItemUse[]; moves: BoardMove[] }
  | { name: 'choose' }
  | { name: 'duel'; startAt: number; over: boolean }
  | { name: 'event'; event: GutEvent }
  | { name: 'write' }
  | { name: 'vote'; match: Match }
  | { name: 'reveal'; match: Match; result: Tally }
  | { name: 'brawl'; key: number; round: number; rounds: number; ids: number[]; dead: Set<number> }
  | { name: 'scores'; game: Game; final: boolean };

/** Faster than this is not a thumb. */
const TAP_MS = 45;

/**
 * Runs one show from the lobby to the final scoreboard. Each turn, everyone moves
 * on the board at once, the spaces do their thing, and a minigame follows.
 */
export class Show {
  private stage: Stage;
  private prompts: string[];
  private times: Times;
  private unused: string[] = [];
  private phase: Phase = { name: 'lobby' };
  private matches: Match[] = [];
  private purse = new Purse();
  private board = new Board(this.purse);
  private menus = new Menus();
  private turn = 0;
  private turns = 0;
  /** One minigame on its own, with no board. */
  private solo = false;
  private seen = new Set<Game>();
  private rolls = new Map<number, number[]>();
  private uses: ItemUse[] = [];
  private duels: Duel[] = [];
  private taps = new Map<number, { count: number; at: number }>();
  private brawls = 0;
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

  start(game: Game, turns: number): void {
    const players = this.stage.players();
    if (this.phase.name !== 'lobby' || !Object.hasOwn(NEEDS, game) || players.length < NEEDS[game]) return;
    this.solo = game !== 'board';
    this.turns = TURN_CHOICES.find((n) => n === turns) ?? TURN_CHOICES[1];
    this.turn = 0;
    this.purse.clear();
    this.seen.clear();
    if (game !== 'board') return this.play(game);
    this.board.start(players.length);
    for (const { id } of players) this.welcome(id);
    this.intro('board', () => this.nextTurn());
  }

  get inLobby(): boolean {
    return this.phase.name === 'lobby';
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
    if (phase.name !== 'brawl' || msg.key !== phase.key) return;
    const last = msg.order.length - 1;
    msg.order.forEach((id, place) => {
      const survived = last > 0 ? Math.round((100 * (last - place)) / last) * 10 : 1000;
      if (place === 0) this.award(id, survived + 300, `Won round ${phase.round}`);
      else this.award(id, survived, 'Survival');
    });
    for (const [id, count] of msg.dunks) this.award(id, count * 200, 'Knockouts');
    if (phase.round < phase.rounds) this.brawl(phase.round + 1, phase.rounds);
    else this.endTurn('gas');
  }

  // ---- Called when phones come, go or answer ----

  arrived(id: number): void {
    if (this.phase.name !== 'lobby') this.welcome(id);
    this.sentScreens.delete(id);
    this.toPhone(id);
    this.toHost();
  }

  playersChanged(): void {
    if (this.phase.name === 'write') this.checkWriting();
    else if (this.phase.name === 'vote') this.checkVotes();
    else if (this.phase.name === 'roll' || this.phase.name === 'choose') this.checkMenus();
  }

  pick(id: number, key: unknown, choice: unknown): void {
    if (!this.menus.pick(id, key, choice)) return;
    this.toPhone(id);
    this.checkMenus();
  }

  /** Counts a slap in a duel. Returns false when there is nobody to slap. */
  tap(id: number): boolean {
    const { phase } = this;
    const now = Date.now();
    if (phase.name !== 'duel' || phase.over || now < phase.startAt) return false;
    if (!this.duels.some((d) => d.by === id || d.on === id)) return false;
    const taps = this.taps.get(id) ?? { count: 0, at: 0 };
    if (now - taps.at < TAP_MS) return false;
    this.taps.set(id, { count: taps.count + 1, at: now });
    return true;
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

  // ---- The board ----

  private ids(): number[] {
    return this.stage.players().map((p) => p.id);
  }

  private nameOf(id: number): string {
    return this.stage.players().find((p) => p.id === id)?.name ?? 'Someone who left';
  }

  /** Gives a new player the same start as everyone else. */
  private welcome(id: number): void {
    if (!this.solo && !this.purse.has(id)) this.purse.award(id, START_CASH, 'Starting cash');
  }

  /** Explains a game the first time, and only names it after that. */
  private intro(game: Game, next: () => void): void {
    const ms = this.seen.has(game) ? this.times.again : this.times.intro;
    this.seen.add(game);
    this.enter({ name: 'intro', game }, ms, next);
  }

  private nextTurn(): void {
    this.turn++;
    this.rolls.clear();
    this.uses = [];
    this.duels = [];
    this.menus.clear();
    for (const id of this.ids()) this.menus.ask(id, this.rollMenu(id));
    this.enter({ name: 'roll' }, this.times.roll, () => this.move());
  }

  private rollMenu(id: number): Menu {
    const roll = (numbers: () => number[]) => () => { this.rolls.set(id, numbers()); };
    const options: Menu['options'] = [
      { text: 'Fair block', note: 'Any number from 1 to 10', run: roll(() => [oneToTen()]) },
      { text: 'Dodgy block', note: 'Either 0 or 12', run: roll(() => [Math.random() < 0.5 ? 0 : 12]) },
    ];
    const { item } = this.purse.of(id);
    if (item) {
      const rivals = this.ids().filter((r) => r !== id && (item !== 'spoon' || this.purse.of(r).kidneys));
      const use = () => {
        if (item === 'steroids') {
          this.use({ by: id, item, on: null, worked: true });
          this.rolls.set(id, [oneToTen(), oneToTen()]);
          return;
        }
        this.menus.ask(id, this.rivalMenu(`${ITEMS[item].name}: pick your victim`, rivals, (on) => {
          this.use({ by: id, item, on, worked: item === 'laxative' || Math.random() < 0.5 });
          this.menus.ask(id, this.rollMenu(id));
        }));
      };
      if (item === 'steroids' || rivals.length) {
        options.push({ text: `Use your ${ITEMS[item].name.toLowerCase()}`, note: ITEMS[item].text, run: use });
      }
    }
    return { title: `Turn ${this.turn} of ${this.turns}`, options };
  }

  private rivalMenu(title: string, rivals: number[], run: (id: number) => void): Menu {
    const players = this.stage.players();
    return {
      title,
      options: rivals.map((id) => {
        const { cash, kidneys } = this.purse.of(id);
        const { name, color } = players.find((p) => p.id === id)!;
        return { text: name, color, note: `${kidneys} ${kidneys === 1 ? 'kidney' : 'kidneys'}, ${dollars(cash)}`, run: () => run(id) };
      }),
    };
  }

  private use(use: ItemUse): void {
    this.purse.of(use.by).item = null;
    this.uses.push(use);
  }

  private checkMenus(): void {
    if (this.choosing().length) this.toHost();
    else this.next?.();
  }

  private choosing(): number[] {
    return this.stage.players().filter((p) => p.connected && this.menus.pending(p.id)).map((p) => p.id);
  }

  private move(): void {
    this.menus.clear();
    const ids = this.ids();
    const before = this.board.state(ids);
    const owned = ids.map((id) => this.purse.standing(id));
    // Whoever left after using or being hit by something is no longer part of it.
    this.uses = this.uses.filter((u) => ids.includes(u.by) && (u.on === null || ids.includes(u.on)));
    for (const use of this.uses) {
      if (use.item !== 'spoon') continue;
      const victim = this.purse.of(use.on!);
      if (!victim.kidneys) use.worked = false; // Someone else's spoon got there first.
      if (!use.worked) continue;
      victim.kidneys--;
      this.purse.of(use.by).kidneys++;
    }
    const stuck = new Set(this.uses.filter((u) => u.item === 'laxative').map((u) => u.on));
    const moves = this.board.move(new Map(
      ids.map((id) => [id, stuck.has(id) ? [] : this.rolls.get(id) ?? [oneToTen()]]),
    ));
    this.enter({ name: 'move', before, owned, uses: this.uses, moves }, moveMs(this.uses, moves), () => this.land(moves));
  }

  /** Asks whoever stopped at a slap space or came past a shop what they want. */
  private land(moves: BoardMove[]): void {
    this.menus.clear();
    const ids = this.ids();
    const slappers = moves.filter((m) => m.path.length && ids.includes(m.id) && SPACES[m.path.at(-1)!] === 'slap');
    for (const { id } of slappers) {
      const rivals = ids.filter((r) => r !== id);
      if (!rivals.length) continue;
      this.menus.ask(id, this.rivalMenu(`Slap duel for ${dollars(DUEL_CASH)}. Who do you want?`, rivals, (on) => this.challenge(id, on)));
    }
    for (const { id, path } of moves) {
      if (ids.includes(id) && path.some((space) => SPACES[space] === 'shop')) this.offerShop(id);
    }
    if (!ids.some((id) => this.menus.pending(id))) return this.duel(moves);
    this.enter({ name: 'choose' }, this.times.choose, () => {
      // Nobody gets out of a duel by looking away.
      for (const { id } of slappers) {
        const rivals = this.ids().filter((r) => r !== id);
        if (rivals.length && !this.duels.some((d) => d.by === id)) this.challenge(id, shuffle(rivals)[0]);
      }
      this.duel(moves);
    });
  }

  private challenge(by: number, on: number): void {
    this.duels.push({ by, on, taps: [0, 0], winner: null, cash: 0 });
  }

  private offerShop(id: number): void {
    const { cash, item } = this.purse.of(id);
    const goods = (Object.keys(ITEMS) as Item[]).filter((i) => i !== item && ITEMS[i].price <= cash);
    if (!goods.length) return;
    const title = item
      ? `Black market. You can carry one thing, so this replaces your ${ITEMS[item].name.toLowerCase()}.`
      : 'Black market. You can carry one thing.';
    this.menus.ask(id, {
      title,
      options: [
        ...goods.map((i) => ({
          text: `${ITEMS[i].name}, ${dollars(ITEMS[i].price)}`, note: ITEMS[i].text,
          run: () => {
            this.purse.award(id, -ITEMS[i].price, 'Shopping');
            this.purse.of(id).item = i;
          },
        })),
        { text: 'Nothing, thanks', run: () => {} },
      ],
    });
  }

  /** Everyone who was picked slaps at the same time. */
  private duel(moves: BoardMove[]): void {
    this.menus.clear();
    const ids = this.ids();
    this.duels = this.duels.filter((d) => ids.includes(d.by) && ids.includes(d.on));
    if (!this.duels.length) return this.gut(moves);
    this.taps.clear();
    const { ready, mash } = this.times;
    this.enter({ name: 'duel', startAt: Date.now() + ready, over: false }, ready + mash, () => {
      for (const duel of this.duels) {
        const count = (id: number) => this.taps.get(id)?.count ?? 0;
        duel.taps = [count(duel.by), count(duel.on)];
        if (duel.taps[0] === duel.taps[1]) continue;
        const [winner, loser] = duel.taps[0] > duel.taps[1] ? [duel.by, duel.on] : [duel.on, duel.by];
        duel.winner = winner;
        duel.cash = -this.award(loser, -DUEL_CASH, 'Lost a duel');
        this.award(winner, duel.cash, 'Won a duel');
      }
      this.enter({ name: 'duel', startAt: 0, over: true }, this.times.slapped, () => this.gut(moves));
    });
  }

  /** One event a turn at most, however many people stepped in it. */
  private gut(moves: BoardMove[]): void {
    const ids = this.ids();
    const hit = moves.some((m) => m.path.length && ids.includes(m.id) && SPACES[m.path.at(-1)!] === 'gut');
    if (!hit) return this.minigame();
    const event = this.board.gutEvent(ids, (id) => this.nameOf(id));
    this.enter({ name: 'event', event }, this.times.event, () => this.minigame());
  }

  private minigame(): void {
    const enough = this.stage.players().length >= MIN_FOR_POLITE;
    this.play(enough && this.turn % 2 ? 'polite' : 'gas');
  }

  private play(game: 'polite' | 'gas'): void {
    // A brawl on its own is a longer one.
    const rounds = (this.stage.players().length <= 4 ? 2 : 1) + (this.solo ? 1 : 0);
    this.intro(game, () => (game === 'polite' ? this.write() : this.brawl(1, rounds)));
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
    if (!match) return this.endTurn('polite');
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

  private brawl(round: number, rounds: number): void {
    const ids = this.stage.players().filter((p) => p.connected).map((p) => p.id);
    if (ids.length < MIN_PLAYERS) return this.endTurn('gas');
    // The big screen ends the round. Skipping goes straight to the scores.
    this.enter({ name: 'brawl', key: ++this.brawls, round, rounds, ids, dead: new Set() });
    this.next = () => this.endTurn('gas');
  }

  // ---- Scores ----

  private award(id: number, amount: number, reason: string): number {
    return this.ids().includes(id) ? this.purse.award(id, amount, reason) : 0;
  }

  private endTurn(game: Game): void {
    const final = this.solo || this.turn >= this.turns;
    this.enter({ name: 'scores', game, final }, final ? 0 : this.times.scores, () => {
      this.purse.settle();
      if (final) this.stop();
      else this.nextTurn();
    });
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
    const { phase } = this;
    // The big screen is still acting out the move, so do not give away how it ends.
    const standings = phase.name === 'move' ? phase.owned : this.ids().map((id) => this.purse.standing(id));
    this.stage.toHost({ t: 'show', show: this.state(), standings });
  }

  private state(): ShowState {
    const { phase } = this;
    const msLeft = this.msLeft();
    switch (phase.name) {
      case 'lobby': return { phase: 'lobby' };
      case 'intro': return { phase: 'intro', game: phase.game, solo: this.solo, msLeft };
      case 'roll': return {
        phase: 'roll', board: this.board.state(this.ids()), turn: this.turn, turns: this.turns, waiting: this.choosing(), msLeft,
      };
      case 'move': return { phase: 'move', board: phase.before, uses: phase.uses, moves: phase.moves, msLeft };
      case 'choose': return { phase: 'choose', board: this.board.state(this.ids()), waiting: this.choosing(), msLeft };
      case 'duel': return {
        phase: 'duel', board: this.board.state(this.ids()), duels: this.duels, over: phase.over,
        startsIn: Math.max(0, phase.startAt - Date.now()), msLeft,
      };
      case 'event': return { phase: 'event', board: this.board.state(this.ids()), ...phase.event, msLeft };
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
      case 'brawl': return { phase: 'brawl', key: phase.key, round: phase.round, rounds: phase.rounds, ids: phase.ids };
      case 'scores': return {
        phase: 'scores', game: phase.game, solo: this.solo, final: phase.final, msLeft,
        rows: this.ids().sort(this.purse.compare).map((id) => this.purse.row(id)),
      };
    }
  }

  /** Sends a phone its screen, but only when it changed, so typing is never interrupted. */
  private toPhone(id: number): void {
    const screen = this.screen(id);
    const key = JSON.stringify({ ...screen, msLeft: 0, startsIn: 0 });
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
      case 'roll':
      case 'choose': return this.menus.screen(id, msLeft) ?? { kind: 'wait', text: 'Look at the big screen' };
      case 'move': {
        const move = phase.moves.find((m) => m.id === id);
        return { kind: 'wait', text: move?.rolls.length ? `You rolled ${move.rolls.join(' and ')}` : 'You are not moving this turn' };
      }
      case 'duel': {
        const rivals = this.duels.flatMap((d) => (d.by === id ? [d.on] : d.on === id ? [d.by] : []));
        if (!rivals.length) return { kind: 'wait', text: 'Watch the slapping' };
        if (!phase.over) {
          return {
            kind: 'mash', rivals: [...new Set(rivals)].map((r) => this.nameOf(r)).join(' and '),
            startsIn: Math.max(0, phase.startAt - Date.now()), msLeft,
          };
        }
        const won = this.duels.filter((d) => d.winner === id).length;
        const lost = this.duels.filter((d) => (d.by === id || d.on === id) && d.winner !== null && d.winner !== id).length;
        return { kind: 'wait', text: won > lost ? 'You won' : lost > won ? 'You got slapped silly' : 'A draw' };
      }
      case 'event': return { kind: 'wait', text: 'Look at the big screen' };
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
        const { cash, kidneys } = this.purse.of(id);
        if (this.solo) return { kind: 'wait', text: `You made ${dollars(cash)}` };
        return { kind: 'wait', text: `You have ${kidneys} Golden ${kidneys === 1 ? 'Kidney' : 'Kidneys'} and ${dollars(cash)}` };
      }
    }
  }
}

function oneToTen(): number {
  return 1 + Math.floor(Math.random() * 10);
}
