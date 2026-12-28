// Messages between the phones, the server and the big screen. All are JSON.

export const MAX_PLAYERS = 15;
export const MAX_NAME = 12;
export const MAX_FACE_BYTES = 60_000;
export const FACE_PREFIX = 'data:image/png;base64,';

/** Socket close codes that tell a phone not to reconnect. */
export const CLOSE_REPLACED = 4001;
export const CLOSE_KICKED = 4002;

export const BUTTONS = ['fart', 'punch', 'jump'] as const;
export type Button = (typeof BUTTONS)[number];

export interface PlayerInfo {
  id: number;
  name: string;
  color: string;
  face: string;
  connected: boolean;
  bot: boolean;
}

export type Game = 'polite' | 'gas';

export interface RevealedAnswer {
  text: string;
  author: number;
  voters: number[];
  cash: number;
  winner: boolean;
}

/** Reasons say what the money gained since the last scoreboard was for. */
export interface ScoreRow { id: number; cash: number; gained: number; reasons: string[] }

/** What the big screen shows. msLeft counts from the moment of sending. */
export type ShowState =
  | { phase: 'lobby' }
  | { phase: 'intro'; game: Game; msLeft: number }
  | { phase: 'write'; waiting: number[]; msLeft: number }
  | { phase: 'vote'; prompt: string; answers: string[]; voted: number; voters: number; msLeft: number }
  | { phase: 'reveal'; prompt: string; answers: RevealedAnswer[]; knockout: boolean; msLeft: number }
  | { phase: 'brawl'; round: number; rounds: number; ids: number[] }
  | { phase: 'scores'; game: Game; rows: ScoreRow[]; final: boolean; msLeft: number };

/** What one phone shows. */
export type PhoneScreen =
  | { kind: 'pad'; dead: boolean }
  | { kind: 'wait'; text: string }
  | { kind: 'write'; key: number; prompt: string; number: number; of: number; msLeft: number }
  | { kind: 'vote'; key: number; prompt: string; options: { choice: number; text: string }[]; msLeft: number };

export type PhoneToServer =
  | { t: 'join'; code: string; name?: string; face?: string; token?: string }
  | { t: 'move'; x: number; y: number }
  /** Punch and jump act when pressed. Farts build up until let go. */
  | { t: 'button'; button: Button; down: boolean }
  | { t: 'answer'; key: number; text: string }
  | { t: 'vote'; key: number; choice: number };

export type ServerToPhone =
  | { t: 'joined'; id: number; token: string; name: string; color: string }
  | { t: 'refused'; reason: string }
  | { t: 'screen'; screen: PhoneScreen }
  | { t: 'fell' };

export type HostToServer =
  | { t: 'fell'; id: number }
  | { t: 'kick'; id: number }
  | { t: 'addBot' }
  | { t: 'start' }
  | { t: 'skip' }
  | { t: 'stop' }
  /** Best player first. Dunks are knockouts, as pairs of player and count. */
  | { t: 'brawlOver'; round: number; order: number[]; dunks: [number, number][] };

export type ServerToHost =
  | { t: 'room'; code: string; urls: string[]; players: PlayerInfo[] }
  | { t: 'player'; player: PlayerInfo }
  | { t: 'left'; id: number }
  | { t: 'move'; id: number; x: number; y: number }
  | { t: 'button'; id: number; button: Button; down: boolean }
  | { t: 'show'; show: ShowState; cash: [number, number][] };
