import { grant, keyword, log, other, ownKeyword, playIdentity, type Side, type State, type Unit } from "../../state";
import type { Context } from "../../handler-api";
import { applyFirstAttackModifier, effectiveFirstAttack } from "../../batch2-rules";

export const SLOTS = [1, 2, 3, 4, 5, 6] as const;

export function oppositeSlot(i: number): number | undefined {
  return i >= 1 && i <= 5 && i !== 3 ? 6 - i : undefined;
}

export function lineAndAdjacent(lane: number): number[] {
  return [lane - 1, lane, lane + 1].filter(i => i >= 1 && i <= 6);
}

export function canAttack(g: State, u: Unit | null): boolean {
  return !!u && !u.frozen && effectiveFirstAttack(g, u) > 0;
}

export function canBenefitFirstStrike(g: State, u: Unit | null): boolean {
  if (!canAttack(g, u) || !u) return false;
  if (keyword(g, u, "firstStrike")) return false;
  const mod = g.attackModifiers?.[u.uid];
  if (mod && !mod.used && mod.firstStrike) return false;
  return true;
}

export function grantTempShield(g: State, u: Unit | null): boolean {
  if (!u || ownKeyword(g.round, u, "shield")) return false;
  grant(u, "shield", g.round);
  return true;
}

export function buffFirstAttack(
  c: Context,
  target: Unit | null,
  bonus: number,
  extra?: { pierce?: boolean; pierceCap?: number; firstStrike?: boolean; targetSide?: Side },
): { appliedBonus: number; capped: boolean } {
  return applyFirstAttackModifier(c.g, {
    execSide: c.side,
    originCardUid: playIdentity(c.play),
    target,
    targetSide: extra?.targetSide ?? c.side,
    bonus,
    pierce: extra?.pierce,
    pierceCap: extra?.pierceCap,
    firstStrike: extra?.firstStrike,
  });
}

export function debuffFirstAttack(c: Context, target: Unit | null, amount: number): void {
  if (!target || amount <= 0) return;
  applyFirstAttackModifier(c.g, {
    execSide: c.side,
    originCardUid: playIdentity(c.play),
    target,
    targetSide: other(c.side),
    bonus: -Math.abs(amount),
  });
}

export function noTarget(c: Context, reason?: string): void {
  log(c.g, "no-target", {
    s: c.side,
    id: c.play.card.id,
    uid: c.play.card.uid,
    ...(reason ? { reason } : {}),
  });
}
