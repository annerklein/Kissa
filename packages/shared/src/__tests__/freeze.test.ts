import { describe, it, expect } from 'vitest';
import {
  freezeBag,
  thawBag,
  consumeFrozen,
  ambientDaysOffRoast,
  frozenDaysOffRoast,
  currentFreezeDays,
  deriveStatus,
  describeBagPools,
  elapsedDays,
  type BagFreezeState,
  type FreezeOutcome,
  type FreezeResult,
  formatBagAge,
} from '../utils/freeze.js';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const DAY = 1000 * 60 * 60 * 24;

/** A fixed origin so tests never depend on the wall clock. */
const ROAST = new Date(2026, 0, 1, 9, 0, 0);

function day(n: number): Date {
  return new Date(ROAST.getTime() + n * DAY);
}

function bag(overrides: Partial<BagFreezeState> = {}): BagFreezeState {
  return {
    roastDate: ROAST,
    remainingGrams: 250,
    frozenGrams: null,
    frozenAt: null,
    totalFrozenDays: 0,
    frozenBankedDays: 0,
    bagSizeGrams: 250,
    status: 'OPEN',
    ...overrides,
  };
}

/** Untracked bag: no gram bookkeeping at all. */
function untrackedBag(overrides: Partial<BagFreezeState> = {}): BagFreezeState {
  return bag({ remainingGrams: null, frozenGrams: null, bagSizeGrams: null, ...overrides });
}

function ok(outcome: FreezeOutcome): FreezeResult {
  if (!outcome.ok) throw new Error(`expected success, got error: ${outcome.error}`);
  return outcome;
}

function err(outcome: FreezeOutcome): string {
  if (outcome.ok) throw new Error('expected an error, got success');
  return outcome.error;
}

// ---------------------------------------------------------------------------
// elapsedDays
// ---------------------------------------------------------------------------
describe('elapsedDays', () => {
  it('counts whole calendar days', () => {
    expect(elapsedDays(day(0), day(0))).toBe(0);
    expect(elapsedDays(day(0), day(1))).toBe(1);
    expect(elapsedDays(day(0), day(30))).toBe(30);
  });

  it('never goes negative', () => {
    expect(elapsedDays(day(10), day(0))).toBe(0);
  });

  it('is unaffected by time of day', () => {
    const morning = new Date(2026, 0, 1, 7, 0, 0);
    const lateNight = new Date(2026, 0, 2, 23, 30, 0);
    expect(elapsedDays(morning, lateNight)).toBe(1);
  });

  it('handles a DST boundary without drifting a day', () => {
    // Northern-hemisphere spring forward; a naive ms/86400000 would give 29.96.
    const before = new Date(2026, 2, 1, 12, 0, 0);
    const after = new Date(2026, 2, 31, 12, 0, 0);
    expect(elapsedDays(before, after)).toBe(30);
  });
});

// ---------------------------------------------------------------------------
// Whole-bag freeze and thaw
// ---------------------------------------------------------------------------
describe('freezing a whole bag', () => {
  it('pauses the clock for the time it spends frozen', () => {
    const fresh = bag();
    expect(ambientDaysOffRoast(fresh, day(10))).toBe(10);

    const frozen = ok(freezeBag(fresh, { now: day(10) })).state;
    expect(frozen.status).toBe('FROZEN');
    expect(frozen.remainingGrams).toBe(0);
    expect(frozen.frozenGrams).toBe(250);

    // 60 days later the frozen coffee is still 10 days off roast.
    expect(frozenDaysOffRoast(frozen, day(70))).toBe(10);
    expect(currentFreezeDays(frozen, day(70))).toBe(60);

    const thawed = ok(thawBag(frozen, { now: day(70) })).state;
    expect(thawed.status).toBe('OPEN');
    expect(thawed.remainingGrams).toBe(250);
    expect(thawed.frozenGrams).toBe(0);
    expect(thawed.frozenAt).toBeNull();

    // Still 10 days off roast the moment it comes out.
    expect(ambientDaysOffRoast(thawed, day(70))).toBe(10);
    // And it ages normally again from there.
    expect(ambientDaysOffRoast(thawed, day(75))).toBe(15);
  });

  it('preserves how much coffee was actually left — the reset-to-full bug', () => {
    // 250g bag with 100g drunk down to 100g, frozen, then thawed.
    const partlyDrunk = bag({ remainingGrams: 100 });
    const frozen = ok(freezeBag(partlyDrunk, { now: day(10) })).state;
    const thawed = ok(thawBag(frozen, { now: day(40) })).state;

    // Must come back as 100g, not the 250g bag size.
    expect(thawed.remainingGrams).toBe(100);
    expect(thawed.frozenGrams).toBe(0);
  });

  it('refuses to freeze a finished bag', () => {
    expect(err(freezeBag(bag({ status: 'FINISHED', remainingGrams: 0 }), { now: day(5) }))).toMatch(
      /finished/i
    );
  });

  it('refuses to freeze an empty tube', () => {
    expect(err(freezeBag(bag({ remainingGrams: 0 }), { now: day(5) }))).toMatch(/nothing in the tube/i);
  });

  it('refuses to thaw a bag with nothing frozen', () => {
    expect(err(thawBag(bag(), { now: day(5) }))).toMatch(/nothing frozen/i);
  });
});

