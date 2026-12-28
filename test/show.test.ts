import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { SPACES } from '../shared/board.ts';
import { Board } from '../server/board.ts';
import { pairUp, tally } from '../server/polite.ts';
import type { Match } from '../server/polite.ts';
import { Purse } from '../server/purse.ts';
import { Show } from '../server/show.ts';
import type { PhoneScreen, PlayerInfo, ShowState } from '../shared/protocol.ts';

const TIMES = {
  intro: 100, again: 100, roll: 1000, choose: 1000, ready: 100, mash: 500, slapped: 100, event: 100,
  writeOne: 1000, writeTwo: 2000, vote: 500, reveal: 100, scores: 100,
};

beforeEach(() => mock.timers.enable({ apis: ['setTimeout', 'Date'] }));
afterEach(() => mock.timers.reset());

function setUp(count: number) {
  const players: PlayerInfo[] = Array.from({ length: count }, (_, i) => ({
    id: i + 1, name: `P${i + 1}`, color: '#fff', face: '', connected: true, bot: false,
  }));
  const screens = new Map<number, PhoneScreen>();
  const sent: number[] = [];
  let state: ShowState = { phase: 'lobby' };
  const show = new Show({
    players: () => players,
    toPhone: (id, msg) => {
      if (msg.t === 'screen') { screens.set(id, msg.screen); sent.push(id); }
    },
    toHost: (msg) => { if (msg.t === 'show') state = msg.show; },
  }, Array.from({ length: 30 }, (_, i) => `Prompt ${i}`), TIMES);
  const screen = <K extends PhoneScreen['kind']>(id: number, kind: K) => {
    const s = screens.get(id)!;
    assert.equal(s.kind, kind);
    return s as Extract<PhoneScreen, { kind: K }>;
  };
  /** Starts a show and skips the board, up to the first minigame. */
  const toMinigame = () => {
    show.start('board', 3);
    for (let i = 0; i < 20 && state.phase !== 'write' && state.phase !== 'brawl'; i++) show.skip();
  };
  const answerAll = () => {
    for (let pass = 0; pass < 2; pass++) {
      for (const p of players) {
        const s = screens.get(p.id)!;
        if (s.kind === 'write') show.answer(p.id, s.key, `Answer from ${p.id}`);
      }
    }
  };
  const voteAll = () => {
    for (const p of players) {
      const s = screens.get(p.id)!;
      if (s.kind === 'vote') show.vote(p.id, s.key, s.options[0].choice);
    }
  };
  return { show, players, screens, sent, screen, toMinigame, answerAll, voteAll, state: () => state };
}

test('everyone writes, and there are never more than seven matches', () => {
  for (let n = 3; n <= 15; n++) {
    const ids = Array.from({ length: n }, (_, i) => i + 1);
    const groups = pairUp(ids);
    assert.ok(groups.length <= 7, `${n} players: ${groups.length} matches`);
    for (const id of ids) {
      assert.equal(groups.filter((g) => g.includes(id)).length, n <= 7 ? 2 : 1);
    }
    for (const g of groups) assert.equal(new Set(g).size, g.length);
  }
});

function match(options: number, votes: number[]): Match {
  return {
    prompt: '', authors: [], answers: new Map(),
    options: Array.from({ length: options }, (_, i) => ({ author: i, text: '' })),
    votes: new Map(votes.map((v, i) => [100 + i, v])),
  };
}

test('votes are worth cash', () => {
  assert.deepEqual(tally(match(2, [0, 0, 1, 1])).cash, [800, 800]);
  assert.deepEqual(tally(match(2, [0, 0, 0, 1])).cash, [1050, 250]);
  assert.deepEqual(tally(match(2, [1, 1, 1])), { cash: [0, 1800], winners: [false, true], knockout: true });
  assert.equal(tally(match(2, [1])).knockout, false);
  assert.deepEqual(tally(match(2, [])).cash, [0, 0]);
  assert.deepEqual(tally(match(1, [])).cash, [800]);
});

