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
  bean: {
    id: string;
    name: string;
    originCountry?: string;
    roaster: {
      name: string;
    };
    recipes?: Array<{ methodId: string }>;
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

  // Brewing from frozen needs frozen coffee and a recipe to brew it with. Gram
  // tracking is not required — without it there is simply nothing to decrement.
  const hasFrozenCoffee = (bag.frozenGrams ?? 0) > 0 || !!bag.frozenAt;
  const hasAnyRecipe = (bag.bean.recipes?.length ?? 0) > 0;
  const canBrewFromFrozen = !!onBrewFromFrozen && hasFrozenCoffee && hasAnyRecipe;

  const detail = [
    bag.frozenGrams ? `${bag.frozenGrams}g frozen` : null,
    `${frozenAge}d off roast, paused ${freezeDays}d`,
  ]
    .filter(Boolean)
    .join(' · ');

  // The whole card is the target, matching how bags in the rotation behave.
  // Previously only the inner buttons were pressable, so tapping the bag itself
  // did nothing — and on a bag without gram tracking no button was rendered at
  // all, leaving no way in.
  const Wrapper = canBrewFromFrozen ? 'button' : 'div';

  return (
    <Wrapper
      {...(canBrewFromFrozen
        ? {
            type: 'button' as const,
            onClick: () => onBrewFromFrozen!(bag.id),
            'aria-label': `Brew ${bag.bean.name} from frozen`,
          }
        : {})}
      className={`w-full text-left p-3 bg-cyan-50/50 border border-cyan-100 rounded-xl ${
        canBrewFromFrozen ? 'hover:bg-cyan-50 hover:border-cyan-200 transition-colors' : ''
      }`}
    >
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
          <p className="text-[11px] text-cyan-600 mt-0.5">{detail}</p>
          {pools.hasFrozenPortion && (bag.remainingGrams ?? 0) > 0 && (
            <p className="text-[11px] text-coffee-400 mt-0.5">
              {bag.remainingGrams}g also in your rotation
            </p>
          )}
        </div>

        {/* Thaw — nested inside a pressable card, so stop the click bubbling */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onUnfreeze(bag.id);
          }}
          disabled={isUnfreezing}
          className="px-3 py-1.5 text-xs font-semibold text-cyan-700 bg-cyan-100 hover:bg-cyan-200 rounded-lg transition-colors disabled:opacity-50 flex-shrink-0"
        >
          {isUnfreezing ? '...' : '🔥 Thaw'}
        </button>
      </div>

      {canBrewFromFrozen ? (
        <div className="mt-2 pt-2 border-t border-cyan-100 flex justify-end">
          <span className="text-xs font-semibold text-cyan-700">❄ Brew from frozen →</span>
        </div>
      ) : (
        !hasAnyRecipe && (
          <p className="mt-2 text-[11px] text-coffee-400">
            Add a brew recipe to this bean to brew it straight from frozen.
          </p>
        )
      )}
    </Wrapper>
  );
}
