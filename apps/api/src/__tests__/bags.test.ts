import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { prisma } from '../db/client.js';
import {
  getApp,
  closeApp,
  json,
  createRoaster,
  createBean,
  createBag,
  getV60Method,
} from './helpers.js';

describe('Bags API', () => {
  let app: FastifyInstance;
  let roaster: any;
  let bean: any;

  beforeAll(async () => {
    app = await getApp();
    roaster = await createRoaster(app, 'Bags Test Roaster');
    bean = await createBean(app, roaster.id, 'Bags Test Bean');
  });

  afterAll(async () => {
    await closeApp();
  });

  describe('GET /api/bags', () => {
    it('returns an array of bags with bean and roaster info', async () => {
      await createBag(app, bean.id);
      const res = await app.inject({ method: 'GET', url: '/api/bags' });
      expect(res.statusCode).toBe(200);
      const body = json(res);
      expect(Array.isArray(body)).toBe(true);
      if (body.length > 0) {
        expect(body[0].bean).toBeDefined();
        expect(body[0].bean.roaster).toBeDefined();
      }
    });

    it('returns bags sorted by roastDate descending', async () => {
      const res = json(await app.inject({ method: 'GET', url: '/api/bags' }));
      for (let i = 1; i < res.length; i++) {
        expect(new Date(res[i - 1].roastDate).getTime())
          .toBeGreaterThanOrEqual(new Date(res[i].roastDate).getTime());
      }
    });
  });

  describe('GET /api/bags/:id', () => {
    it('returns a bag by ID with nested bean, roaster, recipes, and brew logs', async () => {
      const bag = await createBag(app, bean.id);
      const res = await app.inject({ method: 'GET', url: `/api/bags/${bag.id}` });
      expect(res.statusCode).toBe(200);
      const body = json(res);
      expect(body.id).toBe(bag.id);
      expect(body.bean).toBeDefined();
      expect(body.bean.roaster).toBeDefined();
      expect(body.brewLogs).toBeDefined();
    });

    it('returns 404 for non-existent bag', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/api/bags/00000000-0000-0000-0000-000000000000',
      });
      expect(res.statusCode).toBe(404);
    });
  });

  describe('PATCH /api/bags/:id', () => {
    it('updates bag status', async () => {
      const bag = await createBag(app, bean.id);
      const res = await app.inject({
        method: 'PATCH',
        url: `/api/bags/${bag.id}`,
        payload: { status: 'OPEN' },
      });
      expect(res.statusCode).toBe(200);
      expect(json(res).status).toBe('OPEN');
    });

    it('updates bag availability', async () => {
      const bag = await createBag(app, bean.id);
      const res = await app.inject({
        method: 'PATCH',
        url: `/api/bags/${bag.id}`,
        payload: { isAvailable: false },
      });
      expect(res.statusCode).toBe(200);
      expect(json(res).isAvailable).toBe(false);
    });

    it('updates notes', async () => {
      const bag = await createBag(app, bean.id);
      const res = await app.inject({
        method: 'PATCH',
        url: `/api/bags/${bag.id}`,
        payload: { notes: 'Great bag!' },
      });
      expect(res.statusCode).toBe(200);
      expect(json(res).notes).toBe('Great bag!');
    });

    it('returns 400 for invalid status', async () => {
      const bag = await createBag(app, bean.id);
      const res = await app.inject({
        method: 'PATCH',
        url: `/api/bags/${bag.id}`,
        payload: { status: 'INVALID_STATUS' },
      });
      expect(res.statusCode).toBe(400);
    });

    it('returns 404 for non-existent bag', async () => {
      const res = await app.inject({
        method: 'PATCH',
        url: '/api/bags/00000000-0000-0000-0000-000000000000',
        payload: { status: 'OPEN' },
      });
      expect(res.statusCode).toBe(404);
    });

    it('sets tube position to LEFT', async () => {
      const bag = await createBag(app, bean.id, { status: 'OPEN' });
      const res = await app.inject({
        method: 'PATCH',
        url: `/api/bags/${bag.id}`,
        payload: { tubePosition: 'LEFT' },
      });
      expect(res.statusCode).toBe(200);
      expect(json(res).tubePosition).toBe('LEFT');
    });

    it('sets tube position to MIDDLE', async () => {
      const bag = await createBag(app, bean.id, { status: 'OPEN' });
      const res = await app.inject({
        method: 'PATCH',
        url: `/api/bags/${bag.id}`,
        payload: { tubePosition: 'MIDDLE' },
      });
      expect(res.statusCode).toBe(200);
      expect(json(res).tubePosition).toBe('MIDDLE');
    });

    it('sets tube position to RIGHT', async () => {
      const bag = await createBag(app, bean.id, { status: 'OPEN' });
      const res = await app.inject({
        method: 'PATCH',
        url: `/api/bags/${bag.id}`,
        payload: { tubePosition: 'RIGHT' },
      });
      expect(res.statusCode).toBe(200);
      expect(json(res).tubePosition).toBe('RIGHT');
    });

    it('clears tube position by setting it to null', async () => {
      const bag = await createBag(app, bean.id, { status: 'OPEN', tubePosition: 'LEFT' });
      const res = await app.inject({
        method: 'PATCH',
        url: `/api/bags/${bag.id}`,
        payload: { tubePosition: null },
      });
      expect(res.statusCode).toBe(200);
      expect(json(res).tubePosition).toBeNull();
    });

    it('rejects invalid tube position value', async () => {
      const bag = await createBag(app, bean.id, { status: 'OPEN' });
      const res = await app.inject({
        method: 'PATCH',
        url: `/api/bags/${bag.id}`,
        payload: { tubePosition: 'INVALID' },
      });
      expect(res.statusCode).toBe(400);
    });
  });

  describe('Freeze/Unfreeze bags', () => {
    it('freezes an existing bag by setting status to FROZEN', async () => {
      const bag = await createBag(app, bean.id);
      const res = await app.inject({
        method: 'PATCH',
        url: `/api/bags/${bag.id}`,
        payload: { status: 'FROZEN' },
      });
      expect(res.statusCode).toBe(200);
      const body = json(res);
      expect(body.status).toBe('FROZEN');
      expect(body.frozenAt).toBeTruthy();
      expect(body.isAvailable).toBe(false);
    });

    it('unfreezes a bag by setting status to OPEN', async () => {
      const bag = await createBag(app, bean.id, { status: 'FROZEN' });
      // Freeze it first via PATCH to set frozenAt
      await app.inject({
        method: 'PATCH',
        url: `/api/bags/${bag.id}`,
        payload: { status: 'FROZEN' },
      });

      const res = await app.inject({
        method: 'PATCH',
        url: `/api/bags/${bag.id}`,
        payload: { status: 'OPEN' },
      });
      expect(res.statusCode).toBe(200);
      const body = json(res);
      expect(body.status).toBe('OPEN');
      expect(body.frozenAt).toBeNull();
      expect(body.isAvailable).toBe(true);
      expect(body.openedDate).toBeTruthy();
      expect(body.totalFrozenDays).toBeGreaterThanOrEqual(0);
    });

    it('creates a bag in FROZEN status with isFrozenBag flag', async () => {
      const res = await app.inject({
        method: 'POST',
        url: `/api/beans/${bean.id}/bags`,
        payload: {
          roastDate: new Date().toISOString(),
          status: 'FROZEN',
          isFrozenBag: true,
          isAvailable: false,
        },
      });
      expect(res.statusCode).toBe(200);
      const body = json(res);
      expect(body.status).toBe('FROZEN');
      expect(body.isFrozenBag).toBe(true);
      expect(body.frozenAt).toBeTruthy();
      expect(body.isAvailable).toBe(false);
    });

    it('frozen bags have totalFrozenDays defaulting to 0', async () => {
      const bag = await createBag(app, bean.id);
      const res = json(await app.inject({ method: 'GET', url: `/api/bags/${bag.id}` }));
      expect(res.totalFrozenDays).toBe(0);
    });

    it('re-freezing a previously thawed bag preserves totalFrozenDays', async () => {
      // Create and freeze a bag
      const bag = await createBag(app, bean.id);
      await app.inject({
        method: 'PATCH',
        url: `/api/bags/${bag.id}`,
        payload: { status: 'FROZEN' },
      });

      // Unfreeze it (totalFrozenDays should be 0 since frozen for <1 day)
      await app.inject({
        method: 'PATCH',
        url: `/api/bags/${bag.id}`,
        payload: { status: 'OPEN' },
      });

      // Check the bag
      const afterThaw = json(await app.inject({ method: 'GET', url: `/api/bags/${bag.id}` }));
      expect(afterThaw.status).toBe('OPEN');
      expect(afterThaw.frozenAt).toBeNull();
      expect(afterThaw.totalFrozenDays).toBeGreaterThanOrEqual(0);

      // Re-freeze it
      const reFreeze = json(await app.inject({
        method: 'PATCH',
        url: `/api/bags/${bag.id}`,
        payload: { status: 'FROZEN' },
      }));
      expect(reFreeze.status).toBe('FROZEN');
      expect(reFreeze.frozenAt).toBeTruthy();
      // totalFrozenDays should still be preserved from before
      expect(reFreeze.totalFrozenDays).toBeGreaterThanOrEqual(0);
    });
  });

  describe('Freeze / thaw lifecycle', () => {
    /** A bag that tracks grams, so portions are possible. */
    async function trackedBag(grams = 250) {
      return createBag(app, bean.id, { bagSizeGrams: grams, isAvailable: true });
    }

    const freeze = (id: string, grams?: number) =>
      app.inject({
        method: 'POST',
        url: `/api/bags/${id}/freeze`,
        payload: grams === undefined ? {} : { grams },
      });

    const thaw = (id: string, grams?: number) =>
      app.inject({
        method: 'POST',
        url: `/api/bags/${id}/thaw`,
        payload: grams === undefined ? {} : { grams },
      });

    it('freezing a portion keeps the bag in rotation and splits the grams', async () => {
      const bag = await trackedBag(250);
      const res = await freeze(bag.id, 150);
      expect(res.statusCode).toBe(200);

      const body = json(res);
      expect(body.status).toBe('OPEN');
      expect(body.isAvailable).toBe(true);
      expect(body.remainingGrams).toBe(100);
      expect(body.frozenGrams).toBe(150);
      expect(body.gramsMoved).toBe(150);
      // The frozen portion's clock is paused from the moment it went in.
      expect(body.frozenAt).toBeTruthy();
      expect(body.pools.hasFrozenPortion).toBe(true);
      expect(body.pools.isFullyFrozen).toBe(false);
    });

    it('freezing everything takes the bag out of rotation', async () => {
      const bag = await trackedBag(250);
      const body = json(await freeze(bag.id));

      expect(body.status).toBe('FROZEN');
      expect(body.isAvailable).toBe(false);
      expect(body.remainingGrams).toBe(0);
      expect(body.frozenGrams).toBe(250);
      expect(body.pools.isFullyFrozen).toBe(true);
    });

    it('thawing everything returns exactly what was frozen, not the bag size', async () => {
      // This is the reset-to-full bug: a bag frozen with 100g of 250g left
      // used to come back with 250g.
      const bag = await createBag(app, bean.id, {
        bagSizeGrams: 250,
        remainingGrams: 100,
        isAvailable: true,
      });

      await freeze(bag.id);
      const body = json(await thaw(bag.id));

      expect(body.status).toBe('OPEN');
      expect(body.remainingGrams).toBe(100);
      expect(body.frozenGrams).toBe(0);
      expect(body.frozenAt).toBeNull();
    });

    it('thawing a portion leaves the rest frozen with its clock still paused', async () => {
      const bag = await trackedBag(250);
      await freeze(bag.id, 200);

      const body = json(await thaw(bag.id, 60));
      expect(body.status).toBe('OPEN');
      expect(body.remainingGrams).toBe(110); // 50 in the tube + 60 thawed
      expect(body.frozenGrams).toBe(140);
      expect(body.frozenAt).toBeTruthy();
      expect(body.pools.hasFrozenPortion).toBe(true);
    });

    it('thawing the last frozen gram clears the freezer bookkeeping', async () => {
      const bag = await trackedBag(250);
      await freeze(bag.id, 100);
      await thaw(bag.id, 40);
      const body = json(await thaw(bag.id, 60));

      expect(body.frozenGrams).toBe(0);
      expect(body.frozenAt).toBeNull();
      expect(body.frozenBankedDays).toBe(0);
      expect(body.status).toBe('OPEN');
      expect(body.remainingGrams).toBe(250);
    });

    it('refreezing preserves previously banked frozen days', async () => {
      const bag = await trackedBag(250);

      await freeze(bag.id);
      const afterThaw = json(await thaw(bag.id));
      const banked = afterThaw.totalFrozenDays;
      expect(banked).toBeGreaterThanOrEqual(0);

      const afterRefreeze = json(await freeze(bag.id));
      expect(afterRefreeze.status).toBe('FROZEN');
      expect(afterRefreeze.frozenAt).toBeTruthy();
      // The ambient credit earned by the first cycle is not thrown away.
      expect(afterRefreeze.totalFrozenDays).toBe(banked);
      // And the coffee going back in carries at least that much credit.
      expect(afterRefreeze.frozenBankedDays).toBeGreaterThanOrEqual(banked);
    });

    it('topping up the freezer merges rather than replacing', async () => {
      const bag = await trackedBag(250);
      await freeze(bag.id, 50);
      const body = json(await freeze(bag.id, 50));

      expect(body.frozenGrams).toBe(100);
      expect(body.remainingGrams).toBe(150);
      expect(body.status).toBe('OPEN');
    });

    it('stays the same bag row through many cycles', async () => {
      const bag = await trackedBag(250);
      const originalId = bag.id;

      await freeze(bag.id, 100);
      await thaw(bag.id, 100);
      await freeze(bag.id);
      await thaw(bag.id);
      const body = json(await freeze(bag.id, 75));

      expect(body.id).toBe(originalId);
      expect(body.frozenGrams).toBe(75);
      expect(body.remainingGrams).toBe(175);
      expect(body.status).toBe('OPEN');

      const all = json(await app.inject({ method: 'GET', url: '/api/bags' }));
      expect(all.filter((b: any) => b.id === originalId)).toHaveLength(1);
    });

    it('rejects a portion bigger than the pool holds', async () => {
      const bag = await createBag(app, bean.id, {
        bagSizeGrams: 250,
        remainingGrams: 100,
        isAvailable: true,
      });

      const tooMuch = await freeze(bag.id, 150);
      expect(tooMuch.statusCode).toBe(409);
      expect(json(tooMuch).message).toMatch(/only 100g is in the tube/i);

      await freeze(bag.id, 100);
      const tooMuchThaw = await thaw(bag.id, 500);
      expect(tooMuchThaw.statusCode).toBe(409);
      expect(json(tooMuchThaw).message).toMatch(/only 100g is frozen/i);
    });

    it('rejects thawing a bag with nothing frozen', async () => {
      const bag = await trackedBag(250);
      const res = await thaw(bag.id);
      expect(res.statusCode).toBe(409);
      expect(json(res).message).toMatch(/nothing frozen/i);
    });

    it('rejects a non-numeric grams value', async () => {
      const bag = await trackedBag(250);
      const res = await app.inject({
        method: 'POST',
        url: `/api/bags/${bag.id}/freeze`,
        payload: { grams: 'lots' },
      });
      expect(res.statusCode).toBe(400);
    });

    it('returns 404 for an unknown bag', async () => {
      const res = await freeze('00000000-0000-0000-0000-000000000000');
      expect(res.statusCode).toBe(404);
    });

    it('supports whole-bag freeze and thaw for bags without gram tracking', async () => {
      const bag = await createBag(app, bean.id); // no bagSizeGrams
      const frozen = json(await freeze(bag.id));
      expect(frozen.status).toBe('FROZEN');
      expect(frozen.frozenAt).toBeTruthy();
      expect(frozen.pools.tracksGrams).toBe(false);

      const thawed = json(await thaw(bag.id));
      expect(thawed.status).toBe('OPEN');
      expect(thawed.frozenAt).toBeNull();
    });

    it('explains that untracked bags cannot freeze a portion', async () => {
      const bag = await createBag(app, bean.id);
      const res = await freeze(bag.id, 100);
      expect(res.statusCode).toBe(409);
      expect(json(res).message).toMatch(/does not track grams/i);
    });

    it('PATCH still handles a whole-bag freeze and thaw', async () => {
      const bag = await trackedBag(250);

      const frozen = json(
        await app.inject({
          method: 'PATCH',
          url: `/api/bags/${bag.id}`,
          payload: { status: 'FROZEN' },
        })
      );
      expect(frozen.status).toBe('FROZEN');
      expect(frozen.frozenGrams).toBe(250);
      expect(frozen.remainingGrams).toBe(0);
      expect(frozen.isAvailable).toBe(false);

      const thawed = json(
        await app.inject({
          method: 'PATCH',
          url: `/api/bags/${bag.id}`,
          payload: { status: 'OPEN' },
        })
      );
      expect(thawed.status).toBe('OPEN');
      expect(thawed.remainingGrams).toBe(250);
      expect(thawed.frozenGrams).toBe(0);
      expect(thawed.frozenAt).toBeNull();
    });

    it('PATCH refuses to set frozenGrams directly', async () => {
      const bag = await trackedBag(250);
      const res = await app.inject({
        method: 'PATCH',
        url: `/api/bags/${bag.id}`,
        payload: { frozenGrams: 125 },
      });
      expect(res.statusCode).toBe(400);
      expect(json(res).message).toMatch(/freeze/i);
    });

    it('a partially frozen bag appears in both the rotation and the freezer', async () => {
      const testBean = await createBean(app, roaster.id, 'Partial Freeze Bean');
      const v60 = await getV60Method(app);
      await app.inject({
        method: 'PATCH',
        url: `/api/beans/${testBean.id}/recipes/${v60.id}`,
        payload: { grinderTarget: 30 },
      });

      const bag = await createBag(app, testBean.id, {
        bagSizeGrams: 250,
        isAvailable: true,
      });
      await freeze(bag.id, 100);

      const res = json(
        await app.inject({
          method: 'GET',
          url: `/api/available-beans?methodId=${v60.id}`,
        })
      );

      // Once in the rotation, for the 150g still in the tube...
      const inRotation = res.bags.filter((b: any) => b.id === bag.id);
      expect(inRotation).toHaveLength(1);
      expect(inRotation[0].remainingGrams).toBe(150);

      // ...and once in the freezer, for the 100g that can be brewed from frozen.
      const inFreezer = res.frozenBags.filter((b: any) => b.id === bag.id);
      expect(inFreezer).toHaveLength(1);
      expect(inFreezer[0].frozenGrams).toBe(100);
      expect(inFreezer[0].hasRecipeForMethod).toBe(true);
    });

    it('reports the frozen age net of previously banked freeze days', async () => {
      // A bag roasted 94 days ago, frozen 0 days ago, that had already banked
      // 61 frozen days across earlier cycles, is 33 days off roast — not 94.
      const b = await createBean(app, roaster.id, 'Banked Credit Bean');
      const bg = await createBag(app, b.id, { bagSizeGrams: 250, isAvailable: true });
      await prisma.bag.update({
        where: { id: bg.id },
        data: {
          roastDate: new Date(Date.now() - 94 * 24 * 60 * 60 * 1000),
          frozenAt: new Date(),
          frozenGrams: 250,
          remainingGrams: 0,
          totalFrozenDays: 61,
          frozenBankedDays: 61,
          status: 'FROZEN',
          isAvailable: false,
        },
      });

      const body = json(await app.inject({ method: 'GET', url: `/api/bags/${bg.id}` }));
      expect(body.pools.frozenDaysOffRoast).toBe(33);
    });

    it('keeps a finished bag finished even if it still carries frozenGrams', async () => {
      const b = await createBean(app, roaster.id, 'Legacy Finished Bean');
      const bg = await createBag(app, b.id, { bagSizeGrams: 250 });
      await prisma.bag.update({
        where: { id: bg.id },
        data: {
          status: 'FINISHED',
          isAvailable: false,
          remainingGrams: null,
          frozenGrams: 100,
          frozenAt: null,
        },
      });

      const res = await thaw(bg.id);
      expect(res.statusCode).toBe(409);
      expect(json(res).message).toMatch(/finished/i);

      // And it must not surface in the freezer list.
      const v60m = await getV60Method(app);
      const beans = json(
        await app.inject({ method: 'GET', url: `/api/available-beans?methodId=${v60m.id}` })
      );
      expect(beans.frozenBags.filter((x: any) => x.id === bg.id)).toHaveLength(0);
    });

    it('a fully frozen bag appears only in the freezer', async () => {
      const testBean = await createBean(app, roaster.id, 'Fully Frozen Bean');
      const v60 = await getV60Method(app);
      await app.inject({
        method: 'PATCH',
        url: `/api/beans/${testBean.id}/recipes/${v60.id}`,
        payload: { grinderTarget: 30 },
      });

      const bag = await createBag(app, testBean.id, {
        bagSizeGrams: 250,
        isAvailable: true,
      });
      await freeze(bag.id);

      const res = json(
        await app.inject({
          method: 'GET',
          url: `/api/available-beans?methodId=${v60.id}`,
        })
      );

      expect(res.bags.filter((b: any) => b.id === bag.id)).toHaveLength(0);
      expect(res.frozenBags.filter((b: any) => b.id === bag.id)).toHaveLength(1);
    });
  });

  describe('DELETE /api/bags/:id', () => {
    it('deletes a bag', async () => {
      const bag = await createBag(app, bean.id);
      const res = await app.inject({ method: 'DELETE', url: `/api/bags/${bag.id}` });
      expect(res.statusCode).toBe(200);
      expect(json(res).success).toBe(true);

      const getRes = await app.inject({ method: 'GET', url: `/api/bags/${bag.id}` });
      expect(getRes.statusCode).toBe(404);
    });

    it('returns 404 for non-existent bag', async () => {
      const res = await app.inject({
        method: 'DELETE',
        url: '/api/bags/00000000-0000-0000-0000-000000000000',
      });
      expect(res.statusCode).toBe(404);
    });
  });

  describe('GET /api/available-beans', () => {
    it('returns available bags filtered by method with grinder delta', async () => {
      // Setup: create a bean with a recipe for v60, then make a bag available
      const testBean = await createBean(app, roaster.id, 'Available Bean');
      const v60 = await getV60Method(app);

      // Set recipe
      await app.inject({
        method: 'PATCH',
        url: `/api/beans/${testBean.id}/recipes/${v60.id}`,
        payload: { grinderTarget: 22 },
      });

      // Create available bag
      await createBag(app, testBean.id, { isAvailable: true });

      const res = await app.inject({
        method: 'GET',
        url: `/api/available-beans?methodId=${v60.id}`,
      });
      expect(res.statusCode).toBe(200);
      const body = json(res);
      expect(body.bags).toBeDefined();
      expect(body.frozenBags).toBeDefined();
      expect(body.currentGrinderSetting).toBeDefined();
      expect(body.selectedMethodId).toBe(v60.id);
    });

    it('only returns bags whose bean has a recipe for the selected method', async () => {
      const noRecipeBean = await createBean(app, roaster.id, 'No Recipe Bean');
      await createBag(app, noRecipeBean.id, { isAvailable: true });
      const v60 = await getV60Method(app);

      const res = json(
        await app.inject({
          method: 'GET',
          url: `/api/available-beans?methodId=${v60.id}`,
        })
      );

      // The bag for noRecipeBean should NOT appear (no recipe)
      const foundBag = res.bags.find((b: any) => b.bean.id === noRecipeBean.id);
      expect(foundBag).toBeUndefined();
    });

    it('excludes unavailable bags', async () => {
      const testBean2 = await createBean(app, roaster.id, 'Unavailable Bean');
      const v60 = await getV60Method(app);
      await app.inject({
        method: 'PATCH',
        url: `/api/beans/${testBean2.id}/recipes/${v60.id}`,
        payload: { grinderTarget: 22 },
      });
      await createBag(app, testBean2.id, { isAvailable: false });

      const res = json(
        await app.inject({
          method: 'GET',
          url: `/api/available-beans?methodId=${v60.id}`,
        })
      );

      const foundBag = res.bags.find((b: any) => b.bean.id === testBean2.id);
      expect(foundBag).toBeUndefined();
    });

    it('excludes frozen bags from main bags list', async () => {
      const frozenBean = await createBean(app, roaster.id, 'Frozen Bean');
      const v60 = await getV60Method(app);
      await app.inject({
        method: 'PATCH',
        url: `/api/beans/${frozenBean.id}/recipes/${v60.id}`,
        payload: { grinderTarget: 22 },
      });

      // Create a frozen bag
      await app.inject({
        method: 'POST',
        url: `/api/beans/${frozenBean.id}/bags`,
        payload: {
          roastDate: new Date().toISOString(),
          status: 'FROZEN',
          isFrozenBag: true,
          isAvailable: false,
        },
      });

      const res = json(
        await app.inject({
          method: 'GET',
          url: `/api/available-beans?methodId=${v60.id}`,
        })
      );

      // Should NOT appear in main bags list
      const foundInBags = res.bags.find((b: any) => b.bean.id === frozenBean.id);
      expect(foundInBags).toBeUndefined();

      // Should appear in frozenBags list
      const foundInFrozen = res.frozenBags.find((b: any) => b.bean.id === frozenBean.id);
      expect(foundInFrozen).toBeDefined();
      expect(foundInFrozen.status).toBe('FROZEN');
    });

    it('defaults to v60 method if no methodId specified', async () => {
      const res = json(
        await app.inject({ method: 'GET', url: '/api/available-beans' })
      );
      expect(res.selectedMethodId).toBeTruthy();
    });

    it('returns tubePosition for available bags', async () => {
      const tubeBean = await createBean(app, roaster.id, 'Tube Position Bean');
      const v60 = await getV60Method(app);

      await app.inject({
        method: 'PATCH',
        url: `/api/beans/${tubeBean.id}/recipes/${v60.id}`,
        payload: { grinderTarget: 22 },
      });

      const bag = await createBag(app, tubeBean.id, { isAvailable: true, status: 'OPEN' });

      // Set tube position
      await app.inject({
        method: 'PATCH',
        url: `/api/bags/${bag.id}`,
        payload: { tubePosition: 'MIDDLE' },
      });

      const res = json(
        await app.inject({
          method: 'GET',
          url: `/api/available-beans?methodId=${v60.id}`,
        })
      );

      const tubeBag = res.bags.find((b: any) => b.bean.id === tubeBean.id);
      expect(tubeBag).toBeDefined();
      expect(tubeBag.tubePosition).toBe('MIDDLE');
    });

    it('includes grinderDelta when recipe has a grinderTarget', async () => {
      const testBean3 = await createBean(app, roaster.id, 'Delta Bean');
      const v60 = await getV60Method(app);

      await app.inject({
        method: 'PATCH',
        url: `/api/beans/${testBean3.id}/recipes/${v60.id}`,
        payload: { grinderTarget: 40 },
      });
      await createBag(app, testBean3.id, { isAvailable: true });

      const res = json(
        await app.inject({
          method: 'GET',
          url: `/api/available-beans?methodId=${v60.id}`,
        })
      );

      const deltaBag = res.bags.find((b: any) => b.bean.id === testBean3.id);
      expect(deltaBag).toBeDefined();
      expect(deltaBag.grinderDelta).toBeDefined();
      expect(deltaBag.grinderDelta.direction).toBeTruthy();
    });
  });
});
