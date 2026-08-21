import { elapsedDays } from '@kissa/shared';
import { prisma as defaultPrisma } from '../db/client.js';

export interface BackfillReport {
  filled: number;
  skipped: number;
}

/**
 * Fill in daysOffRoast for brews logged before the field existed.
 *
 * New brews record their age at brew time, which is the only moment it can be
 * computed correctly. This backfill exists purely for historical rows.
 *
 * It deliberately skips any bag with freeze history. `Bag.totalFrozenDays` is
 * the frozen-day credit as of *now*, so subtracting it from a brew that
 * happened before those freezes reports that brew as fresher than it was. The
 * original version did that and clamped the resulting negative to zero, so a
 * brew logged 10 days off roast on a bag later frozen for 60 days was recorded
 * as "roasted today" — and permanently, because the row was no longer null and
 * would never be revisited.
 *
 * Individual freeze events are not stored, so a bag's age at an earlier brew is
 * genuinely unrecoverable. Leaving those rows null is the honest outcome: the
 * analytics already exclude brews with no days-off-roast rather than averaging
 * in a fabricated figure.
 */
export async function backfillDaysOffRoast(
  prisma: typeof defaultPrisma = defaultPrisma
): Promise<BackfillReport> {
  const brews = await prisma.brewLog.findMany({
    where: { daysOffRoast: null },
    include: { bag: true },
  });

  let filled = 0;
  let skipped = 0;

  for (const brew of brews) {
    if (!brew.bag?.roastDate) continue;

    const hasFreezeHistory = (brew.bag.totalFrozenDays || 0) > 0 || !!brew.bag.frozenAt;
    if (hasFreezeHistory) {
      skipped++;
      continue;
    }

    await prisma.brewLog.update({
      where: { id: brew.id },
      data: { daysOffRoast: elapsedDays(brew.bag.roastDate, brew.brewedAt) },
    });
    filled++;
  }

  return { filled, skipped };
}
