// The rules of Polite Company: who faces whom, and what votes are worth.

export interface Match {
  prompt: string;
  authors: number[];
  answers: Map<number, string>;
  /** Shuffled when voting starts, so position does not give an author away. */
  options: { author: number; text: string }[];
  /** Voter to option. */
  votes: Map<number, number>;
}

export function shuffle<T>(list: readonly T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Three players all answer the same two prompts. Four to seven answer two prompts
 * each, against a different rival each time. Eight or more answer one, in pairs, with
 * a group of three if the count is odd. That keeps the voting to seven matches or fewer.
 */
export function pairUp(ids: readonly number[]): number[][] {
  const n = ids.length;
  if (n <= 3) return [[...ids], [...ids]];
  if (n <= 7) return ids.map((id, i) => [id, ids[(i + 1) % n]]);
  const groups: number[][] = [];
  for (let i = 0; i + 1 < n; i += 2) groups.push([ids[i], ids[i + 1]]);
  if (n % 2) groups.at(-1)!.push(ids[n - 1]);
  return groups;
}

export interface Tally { cash: number[]; winners: boolean[]; knockout: boolean }

/** $1,000 is split by votes. The favorite gets $300 more, or $800 for taking every vote. */
export function tally(match: Match): Tally {
  const counts = match.options.map((_, i) => [...match.votes.values()].filter((v) => v === i).length);
  const total = match.votes.size;
  // An answer with no rival wins by default.
  if (match.options.length === 1) return { cash: [800], winners: [true], knockout: false };
  const best = Math.max(...counts);
  const knockout = total >= 3 && best === total;
  const winners = counts.map((c) => c > 0 && c === best);
  return {
    cash: counts.map((c, i) => (total ? Math.round((100 * c) / total) * 10 : 0) + (winners[i] ? (knockout ? 800 : 300) : 0)),
    winners,
    knockout,
  };
}
