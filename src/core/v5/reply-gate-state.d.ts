import type { evaluateStickerTurnGate } from '../sticker-lib.js';
import type { evaluateKaomojiTurnGate } from '../kaomoji-lib.js';

// Inbound wake preparation and outbound streaming consult the same per-turn counters.
export type ReplyGateState = NonNullable<Parameters<typeof evaluateStickerTurnGate>[0]> &
  NonNullable<Parameters<typeof evaluateKaomojiTurnGate>[0]>;
