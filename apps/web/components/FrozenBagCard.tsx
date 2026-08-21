'use client';

import {
  toBagFreezeState,
  describeBagPools,
  currentFreezeDays,
  frozenDaysOffRoast,
} from '@kissa/shared';
import { CountryFlag } from './CountryFlag';

interface FrozenBag {
  id: string;
  roastDate: string;
  status?: string;
  frozenAt?: string | null;
  totalFrozenDays?: number;
  frozenBankedDays?: number;
  frozenGrams?: number | null;
  remainingGrams?: number | null;
  bagSizeGrams?: number | null;
  hasRecipeForMethod?: boolean;
  bean: {
    id: string;
    name: string;
    originCountry?: string;
    roaster: {
      name: string;
    };
  };
}

interface FrozenBagCardProps {
  bag: FrozenBag;
  onUnfreeze: (bagId: string) => void;
  /** Brew this bag's dose straight out of the freezer. */
  onBrewFromFrozen?: (bagId: string) => void;
  isUnfreezing?: boolean;
}

export function FrozenBagCard({
  bag,
  onUnfreeze,
  onBrewFromFrozen,
  isUnfreezing,
}: FrozenBagCardProps) {
  const state = toBagFreezeState(bag);
  const pools = describeBagPools(state);
  const freezeDays = currentFreezeDays(state);
  const frozenAge = frozenDaysOffRoast(state);

  // A portion can only be brewed straight from frozen when we know how many
  // grams are in there to take the dose out of.
  const canBrewFromFrozen =
    !!onBrewFromFrozen && pools.tracksGrams && (bag.frozenGrams ?? 0) > 0;

  return (
    <div className="p-3 bg-cyan-50/50 border border-cyan-100 rounded-xl">
      <div className="flex items-center gap-3">
        {/* Frozen icon */}
        <div className="w-9 h-9 rounded-full bg-cyan-100 flex items-center justify-center flex-shrink-0">
          <span className="text-lg">❄</span>
        </div>

        {/* Info */}
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-coffee-800 truncate">{bag.bean.name}</p>
          <div className="flex items-center gap-2 text-xs text-coffee-500">
            <span>{bag.bean.roaster.name}</span>
            {bag.bean.originCountry && (
              <>
                <span>·</span>
                <CountryFlag country={bag.bean.originCountry} size="sm" showName={false} />
              </>
            )}
          </div>
          <p className="text-[11px] text-cyan-600 mt-0.5">
            {bag.frozenGrams ? `${bag.frozenGrams}g frozen · ` : ''}
            {frozenAge}d off roast, paused {freezeDays}d
          </p>
          {pools.hasFrozenPortion && (bag.remainingGrams ?? 0) > 0 && (
            <p className="text-[11px] text-coffee-400 mt-0.5">
              {bag.remainingGrams}g also in your rotation
            </p>
          )}
        </div>

        {/* Thaw */}
        <button
          onClick={() => onUnfreeze(bag.id)}
          disabled={isUnfreezing}
          className="px-3 py-1.5 text-xs font-semibold text-cyan-700 bg-cyan-100 hover:bg-cyan-200 rounded-lg transition-colors disabled:opacity-50 flex-shrink-0"
        >
          {isUnfreezing ? '...' : '🔥 Thaw'}
        </button>
      </div>

      {/* Brew without thawing */}
      {canBrewFromFrozen && (
        <button
          onClick={() => onBrewFromFrozen!(bag.id)}
          className="mt-2 w-full px-3 py-2 text-xs font-semibold text-white bg-cyan-600 hover:bg-cyan-700 rounded-lg transition-colors"
        >
          ❄ Brew from frozen
        </button>
      )}

      {!canBrewFromFrozen && pools.tracksGrams === false && (
        <p className="mt-2 text-[11px] text-coffee-400">
          Set a bag size to brew measured doses straight from frozen.
        </p>
      )}
    </div>
  );
}
