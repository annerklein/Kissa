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
  getMokaMethod,
} from './helpers.js';

describe('Brews API', () => {
  let app: FastifyInstance;
  let roaster: any;
  let bean: any;
  let bag: any;
  let v60: any;
  let moka: any;

  beforeAll(async () => {
    app = await getApp();
    roaster = await createRoaster(app, 'Brews Test Roaster');
    bean = await createBean(app, roaster.id, 'Brews Test Bean');
    bag = await createBag(app, bean.id);
    v60 = await getV60Method(app);
    moka = await getMokaMethod(app);
  });

  afterAll(async () => {
    await closeApp();
  });

  // ---------------------------------------------------------------------------
  // POST /api/brews
  // ---------------------------------------------------------------------------
  describe('POST /api/brews', () => {
    it('creates a brew log', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/brews',
        payload: {
          bagId: bag.id,
          methodId: v60.id,
          parameters: { grindSize: 22, waterTemp: 96, dose: 15 },
        },
      });
      expect(res.statusCode).toBe(200);
      const body = json(res);
      expect(body.id).toBeTruthy();
      expect(body.bagId).toBe(bag.id);
      expect(body.methodId).toBe(v60.id);
      expect(body.bag).toBeDefined();
      expect(body.method).toBeDefined();
    });

    it('updates global grinder setting when brew includes grindSize', async () => {
      await app.inject({
        method: 'POST',
        url: '/api/brews',
        payload: {
          bagId: bag.id,
          methodId: v60.id,
          parameters: { grindSize: 33 },
        },
      });

      const grinder = json(await app.inject({ method: 'GET', url: '/api/grinder' }));
      expect(grinder.currentSetting).toBe(33);
    });

    it('does not change grinder when no grindSize is provided', async () => {
      // Set grinder to known value
      await app.inject({
        method: 'POST',
        url: '/api/grinder/apply',
        payload: { newSetting: 40 },
      });

      await app.inject({
        method: 'POST',
        url: '/api/brews',
        payload: {
          bagId: bag.id,
          methodId: v60.id,
          parameters: { waterTemp: 96 },
        },
      });

      const grinder = json(await app.inject({ method: 'GET', url: '/api/grinder' }));
      expect(grinder.currentSetting).toBe(40);
    });

    it('returns 400 for missing required fields', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/brews',
        payload: { bagId: bag.id },
      });
      expect(res.statusCode).toBe(400);
    });
  });

  // ---------------------------------------------------------------------------
  // GET /api/brews
  // ---------------------------------------------------------------------------
  describe('GET /api/brews', () => {
    it('returns all brews', async () => {
      const res = await app.inject({ method: 'GET', url: '/api/brews' });
      expect(res.statusCode).toBe(200);
      const body = json(res);
      expect(Array.isArray(body)).toBe(true);
    });

    it('filters brews by bagId', async () => {
      // Create a brew for a specific bag
      const testBag = await createBag(app, bean.id);
      await app.inject({
        method: 'POST',
        url: '/api/brews',
        payload: { bagId: testBag.id, methodId: v60.id },
      });

      const res = json(
        await app.inject({ method: 'GET', url: `/api/brews?bagId=${testBag.id}` })
      );
      expect(res.length).toBeGreaterThanOrEqual(1);
      for (const brew of res) {
        expect(brew.bagId).toBe(testBag.id);
      }
    });

    it('returns brews sorted by brewedAt descending', async () => {
      const res = json(await app.inject({ method: 'GET', url: '/api/brews' }));
      for (let i = 1; i < res.length; i++) {
        expect(new Date(res[i - 1].brewedAt).getTime())
          .toBeGreaterThanOrEqual(new Date(res[i].brewedAt).getTime());
      }
    });
  });

  // ---------------------------------------------------------------------------
  // GET /api/brews/:id
  // ---------------------------------------------------------------------------
  describe('GET /api/brews/:id', () => {
    it('returns a brew by ID with nested data', async () => {
      const brewRes = json(
        await app.inject({
          method: 'POST',
          url: '/api/brews',
          payload: { bagId: bag.id, methodId: v60.id },
        })
      );

      const res = await app.inject({ method: 'GET', url: `/api/brews/${brewRes.id}` });
      expect(res.statusCode).toBe(200);
      const body = json(res);
      expect(body.id).toBe(brewRes.id);
      expect(body.bag).toBeDefined();
      expect(body.method).toBeDefined();
    });

    it('returns 404 for non-existent brew', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/api/brews/00000000-0000-0000-0000-000000000000',
      });
      expect(res.statusCode).toBe(404);
    });
  });

  // ---------------------------------------------------------------------------
  // GET /api/brews/screen
  // ---------------------------------------------------------------------------
  describe('GET /api/brews/screen', () => {
    it('returns brew screen data with scaled recipe', async () => {
      const res = await app.inject({
        method: 'GET',
        url: `/api/brews/screen?bagId=${bag.id}&methodId=${v60.id}`,
      });
      expect(res.statusCode).toBe(200);
      const body = json(res);
      expect(body.bag).toBeDefined();
      expect(body.method).toBeDefined();
      expect(body.scaledRecipe).toBeDefined();
      expect(typeof body.scaledRecipe.dose).toBe('number');
      expect(typeof body.currentGrinderSetting).toBe('number');
    });

    it('v60 brew screen includes water in scaled recipe', async () => {
      const body = json(
        await app.inject({
          method: 'GET',
          url: `/api/brews/screen?bagId=${bag.id}&methodId=${v60.id}`,
        })
      );
      expect(body.scaledRecipe.water).toBeDefined();
      expect(body.scaledRecipe.water).toBeGreaterThan(0);
      expect(body.scaledRecipe.ratio).toBeDefined();
    });

    it('moka brew screen does NOT include water in scaled recipe', async () => {
      const body = json(
        await app.inject({
          method: 'GET',
          url: `/api/brews/screen?bagId=${bag.id}&methodId=${moka.id}`,
        })
      );
      expect(body.method.scalingRules.scalesWater).toBe(false);
      expect(body.scaledRecipe.water).toBeUndefined();
    });

    it('uses bean recipe overrides when available', async () => {
      const recipeBean = await createBean(app, roaster.id, 'Brew Screen Recipe Bean');
      const recipeBag = await createBag(app, recipeBean.id);

      await app.inject({
        method: 'PATCH',
        url: `/api/beans/${recipeBean.id}/recipes/${v60.id}`,
        payload: { grinderTarget: 30, recipeOverrides: { waterTemp: 92 } },
      });

      const body = json(
        await app.inject({
          method: 'GET',
          url: `/api/brews/screen?bagId=${recipeBag.id}&methodId=${v60.id}`,
        })
      );
      expect(body.scaledRecipe.grindSize).toBe(30);
      expect(body.scaledRecipe.waterTemp).toBe(92);
    });

    it('returns 400 when bagId or methodId is missing', async () => {
      const res1 = await app.inject({
        method: 'GET',
        url: `/api/brews/screen?bagId=${bag.id}`,
      });
      expect(res1.statusCode).toBe(400);

      const res2 = await app.inject({
        method: 'GET',
        url: `/api/brews/screen?methodId=${v60.id}`,
      });
      expect(res2.statusCode).toBe(400);
    });

    it('returns 404 for non-existent bag or method', async () => {
      const res = await app.inject({
        method: 'GET',
        url: `/api/brews/screen?bagId=00000000-0000-0000-0000-000000000000&methodId=${v60.id}`,
      });
      expect(res.statusCode).toBe(404);
    });
  });

  // ---------------------------------------------------------------------------
  // Unrated brews (skip rating / "Just Brew")
  // ---------------------------------------------------------------------------
  describe('Unrated brews', () => {
    it('a brew without rating has null computedScore and ratingSliders', async () => {
      const brew = json(
        await app.inject({
          method: 'POST',
          url: '/api/brews',
          payload: { bagId: bag.id, methodId: v60.id, parameters: { grindSize: 22 } },
        })
      );

      const fetched = json(await app.inject({ method: 'GET', url: `/api/brews/${brew.id}` }));
      expect(fetched.computedScore).toBeNull();
      expect(fetched.ratingSliders).toBeNull();
    });
  });

  // ---------------------------------------------------------------------------
  // PATCH /api/brews/:id
  // ---------------------------------------------------------------------------
  describe('PATCH /api/brews/:id', () => {
    it('updates brew notes', async () => {
      const brew = json(
        await app.inject({
          method: 'POST',
          url: '/api/brews',
          payload: { bagId: bag.id, methodId: v60.id },
        })
      );

      const res = await app.inject({
        method: 'PATCH',
        url: `/api/brews/${brew.id}`,
        payload: { notes: 'Nice brew!' },
      });
      expect(res.statusCode).toBe(200);
      expect(json(res).notes).toBe('Nice brew!');
    });

    it('returns 404 for non-existent brew', async () => {
      const res = await app.inject({
        method: 'PATCH',
        url: '/api/brews/00000000-0000-0000-0000-000000000000',
        payload: { notes: 'Ghost' },
      });
      expect(res.statusCode).toBe(404);
    });
  });

  // ---------------------------------------------------------------------------
  // PATCH /api/brews/:id/rating
  // ---------------------------------------------------------------------------
  describe('PATCH /api/brews/:id/rating', () => {
    it('submits a rating and receives computed score + suggestion', async () => {
      const brew = json(
        await app.inject({
          method: 'POST',
          url: '/api/brews',
          payload: {
            bagId: bag.id,
            methodId: v60.id,
            parameters: { grindSize: 22, waterTemp: 96 },
          },
        })
      );

      const res = await app.inject({
        method: 'PATCH',
        url: `/api/brews/${brew.id}/rating`,
        payload: {
          ratingSliders: {
            balance: 5,
            sweetness: 7,
            clarity: 8,
            body: 6,
            finish: 7,
          },
          drawdownTime: 180,
          tastingNotesActual: ['cherry', 'chocolate'],
          notes: 'Good balance',
        },
      });
      expect(res.statusCode).toBe(200);
      const body = json(res);
      expect(body.computedScore).toBeDefined();
      expect(typeof body.computedScore).toBe('number');
      expect(body.computedScore).toBeGreaterThan(0);
      expect(body.computedScore).toBeLessThanOrEqual(10);
      expect(body.suggestion).toBeDefined();
      expect(body.suggestion.primary).toBeDefined();
      expect(body.suggestion.primary.variable).toBeTruthy();
      expect(body.suggestion.primary.action).toBeTruthy();
      expect(body.suggestion.primary.rationale).toBeTruthy();
    });

    it('generates under-extraction suggestion for sour rating', async () => {
      const brew = json(
        await app.inject({
          method: 'POST',
          url: '/api/brews',
          payload: {
            bagId: bag.id,
            methodId: v60.id,
            parameters: { grindSize: 22 },
          },
        })
      );

      const res = json(
        await app.inject({
          method: 'PATCH',
          url: `/api/brews/${brew.id}/rating`,
          payload: {
            ratingSliders: {
              balance: 2,
              sweetness: 3,
              clarity: 5,
              body: 5,
              finish: 4,
            },
            drawdownTime: 120,
          },
        })
      );
      // Should suggest going finer (under-extracted + short drawdown)
      expect(res.suggestion.primary.action.toLowerCase()).toContain('finer');
    });

    it('generates over-extraction suggestion for bitter rating', async () => {
      const brew = json(
        await app.inject({
          method: 'POST',
          url: '/api/brews',
          payload: {
            bagId: bag.id,
            methodId: v60.id,
            parameters: { grindSize: 22 },
          },
        })
      );

      const res = json(
        await app.inject({
          method: 'PATCH',
          url: `/api/brews/${brew.id}/rating`,
          payload: {
            ratingSliders: {
              balance: 9,
              sweetness: 4,
              clarity: 3,
              body: 7,
              finish: 3,
            },
            drawdownTime: 250,
          },
        })
      );
      // Should suggest going coarser (over-extracted + long drawdown)
      expect(res.suggestion.primary.action.toLowerCase()).toContain('coarser');
    });

    it('returns 400 for invalid rating sliders', async () => {
      const brew = json(
        await app.inject({
          method: 'POST',
          url: '/api/brews',
          payload: { bagId: bag.id, methodId: v60.id },
        })
      );

      const res = await app.inject({
        method: 'PATCH',
        url: `/api/brews/${brew.id}/rating`,
        payload: {
          ratingSliders: { balance: 15 }, // out of range
        },
      });
      expect(res.statusCode).toBe(400);
    });

    it('returns 404 for non-existent brew', async () => {
      const res = await app.inject({
        method: 'PATCH',
        url: '/api/brews/00000000-0000-0000-0000-000000000000/rating',
        payload: {
          ratingSliders: {
            balance: 5,
            sweetness: 5,
            clarity: 5,
            body: 5,
            finish: 5,
          },
        },
      });
      expect(res.statusCode).toBe(404);
    });
  });

  // ---------------------------------------------------------------------------
  // POST /api/brews/:id/apply-suggestion
  // ---------------------------------------------------------------------------
  describe('POST /api/brews/:id/apply-suggestion', () => {
    it('marks suggestion as accepted', async () => {
      // Setup: create bean with recipe, brew, rate
      const sugBean = await createBean(app, roaster.id, 'Suggestion Bean');
      const sugBag = await createBag(app, sugBean.id);
      await app.inject({
        method: 'PATCH',
        url: `/api/beans/${sugBean.id}/recipes/${v60.id}`,
        payload: { grinderTarget: 22 },
      });

      const brew = json(
        await app.inject({
          method: 'POST',
          url: '/api/brews',
          payload: {
            bagId: sugBag.id,
            methodId: v60.id,
            parameters: { grindSize: 22 },
          },
        })
      );

      // Rate with under-extraction
      await app.inject({
        method: 'PATCH',
        url: `/api/brews/${brew.id}/rating`,
        payload: {
          ratingSliders: {
            balance: 2,
            sweetness: 3,
            clarity: 5,
            body: 5,
            finish: 5,
          },
          drawdownTime: 120,
        },
      });

      // Apply suggestion
      const res = await app.inject({
        method: 'POST',
        url: `/api/brews/${brew.id}/apply-suggestion`,
        payload: { applyTo: 'bag' },
      });
      expect(res.statusCode).toBe(200);
      expect(json(res).success).toBe(true);
      expect(json(res).appliedTo).toBe('bag');
    });

    it('returns 404 when brew has no suggestion', async () => {
      const brew = json(
        await app.inject({
          method: 'POST',
          url: '/api/brews',
          payload: { bagId: bag.id, methodId: v60.id },
        })
      );

      const res = await app.inject({
        method: 'POST',
        url: `/api/brews/${brew.id}/apply-suggestion`,
        payload: { applyTo: 'next' },
      });
      expect(res.statusCode).toBe(404);
    });

    it('rejects an unknown applyTo', async () => {
      const res = await app.inject({
        method: 'POST',
        url: `/api/brews/00000000-0000-0000-0000-000000000000/apply-suggestion`,
        payload: { applyTo: 'somewhere-else' },
      });
      expect(res.statusCode).toBe(400);
    });

    /**
     * Builds a rated brew whose suggestion is guaranteed to be of a given kind,
     * by feeding the engine sliders that reach that branch.
     */
    async function ratedBrew(opts: {
      name: string;
      sliders: Record<string, number>;
      drawdownTime?: number;
      grinderTarget?: number | null;
      parameters?: Record<string, unknown>;
      methodId?: string;
    }) {
      const b = await createBean(app, roaster.id, opts.name);
      const bg = await createBag(app, b.id);
      if (opts.grinderTarget !== null) {
        await app.inject({
          method: 'PATCH',
          url: `/api/beans/${b.id}/recipes/${opts.methodId ?? v60.id}`,
          payload: { grinderTarget: opts.grinderTarget ?? 22 },
        });
      }
      const brew = json(
        await app.inject({
          method: 'POST',
          url: '/api/brews',
          payload: {
            bagId: bg.id,
            methodId: opts.methodId ?? v60.id,
            parameters: opts.parameters ?? { grindSize: 22, waterTemp: 94, ratio: 16 },
          },
        })
      );
      const rated = json(
        await app.inject({
          method: 'PATCH',
          url: `/api/brews/${brew.id}/rating`,
          payload: {
            ratingSliders: opts.sliders,
            ...(opts.drawdownTime ? { drawdownTime: opts.drawdownTime } : {}),
          },
        })
      );
      return { bean: b, bag: bg, brew, suggestion: rated.suggestion };
    }

    const SOUR_SHORT = { balance: 2, sweetness: 3, clarity: 7, body: 7, finish: 7 };
    const SOUR_NORMAL = { balance: 2, sweetness: 3, clarity: 7, body: 7, finish: 7 };
    const THIN_BODY = { balance: 5, sweetness: 7, clarity: 7, body: 3, finish: 7 };
    const GREAT = { balance: 5, sweetness: 8, clarity: 8, body: 7, finish: 8 };

    it('applies a grind suggestion to the bean recipe by the suggested amount', async () => {
      const { brew, suggestion } = await ratedBrew({
        name: 'Grind Apply Bean',
        sliders: SOUR_SHORT,
        drawdownTime: 120, // short -> "Grind 2 clicks finer"
        grinderTarget: 22,
      });
      expect(suggestion.primary.variable).toBe('grind');
      expect(suggestion.primary.adjustment).toEqual({ kind: 'grindClicks', delta: -2 });

      const res = json(
        await app.inject({
          method: 'POST',
          url: `/api/brews/${brew.id}/apply-suggestion`,
          payload: { applyTo: 'bag' },
        })
      );
      expect(res.applied).toBe(true);
      // 22 - 2 clicks finer = 20
      expect(res.recipe.grinderTarget).toBe(20);
    });

    it('applies a temperature suggestion, which used to be silently dropped', async () => {
      const { brew, suggestion } = await ratedBrew({
        name: 'Temp Apply Bean',
        sliders: SOUR_NORMAL,
        drawdownTime: 180, // normal -> temperature suggestion
        grinderTarget: 22,
        parameters: { grindSize: 22, waterTemp: 94, ratio: 16 },
      });
      expect(suggestion.primary.variable).toBe('temperature');
      expect(suggestion.primary.adjustment).toEqual({ kind: 'waterTemp', targetC: 96 });

      const res = json(
        await app.inject({
          method: 'POST',
          url: `/api/brews/${brew.id}/apply-suggestion`,
          payload: { applyTo: 'bag' },
        })
      );
      expect(res.applied).toBe(true);
      expect(JSON.parse(res.recipe.recipeOverrides).waterTemp).toBe(96);
    });

    it('applies a ratio suggestion, which used to be silently dropped', async () => {
      const { brew, suggestion } = await ratedBrew({
        name: 'Ratio Apply Bean',
        sliders: THIN_BODY,
        grinderTarget: 22,
        parameters: { grindSize: 22, waterTemp: 94, ratio: 16 },
      });
      expect(suggestion.primary.variable).toBe('ratio');
      expect(suggestion.primary.adjustment).toEqual({ kind: 'ratio', target: 15 });

      const res = json(
        await app.inject({
          method: 'POST',
          url: `/api/brews/${brew.id}/apply-suggestion`,
          payload: { applyTo: 'bag' },
        })
      );
      expect(res.applied).toBe(true);
      expect(JSON.parse(res.recipe.recipeOverrides).ratio).toBe(15);
    });

    it('reports applied:false for technique-only advice instead of faking success', async () => {
      const { brew, suggestion } = await ratedBrew({
        name: 'Technique Only Bean',
        sliders: GREAT,
        grinderTarget: 22,
      });
      expect(suggestion.primary.variable).toBe('none');
      expect(suggestion.primary.adjustment).toBeUndefined();

      const res = json(
        await app.inject({
          method: 'POST',
          url: `/api/brews/${brew.id}/apply-suggestion`,
          payload: { applyTo: 'bag' },
        })
      );
      expect(res.success).toBe(true);
      expect(res.applied).toBe(false);
      expect(res.reason).toBeTruthy();
    });

    it('falls back to the brewed grind when the bean has no dialled-in target', async () => {
      const { brew } = await ratedBrew({
        name: 'No Target Bean',
        sliders: SOUR_SHORT,
        drawdownTime: 120,
        grinderTarget: null, // no recipe row at all
        parameters: { grindSize: 30, waterTemp: 94 },
      });

      const res = json(
        await app.inject({
          method: 'POST',
          url: `/api/brews/${brew.id}/apply-suggestion`,
          payload: { applyTo: 'bag' },
        })
      );
      expect(res.applied).toBe(true);
      // brewed at 30, suggestion says 2 finer
      expect(res.recipe.grinderTarget).toBe(28);
    });

    it('"apply for next brew only" affects the next brew screen, then is spent', async () => {
      const { bean: b, bag: bg, brew } = await ratedBrew({
        name: 'Pending Adjust Bean',
        sliders: SOUR_SHORT,
        drawdownTime: 120,
        grinderTarget: 22,
      });

      const applied = json(
        await app.inject({
          method: 'POST',
          url: `/api/brews/${brew.id}/apply-suggestion`,
          payload: { applyTo: 'next' },
        })
      );
      expect(applied.applied).toBe(true);
      expect(applied.appliedTo).toBe('next');

      // The bean's persistent recipe must be untouched...
      const beanAfter = json(await app.inject({ method: 'GET', url: `/api/beans/${b.id}` }));
      const recipe = beanAfter.recipes.find((r: any) => r.methodId === v60.id);
      expect(recipe.grinderTarget).toBe(22);

      // ...but the next brew screen should show the adjusted grind.
      const screen = json(
        await app.inject({
          method: 'GET',
          url: `/api/brews/screen?bagId=${bg.id}&methodId=${v60.id}`,
        })
      );
      expect(screen.pendingAdjustment).toEqual({ kind: 'grindClicks', delta: -2 });
      expect(screen.scaledRecipe.grindSize).toBe(20);

      // Logging a brew spends it.
      await app.inject({
        method: 'POST',
        url: '/api/brews',
        payload: { bagId: bg.id, methodId: v60.id, parameters: { grindSize: 20 } },
      });

      const screenAfter = json(
        await app.inject({
          method: 'GET',
          url: `/api/brews/screen?bagId=${bg.id}&methodId=${v60.id}`,
        })
      );
      expect(screenAfter.pendingAdjustment).toBeNull();
      expect(screenAfter.scaledRecipe.grindSize).toBe(22);
    });
  });

  // ---------------------------------------------------------------------------
  // Brewing from frozen
  // ---------------------------------------------------------------------------
  describe('brewing from frozen', () => {
    async function frozenBag(opts: { size?: number; freeze?: number } = {}) {
      const b = await createBean(app, roaster.id, `Frozen Brew Bean ${Math.random()}`);
      await app.inject({
        method: 'PATCH',
        url: `/api/beans/${b.id}/recipes/${v60.id}`,
        payload: { grinderTarget: 25 },
      });
      const bg = await createBag(app, b.id, {
        bagSizeGrams: opts.size ?? 250,
        isAvailable: true,
      });
      await app.inject({
        method: 'POST',
        url: `/api/bags/${bg.id}/freeze`,
        payload: opts.freeze === undefined ? {} : { grams: opts.freeze },
      });
      return { bean: b, bag: bg };
    }

    it('takes the dose out of the freezer, not the tube', async () => {
      const { bag: bg } = await frozenBag({ size: 250, freeze: 200 });

      const res = await app.inject({
        method: 'POST',
        url: '/api/brews',
        payload: {
          bagId: bg.id,
          methodId: v60.id,
          parameters: { dose: 18, grindSize: 25 },
          fromFrozen: true,
        },
      });
      expect(res.statusCode).toBe(200);
      expect(json(res).brewedFromFrozen).toBe(true);

      const after = json(await app.inject({ method: 'GET', url: `/api/bags/${bg.id}` }));
      expect(after.frozenGrams).toBe(182); // 200 - 18
      expect(after.remainingGrams).toBe(50); // tube untouched
    });

    it('leaves the remaining frozen coffee paused at the same age', async () => {
      const { bag: bg } = await frozenBag({ size: 250, freeze: 200 });
      const before = json(await app.inject({ method: 'GET', url: `/api/bags/${bg.id}` }));

      await app.inject({
        method: 'POST',
        url: '/api/brews',
        payload: {
          bagId: bg.id,
          methodId: v60.id,
          parameters: { dose: 18, grindSize: 25 },
          fromFrozen: true,
        },
      });

      const after = json(await app.inject({ method: 'GET', url: `/api/bags/${bg.id}` }));
      expect(after.frozenAt).toBe(before.frozenAt);
      expect(after.pools.frozenDaysOffRoast).toBe(before.pools.frozenDaysOffRoast);
    });

    it('records the frozen age, not today\'s age', async () => {
      // Bag roasted 60 days ago but frozen since day 5.
      const b = await createBean(app, roaster.id, 'Old Frozen Bean');
      const bg = await createBag(app, b.id, { bagSizeGrams: 250, isAvailable: true });
      await prisma.bag.update({
        where: { id: bg.id },
        data: {
          roastDate: new Date(Date.now() - 60 * 24 * 60 * 60 * 1000),
          frozenAt: new Date(Date.now() - 55 * 24 * 60 * 60 * 1000),
          frozenGrams: 250,
          remainingGrams: 0,
          frozenBankedDays: 0,
          status: 'FROZEN',
          isAvailable: false,
        },
      });

      const brew = json(
        await app.inject({
          method: 'POST',
          url: '/api/brews',
          payload: {
            bagId: bg.id,
            methodId: v60.id,
            parameters: { dose: 18, grindSize: 25 },
            fromFrozen: true,
          },
        })
      );

      // Frozen at day 5 of 60, so the coffee is 5 days off roast.
      expect(brew.daysOffRoast).toBe(5);
    });

    it('refuses a dose larger than the frozen pool, and changes nothing', async () => {
      const { bag: bg } = await frozenBag({ size: 20, freeze: 20 });

      const res = await app.inject({
        method: 'POST',
        url: '/api/brews',
        payload: {
          bagId: bg.id,
          methodId: v60.id,
          parameters: { dose: 40, grindSize: 25 },
          fromFrozen: true,
        },
      });
      expect(res.statusCode).toBe(409);
      expect(json(res).message).toMatch(/only 20g is frozen/i);

      // Nothing deducted, no brew logged.
      const after = json(await app.inject({ method: 'GET', url: `/api/bags/${bg.id}` }));
      expect(after.frozenGrams).toBe(20);
      const brews = json(await app.inject({ method: 'GET', url: `/api/brews?bagId=${bg.id}` }));
      expect(brews).toHaveLength(0);
    });

    it('requires a dose when the bag tracks grams, so it knows how much to take out', async () => {
      const { bag: bg } = await frozenBag({ size: 250, freeze: 100 });
      const res = await app.inject({
        method: 'POST',
        url: '/api/brews',
        payload: { bagId: bg.id, methodId: v60.id, fromFrozen: true },
      });
      expect(res.statusCode).toBe(400);
      expect(json(res).message).toMatch(/dose is required/i);
    });

    it('refuses when nothing is frozen', async () => {
      const b = await createBean(app, roaster.id, 'Not Frozen Bean');
      const bg = await createBag(app, b.id, { bagSizeGrams: 250, isAvailable: true });

      const res = await app.inject({
        method: 'POST',
        url: '/api/brews',
        payload: {
          bagId: bg.id,
          methodId: v60.id,
          parameters: { dose: 18 },
          fromFrozen: true,
        },
      });
      expect(res.statusCode).toBe(409);
      expect(json(res).message).toMatch(/nothing frozen/i);
    });

    it('finishes the bag when the last frozen gram is brewed', async () => {
      const { bag: bg } = await frozenBag({ size: 18, freeze: 18 });

      await app.inject({
        method: 'POST',
        url: '/api/brews',
        payload: {
          bagId: bg.id,
          methodId: v60.id,
          parameters: { dose: 18, grindSize: 25 },
          fromFrozen: true,
        },
      });

      const after = json(await app.inject({ method: 'GET', url: `/api/bags/${bg.id}` }));
      expect(after.frozenGrams).toBe(0);
      expect(after.status).toBe('FINISHED');
      expect(after.frozenAt).toBeNull();
    });

    it('an ordinary brew still comes out of the tube', async () => {
      const { bag: bg } = await frozenBag({ size: 250, freeze: 100 });

      await app.inject({
        method: 'POST',
        url: '/api/brews',
        payload: {
          bagId: bg.id,
          methodId: v60.id,
          parameters: { dose: 18, grindSize: 25 },
        },
      });

      const after = json(await app.inject({ method: 'GET', url: `/api/bags/${bg.id}` }));
      expect(after.remainingGrams).toBe(132); // 150 - 18
      expect(after.frozenGrams).toBe(100); // freezer untouched
    });

    it('brews from frozen on a bag with no gram tracking', async () => {
      // The situation on the real device: a bag frozen before gram tracking
      // existed. It must still be brewable from frozen rather than forcing a
      // full thaw, which would restart the clock on the whole bag.
      const b = await createBean(app, roaster.id, 'Untracked Frozen Bean');
      await app.inject({
        method: 'PATCH',
        url: `/api/beans/${b.id}/recipes/${v60.id}`,
        payload: { grinderTarget: 41 },
      });
      const bg = await createBag(app, b.id); // no bagSizeGrams
      await app.inject({ method: 'POST', url: `/api/bags/${bg.id}/freeze`, payload: {} });

      const before = json(await app.inject({ method: 'GET', url: `/api/bags/${bg.id}` }));
      expect(before.pools.tracksGrams).toBe(false);

      const res = await app.inject({
        method: 'POST',
        url: '/api/brews',
        payload: {
          bagId: bg.id,
          methodId: v60.id,
          parameters: { dose: 15, grindSize: 41 },
          fromFrozen: true,
        },
      });
      expect(res.statusCode).toBe(200);
      expect(json(res).brewedFromFrozen).toBe(true);

      // Nothing to decrement, and the bag stays frozen with its clock paused.
      const after = json(await app.inject({ method: 'GET', url: `/api/bags/${bg.id}` }));
      expect(after.status).toBe('FROZEN');
      expect(after.frozenAt).toBe(before.frozenAt);
      expect(after.pools.frozenDaysOffRoast).toBe(before.pools.frozenDaysOffRoast);
    });

    it('does not require a dose when there are no grams to deduct', async () => {
      const b = await createBean(app, roaster.id, 'Untracked No Dose Bean');
      const bg = await createBag(app, b.id);
      await app.inject({ method: 'POST', url: `/api/bags/${bg.id}/freeze`, payload: {} });

      const res = await app.inject({
        method: 'POST',
        url: '/api/brews',
        payload: { bagId: bg.id, methodId: v60.id, fromFrozen: true },
      });
      expect(res.statusCode).toBe(200);
      expect(json(res).brewedFromFrozen).toBe(true);
    });

    it('the brew screen reports which pool it will draw from', async () => {
      const { bag: bg } = await frozenBag({ size: 250, freeze: 200 });

      const ambient = json(
        await app.inject({
          method: 'GET',
          url: `/api/brews/screen?bagId=${bg.id}&methodId=${v60.id}`,
        })
      );
      expect(ambient.source).toBe('ambient');
      expect(ambient.availableGrams).toBe(50);

      const frozen = json(
        await app.inject({
          method: 'GET',
          url: `/api/brews/screen?bagId=${bg.id}&methodId=${v60.id}&fromFrozen=1`,
        })
      );
      expect(frozen.source).toBe('frozen');
      expect(frozen.availableGrams).toBe(200);
    });
  });

  // ---------------------------------------------------------------------------
  // DELETE /api/brews/:id
  // ---------------------------------------------------------------------------
  describe('DELETE /api/brews/:id', () => {
    it('deletes a brew', async () => {
      const brew = json(
        await app.inject({
          method: 'POST',
          url: '/api/brews',
          payload: { bagId: bag.id, methodId: v60.id },
        })
      );

      const res = await app.inject({ method: 'DELETE', url: `/api/brews/${brew.id}` });
      expect(res.statusCode).toBe(200);
      expect(json(res).success).toBe(true);

      const getRes = await app.inject({ method: 'GET', url: `/api/brews/${brew.id}` });
      expect(getRes.statusCode).toBe(404);
    });

    it('returns 404 for non-existent brew', async () => {
      const res = await app.inject({
        method: 'DELETE',
        url: '/api/brews/00000000-0000-0000-0000-000000000000',
      });
      expect(res.statusCode).toBe(404);
    });
  });
});
