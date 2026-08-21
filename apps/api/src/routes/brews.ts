import { FastifyInstance } from 'fastify';
import { prisma } from '../db/client.js';
import {
  BrewLogCreateSchema,
  BrewLogRatingSchema,
  computeSmartScore,
  ambientDaysOffRoast,
  frozenDaysOffRoast,
  consumeFrozen,
  describeBagPools,
  type FreezeOutcome,
} from '@kissa/shared';
import type { SuggestionAdjustment } from '@kissa/shared';
import { generateSuggestion } from '../recommendation/engine.js';
import { toFreezeState, toBagUpdate } from './bags.js';

/** Keep a computed recipe value inside the range the schemas accept. */
function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export async function brewsRoutes(server: FastifyInstance) {
  // GET /api/brews
  server.get('/brews', async (request) => {
    const { bagId } = request.query as { bagId?: string };

    const where = bagId ? { bagId } : {};

    return prisma.brewLog.findMany({
      where,
      include: {
        bag: {
          include: {
            bean: {
              include: { roaster: true },
            },
          },
        },
        method: true,
      },
      orderBy: { brewedAt: 'desc' },
    });
  });

  // GET /api/brews/screen (for brew screen data)
  server.get('/brews/screen', async (request, reply) => {
    const { bagId, methodId, fromFrozen } = request.query as {
      bagId: string;
      methodId: string;
      fromFrozen?: string;
    };
    const brewingFromFrozen = fromFrozen === 'true' || fromFrozen === '1';

    if (!bagId || !methodId) {
      return reply.status(400).send({
        error: 'ValidationError',
        message: 'bagId and methodId are required',
      });
    }

    const [bag, method, grinder, settings] = await Promise.all([
      prisma.bag.findUnique({
        where: { id: bagId },
        include: {
          bean: {
            include: { 
              roaster: true,
              recipes: {
                where: { methodId }
              }
            },
          },
        },
      }),
      prisma.method.findUnique({ where: { id: methodId } }),
      prisma.grinderState.findFirst(),
      prisma.settings.findFirst(),
    ]);

    if (!bag || !method) {
      return reply.status(404).send({
        error: 'NotFound',
        message: 'Bag or method not found',
      });
    }

    const recipeRecord = bag.bean.recipes[0] || null;
    const defaultParams = method.defaultParams ? JSON.parse(method.defaultParams) : {};
    const steps = method.steps ? JSON.parse(method.steps) : [];
    const scalingRules = method.scalingRules ? JSON.parse(method.scalingRules) : { scalesPours: true, scalesDose: true, scalesWater: true };
    
    // Merge recipe overrides from bean-level recipe
    const recipeOverrides = recipeRecord?.recipeOverrides ? 
      (typeof recipeRecord.recipeOverrides === 'string' ? JSON.parse(recipeRecord.recipeOverrides) : recipeRecord.recipeOverrides) : {};
    
    const recipe = {
      ...defaultParams,
      ...recipeOverrides,
    };

    // A one-shot adjustment accepted via "Apply for next brew only" layers on
    // top of the bean's recipe for exactly this brew. POST /api/brews clears it.
    let pendingAdjustment: SuggestionAdjustment | null = null;
    let pendingGrindDelta = 0;
    if (recipeRecord?.pendingAdjustment) {
      try {
        pendingAdjustment = JSON.parse(recipeRecord.pendingAdjustment);
      } catch {
        pendingAdjustment = null;
      }
      if (pendingAdjustment) {
        switch (pendingAdjustment.kind) {
          case 'grindClicks':
            pendingGrindDelta = pendingAdjustment.delta;
            break;
          case 'waterTemp':
            recipe.waterTemp = clamp(pendingAdjustment.targetC, 80, 100);
            break;
          case 'ratio':
            recipe.ratio = pendingAdjustment.target;
            break;
        }
      }
    }

    // Calculate scaled recipe
    const defaultServings = settings?.defaultServings || 2;
    const defaultGramsPerServing = recipe.dose || settings?.gramsPerServing || 15;
    const dose = defaultServings * defaultGramsPerServing;
    
    // Use recipe ratio if water scaling is enabled, otherwise calculate it if water/dose provided
    let ratio = recipe.ratio;
    let water = undefined;
    
    if (scalingRules.scalesWater) {
      // If the recipe overrides explicitly specify a water amount, derive ratio from water/dose.
      // This takes priority over the method's default ratio since the user set an exact water value.
      if (recipeOverrides.water && recipe.dose) {
        ratio = recipeOverrides.water / recipe.dose;
      }
      ratio = ratio || 16;
      water = dose * ratio;
    } else {
      ratio = undefined;
      water = undefined;
    }

    const pools = describeBagPools(toFreezeState(bag));

    return {
      bag,
      method: {
        ...method,
        scalingRules,
        defaultParams,
        steps,
      },
      recipe: recipeRecord,
      currentGrinderSetting: grinder?.currentSetting || 20,
      pendingAdjustment,
      pools,
      // Which pool this brew will draw from, how old that coffee is, and how
      // much of it there is — so the screen can cap the dose rather than let a
      // brew be rejected after the user has already ground the coffee.
      source: brewingFromFrozen ? 'frozen' : 'ambient',
      sourceDaysOffRoast: brewingFromFrozen
        ? pools.frozenDaysOffRoast
        : pools.ambientDaysOffRoast,
      availableGrams: brewingFromFrozen ? pools.frozenGrams : pools.ambientGrams,
      scaledRecipe: {
        dose,
        water,
        ratio,
        gramsPerServing: defaultGramsPerServing,
        grindSize: clamp(
          (recipeRecord?.grinderTarget || recipe.grindSize || 20) + pendingGrindDelta,
          1,
          99
        ),
        waterTemp: recipe.waterTemp,
        steps: steps.map((step: { waterRatio?: number; [key: string]: unknown }) => ({
          ...step,
          waterAmount: step.waterRatio && ratio ? (step.waterRatio / ratio) * (water || 0) : undefined,
        })),
      },
    };
  });

  // GET /api/brews/:id
  server.get('/brews/:id', async (request, reply) => {
    const { id } = request.params as { id: string };

    const brew = await prisma.brewLog.findUnique({
      where: { id },
      include: {
        bag: {
          include: {
            bean: {
              include: { roaster: true },
            },
          },
        },
        method: true,
      },
    });

    if (!brew) {
      return reply.status(404).send({
        error: 'NotFound',
        message: 'Brew not found',
      });
    }

    return brew;
  });

  // POST /api/brews
  server.post('/brews', async (request, reply) => {
    const body = BrewLogCreateSchema.safeParse(request.body);

    if (!body.success) {
      return reply.status(400).send({
        error: 'ValidationError',
        message: body.error.message,
      });
    }

    const { parameters, fromFrozen, ...rest } = body.data;

    // Resolve the bag first: brewing from frozen can be refused, and nothing
    // should be written (grinder moved, grams deducted) if it is going to be.
    const bag = await prisma.bag.findUnique({ where: { id: rest.bagId } });
    if (!bag) {
      return reply.status(404).send({ error: 'NotFound', message: 'Bag not found' });
    }

    // Brewing from frozen takes the dose out of the freezer and leaves the rest
    // of the frozen pool paused at the same instant.
    let frozenOutcome: FreezeOutcome | null = null;
    if (fromFrozen) {
      const state = toFreezeState(bag);
      const dose = parameters?.dose;
      // A dose is only needed when there are grams to take it out of. A bag
      // without gram tracking can still be brewed from frozen; there is simply
      // nothing to decrement.
      if (!dose && describeBagPools(state).tracksGrams) {
        return reply.status(400).send({
          error: 'ValidationError',
          message: 'A dose is required when brewing from frozen, so it can be taken out of the freezer.',
        });
      }
      frozenOutcome = consumeFrozen(state, { grams: dose ?? 0 });
      if (!frozenOutcome.ok) {
        return reply.status(409).send({ error: 'InvalidTransition', message: frozenOutcome.error });
      }
    }

    // Update grinder setting to match the recipe's grind size
    if (parameters?.grindSize) {
      let grinder = await prisma.grinderState.findFirst();
      if (grinder) {
        await prisma.grinderState.update({
          where: { id: grinder.id },
          data: { currentSetting: parameters.grindSize },
        });
      } else {
        await prisma.grinderState.create({
          data: {
            id: 'default',
            grinderModel: 'Comandante C40',
            currentSetting: parameters.grindSize,
          },
        });
      }
    }

    // Effective days off roast for the coffee actually brewed, from whichever
    // pool it came out of. Recorded now because it can only be computed
    // correctly at brew time — see the backfill note in maintenance/backfill.ts.
    let daysOffRoast: number | null = null;

    if (frozenOutcome?.ok) {
      // Age of the coffee in the freezer, which is paused, not today's age.
      daysOffRoast = frozenDaysOffRoast(toFreezeState(bag));
      await prisma.bag.update({
        where: { id: rest.bagId },
        data: toBagUpdate(frozenOutcome.state),
      });
    } else {
      // Deduct the dose from the tube if this bag tracks grams.
      if (parameters?.dose && bag.remainingGrams !== null && bag.remainingGrams !== undefined) {
        const newRemaining = Math.max(0, bag.remainingGrams - Math.round(parameters.dose));
        await prisma.bag.update({
          where: { id: rest.bagId },
          data: { remainingGrams: newRemaining },
        });
      }
      daysOffRoast = ambientDaysOffRoast(toFreezeState(bag));
    }

    // A one-shot adjustment is spent as soon as the brew it was meant for is
    // logged, so it never silently affects a second brew.
    if (bag) {
      await prisma.beanMethodRecipe.updateMany({
        where: { beanId: bag.beanId, methodId: rest.methodId, pendingAdjustment: { not: null } },
        data: { pendingAdjustment: null },
      });
    }

    const brew = await prisma.brewLog.create({
      data: {
        ...rest,
        parameters: parameters ? JSON.stringify(parameters) : null,
        daysOffRoast,
        brewedFromFrozen: !!fromFrozen,
      },
      include: {
        bag: {
          include: {
            bean: {
              include: { roaster: true },
            },
          },
        },
        method: true,
      },
    });

    return brew;
  });

  // PATCH /api/brews/:id
  server.patch('/brews/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = BrewLogCreateSchema.partial().safeParse(request.body);

    if (!body.success) {
      return reply.status(400).send({
        error: 'ValidationError',
        message: body.error.message,
      });
    }

    const { parameters, ...rest } = body.data;

    try {
      const brew = await prisma.brewLog.update({
        where: { id },
        data: {
          ...rest,
          ...(parameters && { parameters: JSON.stringify(parameters) }),
        },
      });

      return brew;
    } catch {
      return reply.status(404).send({
        error: 'NotFound',
        message: 'Brew not found',
      });
    }
  });

  // PATCH /api/brews/:id/rating
  server.patch('/brews/:id/rating', async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = BrewLogRatingSchema.safeParse(request.body);

    if (!body.success) {
      return reply.status(400).send({
        error: 'ValidationError',
        message: body.error.message,
      });
    }

    // Get the brew with previous brews for context
    const brew = await prisma.brewLog.findUnique({
      where: { id },
      include: {
        method: true,
        bag: {
          include: {
            brewLogs: {
              where: { id: { not: id } },
              orderBy: { brewedAt: 'desc' },
              take: 5,
            },
          },
        },
      },
    });

    if (!brew) {
      return reply.status(404).send({
        error: 'NotFound',
        message: 'Brew not found',
      });
    }

    // Calculate score
    const computedScore = computeSmartScore(body.data.ratingSliders);

    // Generate suggestion
    const suggestion = generateSuggestion({
      method: brew.method.name as 'v60' | 'moka',
      sliders: body.data.ratingSliders,
      drawdownTime: body.data.drawdownTime,
      parameters: brew.parameters ? JSON.parse(brew.parameters) : {},
      previousBrews: brew.bag.brewLogs.map((b) => ({
        ...b,
        ratingSliders: b.ratingSliders ? JSON.parse(b.ratingSliders) : null,
        parameters: b.parameters ? JSON.parse(b.parameters) : null,
      })),
    });

    // Update the brew
    const updatedBrew = await prisma.brewLog.update({
      where: { id },
      data: {
        ratingSliders: JSON.stringify(body.data.ratingSliders),
        drawdownTime: body.data.drawdownTime,
        tastingNotesActual: body.data.tastingNotesActual
          ? JSON.stringify(body.data.tastingNotesActual)
          : null,
        notes: body.data.notes,
        computedScore,
        suggestionShown: JSON.stringify(suggestion),
      },
    });

    return {
      brew: updatedBrew,
      computedScore,
      suggestion,
    };
  });

  // POST /api/brews/:id/apply-suggestion
  server.post('/brews/:id/apply-suggestion', async (request, reply) => {
    const { id } = request.params as { id: string };
    const { applyTo } = request.body as { applyTo?: 'bag' | 'next' };

    if (applyTo !== 'bag' && applyTo !== 'next') {
      return reply.status(400).send({
        error: 'ValidationError',
        message: "applyTo must be 'bag' or 'next'",
      });
    }

    const brew = await prisma.brewLog.findUnique({
      where: { id },
      include: {
        method: true,
        bag: { include: { bean: true } },
      },
    });

    if (!brew || !brew.suggestionShown) {
      return reply.status(404).send({
        error: 'NotFound',
        message: 'Brew or suggestion not found',
      });
    }

    // Mark suggestion as accepted
    await prisma.brewLog.update({
      where: { id },
      data: { suggestionAccepted: true },
    });

    const suggestion = JSON.parse(brew.suggestionShown);
    const adjustment: SuggestionAdjustment | undefined = suggestion.primary?.adjustment;

    // Technique advice ("remove from heat earlier", "keep current settings")
    // has nothing to store. Say so rather than reporting a successful apply.
    if (!adjustment) {
      return {
        success: true,
        applied: false,
        appliedTo: applyTo,
        reason:
          'This suggestion is a technique change, so there is nothing to save on the recipe.',
      };
    }

    if (applyTo === 'next') {
      // One-shot: consumed by the next brew of this bean+method.
      const recipe = await prisma.beanMethodRecipe.upsert({
        where: {
          beanId_methodId: { beanId: brew.bag.beanId, methodId: brew.methodId },
        },
        update: { pendingAdjustment: JSON.stringify(adjustment) },
        create: {
          beanId: brew.bag.beanId,
          methodId: brew.methodId,
          pendingAdjustment: JSON.stringify(adjustment),
        },
      });

      return { success: true, applied: true, appliedTo: 'next', adjustment, recipe };
    }

    // applyTo === 'bag': fold the change into the bean's persistent recipe.
    const brewParams = brew.parameters ? JSON.parse(brew.parameters) : {};
    const existing = await prisma.beanMethodRecipe.findUnique({
      where: {
        beanId_methodId: { beanId: brew.bag.beanId, methodId: brew.methodId },
      },
    });

    const overrides: Record<string, unknown> = existing?.recipeOverrides
      ? JSON.parse(existing.recipeOverrides)
      : {};
    let grinderTarget = existing?.grinderTarget ?? null;

    switch (adjustment.kind) {
      case 'grindClicks': {
        // Fall back to the grind actually used for this brew when the bean has
        // no dialled-in target yet, so accepting a suggestion on a fresh bean
        // stores something instead of silently doing nothing.
        const base = grinderTarget ?? brewParams.grindSize ?? null;
        if (base === null) {
          return {
            success: true,
            applied: false,
            appliedTo: 'bag',
            reason:
              'No grinder setting is recorded for this bean and method yet, so there is no baseline to adjust.',
          };
        }
        grinderTarget = clamp(base + adjustment.delta, 1, 99);
        break;
      }
      case 'waterTemp':
        // BrewParametersSchema only accepts 80-100°C.
        overrides.waterTemp = clamp(adjustment.targetC, 80, 100);
        break;
      case 'ratio':
        overrides.ratio = adjustment.target;
        break;
    }

    const recipe = await prisma.beanMethodRecipe.upsert({
      where: {
        beanId_methodId: { beanId: brew.bag.beanId, methodId: brew.methodId },
      },
      update: {
        grinderTarget,
        recipeOverrides: JSON.stringify(overrides),
      },
      create: {
        beanId: brew.bag.beanId,
        methodId: brew.methodId,
        grinderTarget,
        recipeOverrides: JSON.stringify(overrides),
      },
    });

    return { success: true, applied: true, appliedTo: 'bag', adjustment, recipe };
  });

  // DELETE /api/brews/:id
  server.delete('/brews/:id', async (request, reply) => {
    const { id } = request.params as { id: string };

    try {
      await prisma.brewLog.delete({ where: { id } });
      return { success: true };
    } catch {
      return reply.status(404).send({
        error: 'NotFound',
        message: 'Brew not found',
      });
    }
  });
}
