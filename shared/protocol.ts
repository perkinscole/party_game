// Messages between the phones, the server and the big screen. All are JSON.
import type { Item } from './board.ts';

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

export type Game = 'board' | 'polite' | 'gas';

export interface RevealedAnswer {
  text: string;
  author: number;
  voters: number[];
  cash: number;
  winner: boolean;
}

/** Reasons say what the money gained or lost since the last scoreboard was for. */
export interface ScoreRow { id: number; cash: number; kidneys: number; gained: number; reasons: string[] }

/** What one player owns. */
export interface Standing { id: number; cash: number; kidneys: number; item: Item | null }

/** Where everyone stands, and which spaces have a Golden Kidney for sale. */
export interface BoardState { at: [id: number, space: number][]; kidneys: number[] }

export interface ItemUse { by: number; item: Item; on: number | null; worked: boolean }

export interface BoardMove {
  id: number;
  /** The numbers on the blocks this player hit. */
  rolls: number[];
  /** Every space they step on, in order. The last is where they stop. */
  path: number[];
  /** Kidneys bought on the way, and where each one went next. */
  bought: { step: number; from: number; to: number }[];
  /** What the last space did to their cash. */
  landed: number;
}

export interface Duel { by: number; on: number; taps: [number, number]; winner: number | null; cash: number }

/** What the big screen shows. msLeft counts from the moment of sending. */
export type ShowState =
  | { phase: 'lobby' }
  /** Solo is a minigame played on its own, without the board. */
  | { phase: 'intro'; game: Game; solo: boolean; msLeft: number }
  | { phase: 'roll'; board: BoardState; turn: number; turns: number; waiting: number[]; msLeft: number }
  | { phase: 'move'; board: BoardState; uses: ItemUse[]; moves: BoardMove[]; msLeft: number }
  | { phase: 'choose'; board: BoardState; waiting: number[]; msLeft: number }
  | { phase: 'duel'; board: BoardState; duels: Duel[]; startsIn: number; over: boolean; msLeft: number }
  | { phase: 'event'; board: BoardState; title: string; text: string; msLeft: number }
  | { phase: 'write'; waiting: number[]; msLeft: number }
  | { phase: 'vote'; prompt: string; answers: string[]; voted: number; voters: number; msLeft: number }
  | { phase: 'reveal'; prompt: string; answers: RevealedAnswer[]; knockout: boolean; msLeft: number }
  | { phase: 'brawl'; key: number; round: number; rounds: number; ids: number[] }
  | { phase: 'scores'; game: Game; solo: boolean; rows: ScoreRow[]; final: boolean; msLeft: number };

export interface MenuOption { choice: number; text: string; note?: string; color?: string }

/** What one phone shows. */
export type PhoneScreen =
  | { kind: 'pad'; dead: boolean }
  | { kind: 'wait'; text: string }
  | { kind: 'menu'; key: number; title: string; options: MenuOption[]; msLeft: number }
  | { kind: 'mash'; rivals: string; startsIn: number; msLeft: number }
  | { kind: 'write'; key: number; prompt: string; number: number; of: number; msLeft: number }
  | { kind: 'vote'; key: number; prompt: string; options: { choice: number; text: string }[]; msLeft: number };

export type PhoneToServer =
  | { t: 'join'; code: string; name?: string; face?: string; token?: string }
  | { t: 'move'; x: number; y: number }
  /** Punch and jump act when pressed. Farts build up until let go. */
  | { t: 'button'; button: Button; down: boolean }
  | { t: 'tap' }
  | { t: 'menu'; key: number; choice: number }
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
  | { t: 'start'; game: Game; turns: number }
  | { t: 'skip' }
  | { t: 'stop' }
  /** Best player first. Dunks are knockouts, as pairs of player and count. */
  | { t: 'brawlOver'; key: number; order: number[]; dunks: [number, number][] };

export type ServerToHost =
  | { t: 'room'; code: string; urls: string[]; players: PlayerInfo[] }
  | { t: 'player'; player: PlayerInfo }
  | { t: 'left'; id: number }
  | { t: 'move'; id: number; x: number; y: number }
  | { t: 'button'; id: number; button: Button; down: boolean }
  | { t: 'show'; show: ShowState; standings: Standing[] };