for (const count of [2, 3, 5, 15]) {
  test(`a full show runs from start to final scores with ${count} players`, () => {
    const s = setUp(count);
    s.show.start('board', 3);
    const seen = new Set<string>();
    const reasons: string[] = [];
    for (let i = 0; i < 5000 && s.state().phase !== 'lobby'; i++) {
      const state = s.state();
      seen.add(state.phase);
      for (const p of s.players) {
        const screen = s.screens.get(p.id)!;
        if (screen.kind === 'menu') {
          s.show.pick(p.id, screen.key, screen.options[Math.floor(Math.random() * screen.options.length)].choice);
        }
      }
      if (state.phase === 'write') s.answerAll();
      else if (state.phase === 'vote') s.voteAll();
      else if (state.phase === 'brawl') {
        s.show.brawlOver({ t: 'brawlOver', key: state.key, order: state.ids, dunks: [[state.ids[0], 1]] });
      } else if (state.phase === 'scores') {
        assert.equal(state.rows.length, count);
        reasons.push(...state.rows.flatMap((r) => r.reasons));
        assert.ok(state.rows.every((r) => r.cash >= 0 && r.kidneys >= 0));
        if (state.final) s.show.skip();
      }
      mock.timers.tick(50);
    }
    assert.equal(s.state().phase, 'lobby');
    for (const phase of ['intro', 'roll', 'move', 'brawl', 'scores']) assert.ok(seen.has(phase), phase);
    assert.equal(seen.has('write'), count > 2);
    // Every scoreboard explains where the new money came from.
    assert.match(reasons.join(), /Won round 1 \$1,300/);
  });
}

test('a minigame can be played on its own, and has its own winner', () => {
  const gas = setUp(2);
  gas.show.start('polite', 5);
  assert.equal(gas.state().phase, 'lobby'); // Two people cannot vote on each other.
  gas.show.start('gas', 5);
  gas.show.skip();
  for (let brawl = gas.state(); brawl.phase === 'brawl'; brawl = gas.state()) {
    gas.show.brawlOver({ t: 'brawlOver', key: brawl.key, order: [2, 1], dunks: [] });
  }
  const end = gas.state();
  assert.ok(end.phase === 'scores' && end.final && end.solo);
  // Three rounds won, and no starting cash.
  assert.deepEqual(end.rows.map((r) => [r.id, r.cash]), [[2, 3900], [1, 0]]);

  const polite = setUp(3);
  polite.show.start('polite', 5);
  polite.show.skip();
  polite.answerAll();
  while (polite.state().phase !== 'scores') polite.show.skip();
  const votes = polite.state();
  assert.ok(votes.phase === 'scores' && votes.final);
  polite.show.skip();
  assert.equal(polite.state().phase, 'lobby');
});

test('one player cannot start', () => {
  const one = setUp(1);
  one.show.start('board', 3);
  assert.equal(one.state().phase, 'lobby');
});

test('everyone rolls at once, and only a real choice counts', () => {
  const s = setUp(3);
  s.show.start('board', 5);
  s.show.skip();
  const { key, options } = s.screen(1, 'menu');
  assert.deepEqual(options.map((o) => o.text), ['Fair block', 'Dodgy block']);
  s.show.pick(1, key, 9);
  s.show.pick(1, key + 100, 0);
  assert.equal(s.screens.get(1)!.kind, 'menu');
  for (const p of s.players) s.show.pick(p.id, s.screen(p.id, 'menu').key, 0);
  const move = s.state();
  assert.ok(move.phase === 'move');
  for (const m of move.moves) assert.equal(m.path.length, m.rolls[0]);
});

function boardWith(cash: Record<number, number>, random = () => 0) {
  const purse = new Purse();
  for (const [id, amount] of Object.entries(cash)) purse.award(Number(id), amount, 'Test');
  const board = new Board(purse, random);
  board.start(1);
  return { purse, board, kidney: board.state([]).kidneys[0] };
}

test('the first to reach a kidney buys it, and it moves on', () => {
  const { purse, board, kidney } = boardWith({ 1: 2000, 2: 5000 });
  const moves = board.move(new Map([[1, [kidney]], [2, [kidney]]]));
  // They arrive together, so the poorer one goes first.
  assert.equal(moves[0].bought.length, 1);
  assert.equal(moves[1].bought.length, 0);
  assert.equal(purse.of(1).kidneys, 1);
  assert.notEqual(board.state([]).kidneys[0], kidney);
  assert.equal(board.move(new Map([[3, [kidney]]]))[0].bought.length, 0);
});

