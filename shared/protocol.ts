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
}

export type PhoneToServer =
  | { t: 'join'; code: string; name?: string; face?: string; token?: string }
  | { t: 'move'; x: number; y: number }
  | { t: 'press'; button: Button };

export type ServerToPhone =
  | { t: 'joined'; id: number; token: string; name: string; color: string }
  | { t: 'refused'; reason: string }
  | { t: 'fell' };

export type HostToServer =
  | { t: 'fell'; id: number }
  | { t: 'kick'; id: number };

export type ServerToHost =
  | { t: 'room'; code: string; urls: string[]; players: PlayerInfo[] }
  | { t: 'player'; player: PlayerInfo }
  | { t: 'left'; id: number }
  | { t: 'move'; id: number; x: number; y: number }
  | { t: 'press'; id: number; button: Button };
