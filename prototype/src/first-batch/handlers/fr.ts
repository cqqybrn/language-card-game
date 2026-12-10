import type { Handler } from "../handler-api";

/**
 * Batch 3 French card handlers (fr01–fr36, 36 cards).
 * Populated in parallel by Batch 3B French worker using helpers from `../batch3-rules` & `../batch2-rules`.
 */
export const FR_HANDLERS: Readonly<Partial<Record<string, Handler>>> = {};
