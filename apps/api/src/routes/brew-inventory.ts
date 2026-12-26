import type { Bag, BrewLog } from '@prisma/client';
import { consumeFrozen, describeBagPools, elapsedDays, type BagFreezeState } from '@kissa/shared';
import { toFreezeState } from './bags.js';

export class InventoryConflict extends Error {}

export function deductDose(state: BagFreezeState, dose: number | undefined, fromFrozen: boolean) {
  if (state.status === 'FINISHED') throw new InventoryConflict('This bag is finished.');

  if (fromFrozen) {
    const result = consumeFrozen(state, { grams: dose ?? 0 });
    if (!result.ok) throw new InventoryConflict(result.error);
    return { state: result.state, grams: result.grams ?? 0 };
  }

  const pools = describeBagPools(state);
  if (pools.isFullyFrozen || state.status === 'FROZEN') {
    throw new InventoryConflict('This bag has no coffee in the tube. Select the freezer instead.');
  }
  if (pools.ambientGrams === null || dose === undefined) return { state, grams: 0 };
  if (dose > pools.ambientGrams) {
    throw new InventoryConflict(`Only ${pools.ambientGrams}g is available in the tube.`);
  }
  const grams = Math.round(dose);
  return { state: { ...state, remainingGrams: pools.ambientGrams - grams }, grams };
}

export function restoreDose(bag: Bag, brew: BrewLog) {
  const state = toFreezeState(bag);
  const grams = brew.inventoryGrams ?? 0;
  if (!grams) return state;

  // Restore the original pool and revive depleted stock. Reconstruct the
  // paused age when the brew emptied the freezer.
  const revived = { ...state, status: 'OPEN' as const };
  if (!brew.brewedFromFrozen) {
    return { ...revived, remainingGrams: (state.remainingGrams ?? 0) + grams };
  }

  return {
    ...revived,
    frozenGrams: (state.frozenGrams ?? 0) + grams,
    frozenAt: state.frozenAt ?? brew.brewedAt,
    frozenBankedDays: state.frozenAt
      ? state.frozenBankedDays
      : Math.max(0, elapsedDays(bag.roastDate, brew.brewedAt) - (brew.daysOffRoast ?? 0)),
  };
}