// ---------------------------------------------------------------------------
// Partial freeze and partial thaw, in grams
// ---------------------------------------------------------------------------
describe('freezing and thawing portions', () => {
  it('splits a bag between tube and freezer', () => {
    const split = ok(freezeBag(bag(), { grams: 150, now: day(5) })).state;

    expect(split.status).toBe('OPEN'); // still brewable from the tube
    expect(split.remainingGrams).toBe(100);
    expect(split.frozenGrams).toBe(150);

    const pools = describeBagPools(split, day(5));
    expect(pools.hasFrozenPortion).toBe(true);
    expect(pools.isFullyFrozen).toBe(false);
  });

  it('ages the two pools independently', () => {
    const split = ok(freezeBag(bag(), { grams: 150, now: day(5) })).state;

    // 45 days later: the tube has aged, the freezer has not.
    expect(ambientDaysOffRoast(split, day(50))).toBe(50);
    expect(frozenDaysOffRoast(split, day(50))).toBe(5);
  });

  it('thaws a measured portion back into the tube', () => {
    const split = ok(freezeBag(bag(), { grams: 200, now: day(5) })).state;
    expect(split.remainingGrams).toBe(50);

    const partial = ok(thawBag(split, { grams: 60, now: day(50) })).state;
    expect(partial.remainingGrams).toBe(110); // 50 + 60
    expect(partial.frozenGrams).toBe(140); // 200 - 60
    expect(partial.status).toBe('OPEN');
    // The rest stays frozen with its clock still paused at day 5.
    expect(partial.frozenAt).toEqual(split.frozenAt);
    expect(frozenDaysOffRoast(partial, day(90))).toBe(5);
  });

  it('derives a blended age when fresher frozen coffee joins older tube coffee', () => {
    // 150g in the tube at 50 days, 40g thawed in at 5 days.
    const split = ok(freezeBag(bag({ remainingGrams: 250 }), { grams: 100, now: day(5) })).state;
    expect(split.remainingGrams).toBe(150);

    const blended = ok(thawBag(split, { grams: 40, now: day(50) })).state;
    expect(blended.remainingGrams).toBe(190);

    // (150 * 50 + 40 * 5) / 190 = 40.5 -> reported as 40 or 41
    const age = ambientDaysOffRoast(blended, day(50));
    expect(age).toBeGreaterThanOrEqual(40);
    expect(age).toBeLessThanOrEqual(41);
    // Crucially it is neither "all fresh" (5) nor "all old" (50).
    expect(age).toBeGreaterThan(5);
    expect(age).toBeLessThan(50);
  });

  it('emptying the freezer by portions clears the frozen pool', () => {
    let s = ok(freezeBag(bag(), { grams: 100, now: day(5) })).state;
    s = ok(thawBag(s, { grams: 40, now: day(10) })).state;
    expect(s.frozenGrams).toBe(60);
    expect(s.frozenAt).not.toBeNull();

    s = ok(thawBag(s, { grams: 60, now: day(20) })).state;
    expect(s.frozenGrams).toBe(0);
    expect(s.frozenAt).toBeNull();
    expect(s.frozenBankedDays).toBe(0);
    expect(s.status).toBe('OPEN');
  });

  it('rejects portions larger than the pool holds', () => {
    expect(err(freezeBag(bag({ remainingGrams: 100 }), { grams: 150, now: day(1) }))).toMatch(
      /only 100g is in the tube/i
    );

    const split = ok(freezeBag(bag(), { grams: 100, now: day(1) })).state;
    expect(err(thawBag(split, { grams: 150, now: day(2) }))).toMatch(/only 100g is frozen/i);
  });

  it('rejects zero and negative portions', () => {
    expect(err(freezeBag(bag(), { grams: 0, now: day(1) }))).toMatch(/greater than zero/i);
    expect(err(freezeBag(bag(), { grams: -20, now: day(1) }))).toMatch(/greater than zero/i);
  });

  it('freezing the whole tube marks the bag frozen', () => {
    const all = ok(freezeBag(bag({ remainingGrams: 250 }), { grams: 250, now: day(3) })).state;
    expect(all.remainingGrams).toBe(0);
    expect(all.status).toBe('FROZEN');
    expect(describeBagPools(all, day(3)).isFullyFrozen).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Refreezing across multiple cycles
// ---------------------------------------------------------------------------
describe('refreezing', () => {
  it('accumulates frozen time across freeze/thaw cycles', () => {
    // Frozen day 0-30, out day 30-40, frozen day 40-60, out at day 60.
    let s = bag();
    s = ok(freezeBag(s, { now: day(0) })).state;
    s = ok(thawBag(s, { now: day(30) })).state;
    expect(ambientDaysOffRoast(s, day(30))).toBe(0); // frozen the whole time

    expect(ambientDaysOffRoast(s, day(40))).toBe(10); // 10 real days in the tube

    s = ok(freezeBag(s, { now: day(40) })).state;
    // Paused at 10 days no matter how long it stays in.
    expect(frozenDaysOffRoast(s, day(60))).toBe(10);
    expect(frozenDaysOffRoast(s, day(200))).toBe(10);

    s = ok(thawBag(s, { now: day(60) })).state;
    // 60 calendar days, 50 of them frozen -> 10 effective days.
    expect(ambientDaysOffRoast(s, day(60))).toBe(10);
    expect(s.totalFrozenDays).toBe(50);
  });

  it('survives many cycles without losing or inventing days', () => {
    let s = bag();
    let cursor = 0;
    let ambientDaysLived = 0;

    // 8 cycles of: 3 days in the tube, 12 days frozen.
    for (let i = 0; i < 8; i++) {
      cursor += 3;
      ambientDaysLived += 3;
      s = ok(freezeBag(s, { now: day(cursor) })).state;
      cursor += 12;
      s = ok(thawBag(s, { now: day(cursor) })).state;
    }

    expect(ambientDaysOffRoast(s, day(cursor))).toBe(ambientDaysLived);
    expect(s.totalFrozenDays).toBe(cursor - ambientDaysLived);
  });

  it('refreezing a portion merges with coffee already in the freezer', () => {
    // 100g frozen at day 5 (age 5). 100g more frozen at day 45 (age 45).
    let s = ok(freezeBag(bag(), { grams: 100, now: day(5) })).state;
    expect(frozenDaysOffRoast(s, day(45))).toBe(5);

    s = ok(freezeBag(s, { grams: 100, now: day(45) })).state;
    expect(s.frozenGrams).toBe(200);
    expect(s.remainingGrams).toBe(50);

    // Blended: (100*5 + 100*45)/200 = 25
    expect(frozenDaysOffRoast(s, day(45))).toBe(25);
    // And it stays paused there.
    expect(frozenDaysOffRoast(s, day(300))).toBe(25);
  });

  it('does not restart prior freeze time when topping up the freezer', () => {
    // The old code cleared frozenGrams/frozenAt on each freeze, which threw
    // away the earlier freeze entirely.
    let s = ok(freezeBag(bag(), { grams: 50, now: day(2) })).state;
    s = ok(freezeBag(s, { grams: 50, now: day(4) })).state;
    // Both portions are young; the blend must stay young, not jump to day 4's
    // ambient age for the whole pool.
    expect(frozenDaysOffRoast(s, day(100))).toBe(3);
    expect(s.frozenGrams).toBe(100);
  });
});

// ---------------------------------------------------------------------------
// Brewing straight from frozen
// ---------------------------------------------------------------------------
describe('brewing from frozen', () => {
  it('takes the dose out of the freezer and leaves the rest paused', () => {
    const s = ok(freezeBag(bag(), { grams: 200, now: day(5) })).state;

    const brewed = ok(consumeFrozen(s, { grams: 18, now: day(60) })).state;
    expect(brewed.frozenGrams).toBe(182);
    expect(brewed.remainingGrams).toBe(50); // tube untouched
    expect(brewed.frozenAt).toEqual(s.frozenAt);

    // The remaining frozen coffee is still 5 days off roast.
    expect(frozenDaysOffRoast(brewed, day(60))).toBe(5);
  });

  it('reports the frozen age as the age of that brew', () => {
    const s = ok(freezeBag(bag(), { now: day(7) })).state;
    // Brewed at day 200 but the coffee is 7 days off roast.
    expect(frozenDaysOffRoast(s, day(200))).toBe(7);
  });

  it('finishes the bag when the last frozen gram is brewed', () => {
    const s = ok(freezeBag(bag({ remainingGrams: 20 }), { now: day(5) })).state;
    expect(s.frozenGrams).toBe(20);

    const brewed = ok(consumeFrozen(s, { grams: 20, now: day(30) })).state;
    expect(brewed.frozenGrams).toBe(0);
    expect(brewed.frozenAt).toBeNull();
    expect(brewed.status).toBe('FINISHED');
  });

  it('leaves the bag frozen while frozen coffee remains', () => {
    const s = ok(freezeBag(bag(), { now: day(5) })).state;
    const brewed = ok(consumeFrozen(s, { grams: 18, now: day(30) })).state;
    expect(brewed.status).toBe('FROZEN');
  });

  it('refuses a dose larger than the frozen pool', () => {
    const s = ok(freezeBag(bag({ remainingGrams: 10 }), { now: day(5) })).state;
    expect(err(consumeFrozen(s, { grams: 18, now: day(6) }))).toMatch(/only 10g is frozen/i);
  });

  it('refuses when nothing is frozen', () => {
    expect(err(consumeFrozen(bag(), { grams: 18, now: day(1) }))).toMatch(/nothing frozen/i);
  });

  it('rounds a fractional dose up so the freezer is never overdrawn', () => {
    const s = ok(freezeBag(bag(), { grams: 100, now: day(1) })).state;
    const brewed = ok(consumeFrozen(s, { grams: 17.2, now: day(2) }));
    expect(brewed.grams).toBe(18);
    expect(brewed.state.frozenGrams).toBe(82);
  });
});

// ---------------------------------------------------------------------------
// Bags that do not track grams
// ---------------------------------------------------------------------------
describe('bags without gram tracking', () => {
  it('supports whole-bag freeze and thaw', () => {
    let s = untrackedBag();
    s = ok(freezeBag(s, { now: day(10) })).state;
    expect(s.status).toBe('FROZEN');
    expect(frozenDaysOffRoast(s, day(100))).toBe(10);

    s = ok(thawBag(s, { now: day(100) })).state;
    expect(s.status).toBe('OPEN');
    expect(ambientDaysOffRoast(s, day(100))).toBe(10);
  });

  it('accumulates frozen time across cycles', () => {
    let s = untrackedBag();
    s = ok(freezeBag(s, { now: day(5) })).state;
    s = ok(thawBag(s, { now: day(25) })).state; // 20 frozen days
    s = ok(freezeBag(s, { now: day(30) })).state;
    s = ok(thawBag(s, { now: day(40) })).state; // 10 more frozen days
    // 40 calendar days, 30 frozen -> 10 effective
    expect(ambientDaysOffRoast(s, day(40))).toBe(10);
  });

  it('explains why a portion cannot be frozen', () => {
    expect(err(freezeBag(untrackedBag(), { grams: 50, now: day(1) }))).toMatch(/does not track grams/i);
  });

  it('explains why a portion cannot be thawed', () => {
    const s = ok(freezeBag(untrackedBag(), { now: day(1) })).state;
    expect(err(thawBag(s, { grams: 50, now: day(2) }))).toMatch(/does not track grams/i);
  });

  it('can still be brewed straight from frozen, with nothing to deduct', () => {
    // Without gram tracking there is no amount to decrement, but the brew is
    // still legitimate: the alternative is thawing the whole bag and
    // restarting its clock, which is what brewing from frozen avoids.
    const s = ok(freezeBag(untrackedBag(), { now: day(1) })).state;
    const outcome = ok(consumeFrozen(s, { grams: 18, now: day(2) }));

    expect(outcome.grams).toBeNull();
    expect(outcome.state.frozenAt).toEqual(s.frozenAt);
    expect(outcome.state.status).toBe('FROZEN');
    // And the coffee's age stays paused where it was.
    expect(frozenDaysOffRoast(outcome.state, day(200))).toBe(1);
  });

  it('refuses a frozen brew when the bag is not frozen at all', () => {
    expect(err(consumeFrozen(untrackedBag(), { grams: 18, now: day(2) }))).toMatch(
      /nothing frozen/i
    );
  });

  it('refuses to double-freeze', () => {
    const s = ok(freezeBag(untrackedBag(), { now: day(1) })).state;
    expect(err(freezeBag(s, { now: day(2) }))).toMatch(/already frozen/i);
  });
});

// ---------------------------------------------------------------------------
// Status derivation
// ---------------------------------------------------------------------------
describe('deriveStatus', () => {
  it('is OPEN while there is coffee in the tube', () => {
    expect(deriveStatus(bag({ remainingGrams: 100, frozenGrams: 0 }))).toBe('OPEN');
    expect(deriveStatus(bag({ remainingGrams: 100, frozenGrams: 50 }))).toBe('OPEN');
  });

  it('is FROZEN only when the tube is empty and the freezer is not', () => {
    expect(deriveStatus(bag({ remainingGrams: 0, frozenGrams: 50 }))).toBe('FROZEN');
  });

  it('is FINISHED when both pools are empty', () => {
    expect(deriveStatus(bag({ remainingGrams: 0, frozenGrams: 0 }))).toBe('FINISHED');
  });
});

// ---------------------------------------------------------------------------
// Finished bags stay finished
// ---------------------------------------------------------------------------
describe('finished bags', () => {
  it('refuses to freeze, thaw, or brew from a finished bag', () => {
    const done = bag({ status: 'FINISHED', remainingGrams: 0, frozenGrams: 0 });
    expect(err(freezeBag(done, { now: day(5) }))).toMatch(/finished/i);
    expect(err(thawBag(done, { now: day(5) }))).toMatch(/finished/i);
    expect(err(consumeFrozen(done, { grams: 18, now: day(5) }))).toMatch(/finished/i);
  });

  it('does not resurrect a legacy finished bag that still carries frozenGrams', () => {
    // Before the two-pool model, a partial freeze was recorded as a bare
    // frozenGrams marker with no frozenAt. Such a row can survive on a bag the
    // user later marked finished; it must not derive back into FROZEN.
    const legacy = bag({
      status: 'FINISHED',
      remainingGrams: null,
      frozenGrams: 100,
      frozenAt: null,
    });
    expect(deriveStatus(legacy)).toBe('FINISHED');
    expect(err(thawBag(legacy, { now: day(5) }))).toMatch(/finished/i);
  });

  it('still finishes a bag when the last gram is consumed', () => {
    const s = ok(freezeBag(bag({ remainingGrams: 18 }), { now: day(2) })).state;
    const done = ok(consumeFrozen(s, { grams: 18, now: day(3) })).state;
    expect(done.status).toBe('FINISHED');
  });
});

// ---------------------------------------------------------------------------
// Realistic end-to-end scenarios
// ---------------------------------------------------------------------------
describe('realistic scenarios', () => {
  it('buy 1kg, freeze most of it, thaw a week at a time', () => {
    // Day 0: 1kg arrives, 250g stays out, 750g goes in the freezer.
    let s = bag({ remainingGrams: 1000, bagSizeGrams: 1000 });
    s = ok(freezeBag(s, { grams: 750, now: day(0) })).state;
    expect(s.remainingGrams).toBe(250);
    expect(s.frozenGrams).toBe(750);
    expect(s.status).toBe('OPEN');

    // Drink the 250g over three weeks (14 brews at ~18g).
    s = { ...s, remainingGrams: 250 - 14 * 18 }; // 4g dregs
    expect(ambientDaysOffRoast(s, day(21))).toBe(21);

    // Day 21: thaw another 250g. The freezer coffee is still day-0 fresh.
    s = ok(thawBag(s, { grams: 250, now: day(21) })).state;
    expect(s.frozenGrams).toBe(500);
    // 4g of 21-day coffee blended with 250g of 0-day coffee is essentially fresh.
    expect(ambientDaysOffRoast(s, day(21))).toBe(0);

    // Day 100: the freezer is still holding day-0 coffee.
    expect(frozenDaysOffRoast(s, day(100))).toBe(0);
    // But what's in the tube has aged 79 days since that thaw.
    expect(ambientDaysOffRoast(s, day(100))).toBe(79);
  });

  it('the bug scenario: freeze half-drunk bag, thaw, inventory stays honest', () => {
    // 250g bag, 150g drunk. 100g left.
    let s = bag({ remainingGrams: 100 });
    s = ok(freezeBag(s, { now: day(20) })).state;
    s = ok(thawBag(s, { now: day(80) })).state;

    // Before the fix this reported 250g and 20 days; both were wrong.
    expect(s.remainingGrams).toBe(100);
    expect(ambientDaysOffRoast(s, day(80))).toBe(20);
  });

  it('freeze a portion, brew from frozen, thaw the rest', () => {
    let s = bag({ remainingGrams: 250 });
    s = ok(freezeBag(s, { grams: 200, now: day(3) })).state;

    // Brew twice straight from frozen.
    s = ok(consumeFrozen(s, { grams: 18, now: day(30) })).state;
    s = ok(consumeFrozen(s, { grams: 18, now: day(45) })).state;
    expect(s.frozenGrams).toBe(164);
    expect(frozenDaysOffRoast(s, day(45))).toBe(3);

    // Then thaw what's left.
    s = ok(thawBag(s, { now: day(60) })).state;
    expect(s.frozenGrams).toBe(0);
    expect(s.remainingGrams).toBe(214); // 50 in the tube + 164 thawed
    expect(s.status).toBe('OPEN');
  });
});

// ---------------------------------------------------------------------------
// Stress test: random operation sequences must never break the invariants
// ---------------------------------------------------------------------------
describe('stress: invariants hold over long random histories', () => {
  /** Deterministic PRNG so a failure is reproducible. */
  function rng(seed: number) {
    let s = seed >>> 0;
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 0x100000000;
    };
  }

  it('conserves grams and keeps ages sane across 200 random histories', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const rand = rng(seed);
      const startGrams = 100 + Math.floor(rand() * 900);

      let s = bag({ remainingGrams: startGrams, bagSizeGrams: startGrams });
      let consumed = 0;
      let cursor = 0;
      let previousFrozenAge: number | null = null;

      for (let step = 0; step < 40; step++) {
        cursor += Math.floor(rand() * 20); // 0-19 days pass
        const now = day(cursor);
        const roll = rand();

        let outcome: FreezeOutcome;
        if (roll < 0.3) {
          outcome = freezeBag(s, { grams: 1 + Math.floor(rand() * 300), now });
        } else if (roll < 0.5) {
          outcome = freezeBag(s, { now }); // freeze everything
        } else if (roll < 0.75) {
          outcome = thawBag(s, { grams: 1 + Math.floor(rand() * 300), now });
        } else if (roll < 0.85) {
          outcome = thawBag(s, { now }); // thaw everything
        } else {
          const dose = 1 + Math.floor(rand() * 30);
          outcome = consumeFrozen(s, { grams: dose, now });
          if (outcome.ok) consumed += outcome.grams ?? 0;
        }

        // Rejected operations must leave the bag exactly as it was.
        if (!outcome.ok) continue;
        s = outcome.state;

        const ambient = s.remainingGrams ?? 0;
        const frozen = s.frozenGrams ?? 0;
        const elapsed = elapsedDays(ROAST, now);
        const ambientAge = ambientDaysOffRoast(s, now);
        const frozenAge = frozenDaysOffRoast(s, now);
        const label = `seed=${seed} step=${step} day=${cursor}`;

        // 1. Grams are conserved: nothing is created or lost.
        expect(ambient + frozen + consumed, `grams conserved (${label})`).toBe(startGrams);

        // 2. No negative pools.
        expect(ambient, `ambient >= 0 (${label})`).toBeGreaterThanOrEqual(0);
        expect(frozen, `frozen >= 0 (${label})`).toBeGreaterThanOrEqual(0);

        // 3. Ages stay within [0, calendar age]. Coffee can never be older
        //    than the bag or younger than freshly roasted.
        expect(ambientAge, `ambient age >= 0 (${label})`).toBeGreaterThanOrEqual(0);
        expect(ambientAge, `ambient age <= elapsed (${label})`).toBeLessThanOrEqual(elapsed);
        expect(frozenAge, `frozen age >= 0 (${label})`).toBeGreaterThanOrEqual(0);
        expect(frozenAge, `frozen age <= elapsed (${label})`).toBeLessThanOrEqual(elapsed);

        // 4. Freezing can only ever make coffee younger than leaving it out,
        //    so the frozen pool is never older than the tube.
        if (frozen > 0) {
          expect(frozenAge, `frozen no older than ambient (${label})`).toBeLessThanOrEqual(
            ambientAge
          );
        }

        // 5. Status always matches the pools.
        expect(s.status, `status matches pools (${label})`).toBe(deriveStatus(s));

        // 6. A bag with nothing frozen carries no freezer bookkeeping.
        if (frozen === 0) {
          expect(s.frozenAt, `frozenAt cleared (${label})`).toBeNull();
          expect(s.frozenBankedDays, `banked days cleared (${label})`).toBe(0);
        }

        // 7. While the freezer is untouched by time, its age cannot drift up.
        if (frozen > 0 && previousFrozenAge !== null && s.frozenAt) {
          expect(frozenAge, `frozen age never ages upward (${label})`).toBeLessThanOrEqual(
            elapsed
          );
        }
        previousFrozenAge = frozen > 0 ? frozenAge : null;
      }
    }
  });

  it('never lets a rejected operation mutate the bag', () => {
    const before = ok(freezeBag(bag(), { grams: 100, now: day(5) })).state;
    const snapshot = JSON.stringify(before);

    // A pile of invalid requests.
    thawBag(before, { grams: 99999, now: day(6) });
    freezeBag(before, { grams: 99999, now: day(6) });
    consumeFrozen(before, { grams: 99999, now: day(6) });
    freezeBag(before, { grams: 0, now: day(6) });

    expect(JSON.stringify(before)).toBe(snapshot);
  });
});

// ---------------------------------------------------------------------------
// formatBagAge
// ---------------------------------------------------------------------------
describe('formatBagAge', () => {
  it('reports the tube age for a bag in rotation', () => {
    expect(formatBagAge(bag(), day(12))).toBe('12 days off roast');
  });

  it('reports the paused age for a fully frozen bag', () => {
    const frozen = ok(freezeBag(bag(), { now: day(5) })).state;
    // 95 days later it is still 5 days off roast, not 100.
    expect(formatBagAge(frozen, day(100))).toBe('5 days off roast');
  });

  it('reports the tube age for a partially frozen bag', () => {
    const split = ok(freezeBag(bag(), { grams: 100, now: day(5) })).state;
    expect(formatBagAge(split, day(30))).toBe('30 days off roast');
  });

  it('credits frozen time back after a thaw', () => {
    let s = ok(freezeBag(bag(), { now: day(5) })).state;
    s = ok(thawBag(s, { now: day(65) })).state;
    expect(formatBagAge(s, day(65))).toBe('5 days off roast');
  });

  it('handles the singular and zero cases', () => {
    expect(formatBagAge(bag(), day(0))).toBe('Roasted today');
    expect(formatBagAge(bag(), day(1))).toBe('1 day off roast');
  });
});

// ---------------------------------------------------------------------------
// describeBagPools flags
// ---------------------------------------------------------------------------
describe('describeBagPools', () => {
  it('never reports a bag as both partially and fully frozen', () => {
    const cases: BagFreezeState[] = [
      bag(),
      ok(freezeBag(bag(), { grams: 100, now: day(2) })).state,
      ok(freezeBag(bag(), { now: day(2) })).state,
      ok(freezeBag(untrackedBag(), { now: day(2) })).state,
      untrackedBag(),
      bag({ status: 'FINISHED', remainingGrams: 0, frozenGrams: 0 }),
    ];

    for (const s of cases) {
      const p = describeBagPools(s, day(10));
      expect(p.hasFrozenPortion && p.isFullyFrozen).toBe(false);
    }
  });

  it('treats an untracked frozen bag as fully frozen, not partially', () => {
    const s = ok(freezeBag(untrackedBag(), { now: day(2) })).state;
    const p = describeBagPools(s, day(10));
    expect(p.isFullyFrozen).toBe(true);
    expect(p.hasFrozenPortion).toBe(false);
    expect(p.tracksGrams).toBe(false);
  });

  it('treats a split bag as partially frozen', () => {
    const s = ok(freezeBag(bag(), { grams: 100, now: day(2) })).state;
    const p = describeBagPools(s, day(10));
    expect(p.hasFrozenPortion).toBe(true);
    expect(p.isFullyFrozen).toBe(false);
  });
});
