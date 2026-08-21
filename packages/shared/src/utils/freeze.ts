/**
 * Freeze / thaw lifecycle for a coffee bag.
 *
 * A bag holds coffee in two pools:
 *
 *   - the **ambient** pool (`remainingGrams`) sitting in the tube, ageing normally
 *   - the **frozen** pool (`frozenGrams`) in the freezer, whose clock is paused
 *
 * Freezing moves grams from ambient to frozen, thawing moves them back, and
 * brewing takes them out of whichever pool you brewed from. A bag is never
 * duplicated: every operation returns a new state for the same bag.
 *
 * Each pool tracks its own age, because they genuinely differ — coffee that
 * spent two months in the freezer is not the same age as coffee that sat in the
 * tube for two months. Ages are stored as "frozen day credit" against the
 * original roast date:
 *
 *   ambient effective age = elapsed(roast -> now)      - totalFrozenDays
 *   frozen  effective age = elapsed(roast -> frozenAt) - frozenBankedDays
 *
 * The frozen figure uses `frozenAt` rather than `now`, which is exactly what
 * "the clock is paused" means. When grams move between pools the destination
 * pool's age becomes the gram-weighted average of what it held and what
 * arrived, so thawing 40g of two-week-old coffee into 150g of two-month-old
 * coffee reports an honest blended age instead of pretending the whole tube is
 * fresh.
 *
 * All arithmetic is at whole-day granularity, matching how the app displays age.
 */

/** Bag fields this module reads and writes. */
export interface BagFreezeState {
  roastDate: Date | string;
  /** Grams in the tube. null means this bag does not track grams. */
  remainingGrams: number | null;
  /** Grams in the freezer. null or 0 means nothing is frozen. */
  frozenGrams: number | null;
  /** When the frozen pool was last (re)frozen. */
  frozenAt: Date | string | null;
  /** Frozen-day credit carried by the ambient pool. */
  totalFrozenDays: number;
  /** Frozen-day credit carried by the frozen pool from earlier cycles. */
  frozenBankedDays: number;
  bagSizeGrams: number | null;
  status: BagLifecycleStatus;
}

export type BagLifecycleStatus = 'OPEN' | 'FROZEN' | 'FINISHED';

export interface FreezeResult {
  ok: true;
  state: BagFreezeState;
  /** Grams actually moved. */
  grams: number | null;
}

export interface FreezeError {
  ok: false;
  error: string;
}

export type FreezeOutcome = FreezeResult | FreezeError;

const MS_PER_DAY = 1000 * 60 * 60 * 24;

