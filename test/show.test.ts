import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { pairUp, tally } from '../server/polite.ts';
import type { Match } from '../server/polite.ts';
import { Show } from '../server/show.ts';
import type { PhoneScreen, PlayerInfo, ShowState } from '../shared/protocol.ts';

const TIMES = { intro: 100, writeOne: 1000, writeTwo: 2000, vote: 500, reveal: 100, scores: 100 };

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
  return { show, players, screens, sent, screen, answerAll, voteAll, state: () => state };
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

for (const count of [3, 5, 15]) {
  test(`a full show runs from start to final scores with ${count} players`, () => {
    const s = setUp(count);
    s.show.start();
    mock.timers.tick(100);
    assert.equal(s.state().phase, 'write');
    s.answerAll();
    let matches = 0;
    while (s.state().phase === 'vote') {
      matches++;
      s.voteAll();
      assert.equal(s.state().phase, 'reveal');
      mock.timers.tick(100);
    }
    assert.equal(matches, pairUp(s.players.map((p) => p.id)).length);
    assert.equal(s.state().phase, 'scores');
    mock.timers.tick(100);
    mock.timers.tick(100);
    for (let brawl = s.state(); brawl.phase === 'brawl'; brawl = s.state()) {
      s.show.brawlOver({ t: 'brawlOver', round: brawl.round, order: brawl.ids, dunks: [[brawl.ids[0], 1]] });
    }
    const end = s.state();
    assert.ok(end.phase === 'scores' && end.final);
    assert.equal(end.rows.length, count);
    // Every scoreboard explains where the new money came from.
    assert.match(end.rows.flatMap((r) => r.reasons).join(), /Won round 1 \$1,300/);
    s.show.skip();
    assert.equal(s.state().phase, 'lobby');
  });
}

test('two players skip straight to Gas Attack, and one cannot start', () => {
  const two = setUp(2);
  two.show.start();
  const intro = two.state();
  assert.ok(intro.phase === 'intro' && intro.game === 'gas');
  const one = setUp(1);
  one.show.start();
  assert.equal(one.state().phase, 'lobby');
});

test('the show moves on without people who do not answer', () => {
  const s = setUp(4);
  s.show.start();
  mock.timers.tick(100);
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
  s.show.start();
  mock.timers.tick(100);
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
  three.show.start();
  mock.timers.tick(100);
  three.answerAll();
  for (const p of three.players) {
    const own = `Answer from ${p.id}`;
    assert.ok(three.screen(p.id, 'vote').options.every((o) => o.text !== own));
  }
});

test('someone who disconnects does not hold up the others', () => {
  const s = setUp(3);
  s.show.start();
  mock.timers.tick(100);
  s.players[2].connected = false;
  s.show.playersChanged();
  s.answerAll();
  assert.equal(s.state().phase, 'vote');
});

test('a phone is not sent the same screen again while its owner types', () => {
  const s = setUp(3);
  s.show.start();
  mock.timers.tick(100);
  s.sent.length = 0;
  s.show.answer(1, s.screen(1, 'write').key, 'Done');
  assert.deepEqual(s.sent, [1]);
});

test('a result for an earlier round is ignored', () => {
  const s = setUp(2);
  s.show.start();
  mock.timers.tick(100);
  s.show.brawlOver({ t: 'brawlOver', round: 1, order: [1, 2], dunks: [] });
  s.show.brawlOver({ t: 'brawlOver', round: 1, order: [1, 2], dunks: [] });
  const state = s.state();
  assert.ok(state.phase === 'brawl' && state.round === 2);
});
