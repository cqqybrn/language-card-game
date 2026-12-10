import type { Handler } from "../handler-api";

/**
 * Batch 3 Korean card handlers (ko01–ko36, 36 cards).
 * Populated in parallel by Batch 3B Korean worker using helpers from `../batch3-rules` & `../batch2-rules`.
 */
export const KO_HANDLERS: Readonly<Partial<Record<string, Handler>>> = {};