function startOfDay(d: Date | string): Date {
  const date = new Date(d);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/** Whole days between two instants, counting calendar days. Never negative. */
export function elapsedDays(from: Date | string, to: Date | string): number {
  const diff = startOfDay(to).getTime() - startOfDay(from).getTime();
  return Math.max(0, Math.round(diff / MS_PER_DAY));
}

/** True when this bag tracks grams at all. */
export function tracksGrams(state: Pick<BagFreezeState, 'remainingGrams' | 'frozenGrams'>): boolean {
  return (
    (state.remainingGrams !== null && state.remainingGrams !== undefined) ||
    (state.frozenGrams !== null && state.frozenGrams !== undefined)
  );
}

export function ambientGrams(state: Pick<BagFreezeState, 'remainingGrams'>): number {
  return state.remainingGrams ?? 0;
}

export function frozenGrams(state: Pick<BagFreezeState, 'frozenGrams'>): number {
  return state.frozenGrams ?? 0;
}

/** Effective days off roast for the coffee in the tube. */
export function ambientDaysOffRoast(
  state: Pick<BagFreezeState, 'roastDate' | 'totalFrozenDays'>,
  now: Date = new Date()
): number {
  return Math.round(Math.max(0, elapsedDays(state.roastDate, now) - state.totalFrozenDays));
}

/**
 * Effective days off roast for the coffee in the freezer.
 *
 * Frozen since `frozenAt`, so this stops advancing the moment it was frozen.
 * Falls back to the ambient figure when nothing is frozen.
 */
export function frozenDaysOffRoast(
  state: Pick<BagFreezeState, 'roastDate' | 'frozenAt' | 'frozenBankedDays' | 'totalFrozenDays'>,
  now: Date = new Date()
): number {
  if (!state.frozenAt) return ambientDaysOffRoast(state, now);
  return Math.round(
    Math.max(0, elapsedDays(state.roastDate, state.frozenAt) - state.frozenBankedDays)
  );
}

/** Days the current freeze has been running. 0 when nothing is frozen. */
export function currentFreezeDays(
  state: Pick<BagFreezeState, 'frozenAt'>,
  now: Date = new Date()
): number {
  if (!state.frozenAt) return 0;
  return elapsedDays(state.frozenAt, now);
}

/**
 * Status implied by the two pools.
 *
 * FINISHED is sticky — it is a decision the user made, not something the gram
 * counts should undo — except that consuming the last gram also finishes a bag.
 */
export function deriveStatus(state: BagFreezeState): BagLifecycleStatus {
  const ambient = ambientGrams(state);
  const frozen = frozenGrams(state);

  // Finishing a bag is a decision the user made. Nothing derived from the gram
  // counts may undo it — otherwise a legacy row that still carries a stale
  // frozenGrams would come back to life as a frozen bag.
  if (state.status === 'FINISHED') return 'FINISHED';

  if (!tracksGrams(state)) {
    // No gram tracking: the freezer flag alone decides.
    return frozen > 0 || state.frozenAt ? 'FROZEN' : 'OPEN';
  }

  if (ambient <= 0 && frozen <= 0) return 'FINISHED';
  if (ambient <= 0 && frozen > 0) return 'FROZEN';
  return 'OPEN';
}

/**
 * Gram-weighted blend of two pool ages, expressed back as a frozen-day credit
 * against the roast date.
 *
 * Rounded to whole days: both credits are stored and displayed as whole days,
 * and mixing an exact credit for one pool with a rounded one for the other lets
 * sub-day error show up as a frozen pool that looks marginally older than the
 * tube it came from.
 */
function blendCredit(
  elapsedToNow: number,
  keptGrams: number,
  keptAge: number,
  addedGrams: number,
  addedAge: number
): number {
  const total = keptGrams + addedGrams;
  const blendedAge = total > 0 ? (keptGrams * keptAge + addedGrams * addedAge) / total : addedAge;
  // Credit can't be negative, and can't imply an age older than the bag is.
  return Math.round(Math.min(elapsedToNow, Math.max(0, elapsedToNow - blendedAge)));
}

/**
 * Move grams from the tube into the freezer.
 *
 * `grams` omitted (or null) freezes everything currently in the tube. For bags
 * that don't track grams this is the only supported form.
 */
export function freezeBag(
  state: BagFreezeState,
  opts: { grams?: number | null; now?: Date } = {}
): FreezeOutcome {
  const now = opts.now ?? new Date();
  const requested = opts.grams ?? null;

  if (state.status === 'FINISHED') {
    return { ok: false, error: 'This bag is finished — there is nothing left to freeze.' };
  }

  const elapsed = elapsedDays(state.roastDate, now);

  // --- bags without gram tracking: whole-bag freeze only ---
  if (!tracksGrams(state)) {
    if (requested !== null) {
      return {
        ok: false,
        error:
          'This bag does not track grams, so a portion cannot be frozen. Set a bag size first, or freeze the whole bag.',
      };
    }
    if (state.frozenAt) {
      return { ok: false, error: 'This bag is already frozen.' };
    }
    return {
      ok: true,
      grams: null,
      state: {
        ...state,
        frozenAt: now,
        // The whole bag goes in, so it carries the ambient pool's credit.
        frozenBankedDays: state.totalFrozenDays,
        status: 'FROZEN',
      },
    };
  }

  const ambient = ambientGrams(state);
  const alreadyFrozen = frozenGrams(state);

  if (ambient <= 0) {
    return { ok: false, error: 'There is nothing in the tube to freeze.' };
  }

  const moving = requested === null ? ambient : Math.floor(requested);

  if (moving <= 0) {
    return { ok: false, error: 'Amount to freeze must be greater than zero.' };
  }
  if (moving > ambient) {
    return {
      ok: false,
      error: `Only ${ambient}g is in the tube, so ${moving}g cannot be frozen.`,
    };
  }

  const ambientAge = ambientDaysOffRoast(state, now);
  const existingFrozenAge = alreadyFrozen > 0 ? frozenDaysOffRoast(state, now) : 0;

  const nextState: BagFreezeState = {
    ...state,
    remainingGrams: ambient - moving,
    frozenGrams: alreadyFrozen + moving,
    frozenAt: now,
    // Refreezing merges the arriving coffee with whatever is already in the
    // freezer, so prior freeze time is preserved rather than restarted.
    //
    // Floored at the ambient pool's own credit: coffee moving into the freezer
    // already carries that credit, so the frozen pool can never come out older
    // than the tube it was taken from.
    frozenBankedDays: Math.max(
      state.totalFrozenDays,
      blendCredit(elapsed, alreadyFrozen, existingFrozenAge, moving, ambientAge)
    ),
    // The ambient pool's remaining coffee keeps its own age.
    totalFrozenDays: state.totalFrozenDays,
  };

  return { ok: true, grams: moving, state: { ...nextState, status: deriveStatus(nextState) } };
}

/**
 * Move grams from the freezer back into the tube.
 *
 * `grams` omitted (or null) thaws everything.
 */
export function thawBag(
  state: BagFreezeState,
  opts: { grams?: number | null; now?: Date } = {}
): FreezeOutcome {
  const now = opts.now ?? new Date();
  const requested = opts.grams ?? null;
  const elapsed = elapsedDays(state.roastDate, now);

  if (state.status === 'FINISHED') {
    return { ok: false, error: 'This bag is finished — reopen it before thawing.' };
  }

  if (!state.frozenAt && frozenGrams(state) <= 0) {
    return { ok: false, error: 'This bag has nothing frozen to thaw.' };
  }

  // --- bags without gram tracking: whole-bag thaw only ---
  if (!tracksGrams(state)) {
    if (requested !== null) {
      return {
        ok: false,
        error:
          'This bag does not track grams, so a portion cannot be thawed. Set a bag size first, or thaw the whole bag.',
      };
    }
    const frozenAge = frozenDaysOffRoast(state, now);
    return {
      ok: true,
      grams: null,
      state: {
        ...state,
        frozenAt: null,
        frozenBankedDays: 0,
        // The whole bag comes back out, so the ambient pool takes on the age
        // the coffee had when it went in.
        totalFrozenDays: Math.max(0, elapsed - frozenAge),
        status: 'OPEN',
      },
    };
  }

  const frozen = frozenGrams(state);
  if (frozen <= 0) {
    return { ok: false, error: 'This bag has nothing frozen to thaw.' };
  }

  const moving = requested === null ? frozen : Math.floor(requested);

  if (moving <= 0) {
    return { ok: false, error: 'Amount to thaw must be greater than zero.' };
  }
  if (moving > frozen) {
    return {
      ok: false,
      error: `Only ${frozen}g is frozen, so ${moving}g cannot be thawed.`,
    };
  }

  const ambient = ambientGrams(state);
  const frozenAge = frozenDaysOffRoast(state, now);
  const ambientAge = ambientDaysOffRoast(state, now);

  const stillFrozen = frozen - moving;

  const nextState: BagFreezeState = {
    ...state,
    remainingGrams: ambient + moving,
    frozenGrams: stillFrozen,
    // Emptying the freezer clears the pool; a partial thaw leaves the rest
    // frozen with its clock still paused at the same instant.
    frozenAt: stillFrozen > 0 ? state.frozenAt : null,
    frozenBankedDays: stillFrozen > 0 ? state.frozenBankedDays : 0,
    // Capped so the tube never reports as fresher than the frozen coffee that
    // was just added to it.
    totalFrozenDays: Math.min(
      Math.max(0, elapsed - frozenAge),
      blendCredit(elapsed, ambient, ambientAge, moving, frozenAge)
    ),
  };

  return { ok: true, grams: moving, state: { ...nextState, status: deriveStatus(nextState) } };
}

/**
 * Take grams straight out of the freezer to brew, without thawing the rest.
 *
 * The coffee left in the freezer keeps its paused clock, so brewing from frozen
 * does not age the remainder.
 */
export function consumeFrozen(
  state: BagFreezeState,
  opts: { grams: number; now?: Date }
): FreezeOutcome {
  const now = opts.now ?? new Date();
  const frozen = frozenGrams(state);

  if (state.status === 'FINISHED') {
    return { ok: false, error: 'This bag is finished — there is nothing left to brew.' };
  }

  // A bag with no gram tracking can still be brewed straight from frozen —
  // there is simply nothing to decrement. Refusing outright forced the user to
  // thaw the whole bag, restarting the clock on coffee they were not drinking,
  // which is the exact thing brewing from frozen exists to avoid.
  if (!tracksGrams(state)) {
    if (!state.frozenAt) {
      return { ok: false, error: 'This bag has nothing frozen to brew.' };
    }
    return { ok: true, grams: null, state: { ...state } };
  }

  if (frozen <= 0) {
    return { ok: false, error: 'This bag has nothing frozen to brew.' };
  }

  const dose = Math.ceil(opts.grams);
  if (dose <= 0) {
    return { ok: false, error: 'Dose must be greater than zero.' };
  }
  if (dose > frozen) {
    return {
      ok: false,
      error: `Only ${frozen}g is frozen, which is less than the ${dose}g this brew needs.`,
    };
  }

  const stillFrozen = frozen - dose;

  const nextState: BagFreezeState = {
    ...state,
    frozenGrams: stillFrozen,
    frozenAt: stillFrozen > 0 ? state.frozenAt : null,
    frozenBankedDays: stillFrozen > 0 ? state.frozenBankedDays : 0,
  };

  return {
    ok: true,
    grams: dose,
    state: { ...nextState, status: deriveStatus(nextState) },
  };
}

/** Convenience view of a bag for the UI and API responses. */
export interface BagPools {
  ambientGrams: number | null;
  frozenGrams: number | null;
  ambientDaysOffRoast: number;
  frozenDaysOffRoast: number | null;
  currentFreezeDays: number;
  hasFrozenPortion: boolean;
  isFullyFrozen: boolean;
  tracksGrams: boolean;
}

export function describeBagPools(state: BagFreezeState, now: Date = new Date()): BagPools {
  const tracked = tracksGrams(state);
  const frozen = frozenGrams(state);
  const isFrozenAtAll = frozen > 0 || (!tracked && !!state.frozenAt);

  return {
    ambientGrams: tracked ? ambientGrams(state) : null,
    frozenGrams: tracked ? frozen : null,
    ambientDaysOffRoast: ambientDaysOffRoast(state, now),
    frozenDaysOffRoast: isFrozenAtAll ? frozenDaysOffRoast(state, now) : null,
    currentFreezeDays: currentFreezeDays(state, now),
    // "A portion is frozen" means some frozen *and* some still in the tube,
    // which is only expressible when the bag tracks grams. An untracked bag is
    // all-or-nothing, so it is fully frozen, never partially.
    hasFrozenPortion: isFrozenAtAll && tracked && ambientGrams(state) > 0,
    isFullyFrozen: isFrozenAtAll && (!tracked || ambientGrams(state) <= 0),
    tracksGrams: tracked,
  };
}

/**
 * Human age label for a bag, choosing the pool the reader is actually looking
 * at: the freezer's paused age for a fully frozen bag, the tube's age
 * otherwise.
 *
 * Prefer this over calling formatRoastDate with a hand-computed offset. Two
 * pages (the bean list and roaster detail) called formatRoastDate with no
 * offset at all, so a bag frozen for two months read as "65 days off roast"
 * there while the same bag read "5 days off roast" on the home page.
 */
export function formatBagAge(state: BagFreezeState, now: Date = new Date()): string {
  const pools = describeBagPools(state, now);
  const days = pools.isFullyFrozen
    ? frozenDaysOffRoast(state, now)
    : ambientDaysOffRoast(state, now);

  if (days === 0) return 'Roasted today';
  if (days === 1) return '1 day off roast';
  return `${days} days off roast`;
}

/**
 * Loose bag shape as it arrives from the API or sits in page state, where the
 * freeze columns may not all be declared on a local interface.
 */
export interface BagLike {
  roastDate: Date | string;
  status?: string | null;
  remainingGrams?: number | null;
  frozenGrams?: number | null;
  frozenAt?: Date | string | null;
  totalFrozenDays?: number | null;
  frozenBankedDays?: number | null;
  bagSizeGrams?: number | null;
}

/** Normalise a loose bag into the state the lifecycle rules expect. */
export function toBagFreezeState(bag: BagLike): BagFreezeState {
  return {
    roastDate: bag.roastDate,
    remainingGrams: bag.remainingGrams ?? null,
    frozenGrams: bag.frozenGrams ?? null,
    frozenAt: bag.frozenAt ?? null,
    totalFrozenDays: bag.totalFrozenDays ?? 0,
    frozenBankedDays: bag.frozenBankedDays ?? 0,
    bagSizeGrams: bag.bagSizeGrams ?? null,
    status: (bag.status as BagLifecycleStatus) ?? 'OPEN',
  };
}

/** formatBagAge for a loose bag object. */
export function formatBagAgeOf(bag: BagLike, now: Date = new Date()): string {
  return formatBagAge(toBagFreezeState(bag), now);
}