test('a lap pays, red spaces cannot take what is not there, and standing still does nothing', () => {
  const { purse, board } = boardWith({ 1: 0, 2: 0 });
  const red = SPACES.indexOf('loss');
  assert.equal(board.move(new Map([[1, [red]]]))[0].landed, 0);
  assert.equal(purse.of(1).cash, 0);
  board.move(new Map([[1, [SPACES.length - red]]]));
  assert.equal(purse.of(1).cash, 300);
  assert.deepEqual(board.move(new Map([[2, []]]))[0], { id: 2, rolls: [], path: [], bought: [], landed: 0 });
});

test('the most slaps wins a duel, and only slaps in time count', () => {
  const s = setUp(2);
  s.show.start('board', 12);
  let state = s.state();
  // Someone lands on a slap space sooner or later.
  for (let i = 0; i < 400 && state.phase !== 'duel'; i++) {
    if (state.phase === 'lobby') s.show.start('board', 12);
    s.show.skip();
    state = s.state();
  }
  assert.ok(state.phase === 'duel');
  assert.equal(s.show.tap(1), false);
  mock.timers.tick(100);
  assert.equal(s.show.tap(1), true);
  assert.equal(s.show.tap(1), false); // Too soon after the last one.
  mock.timers.tick(500);
  const over = s.state();
  assert.ok(over.phase === 'duel' && over.over);
  assert.ok(over.duels.every((d) => d.winner === 1));
  assert.equal(s.show.tap(1), false);
});

test('gut events move people or money, but never make any', () => {
  for (const chance of [0, 0.4, 0.9]) {
    const { purse, board } = boardWith({ 1: 3000, 2: 100 }, () => chance);
    board.move(new Map([[1, [3]], [2, [6]]]));
    const total = purse.of(1).cash + purse.of(2).cash;
    board.gutEvent([1, 2], String);
    assert.equal(purse.of(1).cash + purse.of(2).cash, total);
    for (const [, space] of board.state([1, 2]).at) assert.ok(space >= 0 && space < SPACES.length);
  }
});

test('the show moves on without people who do not answer', () => {
  const s = setUp(4);
  s.toMinigame();
  const first = s.screen(1, 'write');
  s.show.answer(1, first.key, 'Only me');
  mock.timers.tick(2000);
  // The lone answer wins by default and the empty matches are skipped.
  const reveal = s.state();
  assert.ok(reveal.phase === 'reveal' && reveal.answers.length === 1);
  mock.timers.tick(100);
  assert.equal(s.state().phase, 'scores');
});

test('nobody can vote twice, for themselves, or in their own match when others can vote', () => {
  const s = setUp(8);
  s.toMinigame();
  s.answerAll();
  const vote = s.state();
  assert.ok(vote.phase === 'vote' && vote.voters === 6);
  const voter = s.players.find((p) => s.screens.get(p.id)!.kind === 'vote')!.id;
  const author = s.players.find((p) => s.screens.get(p.id)!.kind === 'wait')!.id;
  const { key } = s.screen(voter, 'vote');
  s.show.vote(author, key, 0);
  s.show.vote(voter, key, 0);
  s.show.vote(voter, key, 1);
  const after = s.state();
  assert.ok(after.phase === 'vote' && after.voted === 1);

  const three = setUp(3);
  three.toMinigame();
  three.answerAll();
  for (const p of three.players) {
    const own = `Answer from ${p.id}`;
    assert.ok(three.screen(p.id, 'vote').options.every((o) => o.text !== own));
  }
});

test('someone who disconnects does not hold up the others', () => {
  const s = setUp(3);
  s.toMinigame();
  s.players[2].connected = false;
  s.show.playersChanged();
  s.answerAll();
  assert.equal(s.state().phase, 'vote');
});

test('a phone is not sent the same screen again while its owner types', () => {
  const s = setUp(3);
  s.toMinigame();
  s.sent.length = 0;
  s.show.answer(1, s.screen(1, 'write').key, 'Done');
  assert.deepEqual(s.sent, [1]);
});

test('a result for an earlier round is ignored', () => {
  const s = setUp(2);
  s.toMinigame();
  s.show.brawlOver({ t: 'brawlOver', key: 1, order: [1, 2], dunks: [] });
  s.show.brawlOver({ t: 'brawlOver', key: 1, order: [1, 2], dunks: [] });
  const state = s.state();
  assert.ok(state.phase === 'brawl' && state.round === 2);
});
