import type { Handler } from "../handler-api";

/**
 * Batch 3 Spanish card handlers (es01–es36, 36 cards).
 * Populated in parallel by Batch 3B Spanish worker using helpers from `../batch3-rules` & `../batch2-rules`.
 */
export const ES_HANDLERS: Readonly<Partial<Record<string, Handler>>> = {};
