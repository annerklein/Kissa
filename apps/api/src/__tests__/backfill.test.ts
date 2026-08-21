import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { getApp, closeApp, json, createRoaster, createBean, getV60Method } from './helpers.js';
import { prisma } from '../db/client.js';
import { backfillDaysOffRoast } from '../maintenance/backfill.js';

const DAY = 1000 * 60 * 60 * 24;

describe('daysOffRoast backfill', () => {
  let app: FastifyInstance;
  let roaster: any;
  let bean: any;
  let v60: any;

  beforeAll(async () => {
    app = await getApp();
    roaster = await createRoaster(app, 'Backfill Roaster');
    bean = await createBean(app, roaster.id, 'Backfill Bean');
    v60 = await getV60Method(app);
  });

  afterAll(async () => {
    await closeApp();
  });

  /**
   * Creates a bag and a brew whose daysOffRoast is null, mimicking a row from
   * before the field existed.
   */
  async function legacyBrew(opts: {
    roastDaysAgo: number;
    brewDaysAgo: number;
    totalFrozenDays?: number;
    frozenAt?: Date | null;
  }) {
    const bag = await prisma.bag.create({
      data: {
        beanId: bean.id,
        roastDate: new Date(Date.now() - opts.roastDaysAgo * DAY),
        totalFrozenDays: opts.totalFrozenDays ?? 0,
        frozenAt: opts.frozenAt ?? null,
        status: opts.frozenAt ? 'FROZEN' : 'OPEN',
      },
    });

    const brew = await prisma.brewLog.create({
      data: {
        bagId: bag.id,
        methodId: v60.id,
        brewedAt: new Date(Date.now() - opts.brewDaysAgo * DAY),
        daysOffRoast: null,
      },
    });

    return { bag, brew };
  }

  it('fills in the true age for a bag that was never frozen', async () => {
    // Roasted 30 days ago, brewed 10 days ago -> 20 days off roast.
    const { brew } = await legacyBrew({ roastDaysAgo: 30, brewDaysAgo: 10 });

    const report = await backfillDaysOffRoast(prisma);
    expect(report.filled).toBeGreaterThanOrEqual(1);

    const after = await prisma.brewLog.findUnique({ where: { id: brew.id } });
    expect(after?.daysOffRoast).toBe(20);
  });

  it('leaves a brew on a bag with freeze history unset rather than guessing', async () => {
    // The old formula computed max(0, 10 - 60) = 0 here and reported a brew
    // that happened 10 days off roast as "roasted today", permanently.
    const { brew } = await legacyBrew({
      roastDaysAgo: 90,
      brewDaysAgo: 80, // 10 days off roast when it was brewed
      totalFrozenDays: 60, // frozen for 60 days *after* that brew
    });

    await backfillDaysOffRoast(prisma);

    const after = await prisma.brewLog.findUnique({ where: { id: brew.id } });
    expect(after?.daysOffRoast).toBeNull();
  });

  it('never writes a zero for a brew that was not brewed on roast day', async () => {
    const { brew } = await legacyBrew({
      roastDaysAgo: 100,
      brewDaysAgo: 95,
      totalFrozenDays: 70,
    });

    await backfillDaysOffRoast(prisma);

    const after = await prisma.brewLog.findUnique({ where: { id: brew.id } });
    expect(after?.daysOffRoast).not.toBe(0);
  });

  it('skips a bag that is currently frozen', async () => {
    const { brew } = await legacyBrew({
      roastDaysAgo: 40,
      brewDaysAgo: 30,
      frozenAt: new Date(Date.now() - 5 * DAY),
    });

    await backfillDaysOffRoast(prisma);

    const after = await prisma.brewLog.findUnique({ where: { id: brew.id } });
    expect(after?.daysOffRoast).toBeNull();
  });

  it('reports how many rows it filled and skipped', async () => {
    await legacyBrew({ roastDaysAgo: 20, brewDaysAgo: 5 });
    await legacyBrew({ roastDaysAgo: 20, brewDaysAgo: 5, totalFrozenDays: 3 });

    const report = await backfillDaysOffRoast(prisma);
    expect(report.filled).toBeGreaterThanOrEqual(1);
    expect(report.skipped).toBeGreaterThanOrEqual(1);
  });

  it('is idempotent — a second run has nothing left to fill', async () => {
    await legacyBrew({ roastDaysAgo: 15, brewDaysAgo: 2 });

    await backfillDaysOffRoast(prisma);
    const second = await backfillDaysOffRoast(prisma);
    expect(second.filled).toBe(0);
  });

  it('does not touch brews that already have a value', async () => {
    const { brew } = await legacyBrew({ roastDaysAgo: 30, brewDaysAgo: 10 });
    await prisma.brewLog.update({ where: { id: brew.id }, data: { daysOffRoast: 7 } });

    await backfillDaysOffRoast(prisma);

    const after = await prisma.brewLog.findUnique({ where: { id: brew.id } });
    expect(after?.daysOffRoast).toBe(7);
  });

  it('records the age at brew time for new brews, freeze-aware', async () => {
    // A bag frozen for 20 of its 30 days is 10 effective days off roast.
    const bag = await prisma.bag.create({
      data: {
        beanId: bean.id,
        roastDate: new Date(Date.now() - 30 * DAY),
        totalFrozenDays: 20,
        bagSizeGrams: 250,
        remainingGrams: 250,
        status: 'OPEN',
      },
    });

    const brew = json(
      await app.inject({
        method: 'POST',
        url: '/api/brews',
        payload: { bagId: bag.id, methodId: v60.id, parameters: { dose: 18 } },
      })
    );

    expect(brew.daysOffRoast).toBe(10);
  });
});
