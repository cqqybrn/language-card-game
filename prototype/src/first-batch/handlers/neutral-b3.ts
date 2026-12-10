import type { Handler } from "../handler-api";

/**
 * Batch 3 Neutral card handlers (nu49–nu84, 36 cards).
 * Populated in parallel by Batch 3B Neutral worker using helpers from `../batch3-rules` & `../batch2-rules`.
 */
export const NEUTRAL_B3_HANDLERS: Readonly<Partial<Record<string, Handler>>> = {};
