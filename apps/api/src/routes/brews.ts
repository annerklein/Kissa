import { FastifyInstance } from 'fastify';
import { prisma } from '../db/client.js';
import {
  BrewLogCreateSchema,
  BrewLogRatingSchema,
  computeSmartScore,
  ambientDaysOffRoast,
  frozenDaysOffRoast,
  describeBagPools,
} from '@kissa/shared';
import type { SuggestionAdjustment } from '@kissa/shared';
import { generateSuggestion } from '../recommendation/engine.js';
import { toFreezeState, toBagUpdate } from './bags.js';
import { writeTransaction } from '../db/write.js';
import { deductDose, restoreDose, InventoryConflict } from './brew-inventory.js';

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
    let pendingRatio: number | undefined;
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
            pendingRatio = pendingAdjustment.target;
            break;
        }
      }
    }

    // Calculate scaled recipe
    const defaultServings = settings?.defaultServings || 2;
    const defaultGramsPerServing = recipeOverrides.dose ?? settings?.gramsPerServing ?? recipe.dose ?? 15;
    const dose = defaultServings * defaultGramsPerServing;
    
    // Use recipe ratio if water scaling is enabled, otherwise calculate it if water/dose provided
    let ratio = recipe.ratio;
    let water = undefined;
    
    if (scalingRules.scalesWater) {
      // If the recipe overrides explicitly specify a water amount, derive ratio from water/dose.
      // This takes priority over the method's default ratio since the user set an exact water value.
      if (recipeOverrides.water && defaultGramsPerServing) {
        ratio = recipeOverrides.water / defaultGramsPerServing;
      }
      ratio = pendingRatio ?? ratio ?? 16;
      water = dose * ratio;
    } else {
      ratio = undefined;
      water = undefined;
    }

    const pools = describeBagPools(toFreezeState(bag));
    const pourTotal = steps.reduce((sum: number, step: { waterRatio?: number }) => sum + (step.waterRatio ?? 0), 0);

    return {
      bag,
      method: {
        ...method,
        scalingRules,
        defaultParams,
        steps,
      },
      recipe: recipeRecord,
      currentGrinderSetting: grinder?.currentSetting ?? 20,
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
        servings: defaultServings,
        extractionTime: recipe.extractionTime,
        steepTime: recipe.steepTime,
        gramsPerServing: defaultGramsPerServing,
        grindSize: clamp(
          (recipeRecord?.grinderTarget || recipe.grindSize || 20) + pendingGrindDelta,
          1,
          99
        ),
        waterTemp: recipe.waterTemp,
        steps: steps.map((step: { waterRatio?: number; [key: string]: unknown }) => ({
          ...step,
          waterAmount: step.waterRatio && pourTotal && water ? (step.waterRatio / pourTotal) * water : undefined,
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

    const { parameters, fromFrozen, clientBrewId, ...rest } = body.data;

    try {
      const brew = await writeTransaction(async (tx) => {
        if (clientBrewId) {
          const existing = await tx.brewLog.findUnique({ where: { id: clientBrewId } });
          if (existing) return existing;
        }
        const bag = await tx.bag.findUnique({ where: { id: rest.bagId } });
        const method = await tx.method.findUnique({ where: { id: rest.methodId } });
        if (!bag || !method) return null;

        if (fromFrozen && !parameters?.dose && describeBagPools(toFreezeState(bag)).tracksGrams) {
          return { missingDose: true } as const;
        }
        const state = toFreezeState(bag);
        const deduction = deductDose(state, parameters?.dose, !!fromFrozen);
        if (deduction.grams) {
          await tx.bag.update({ where: { id: bag.id }, data: toBagUpdate(deduction.state) });
        }
        if (parameters?.grindSize) {
          const grinder = await tx.grinderState.findFirst();
          if (grinder) {
            await tx.grinderState.update({
              where: { id: grinder.id }, data: { currentSetting: parameters.grindSize },
            });
          } else {
            await tx.grinderState.create({
              data: { id: 'default', currentSetting: parameters.grindSize },
            });
          }
        }
        await tx.beanMethodRecipe.updateMany({
          where: { beanId: bag.beanId, methodId: method.id, pendingAdjustment: { not: null } },
          data: { pendingAdjustment: null },
        });
        return tx.brewLog.create({
          data: {
            ...rest,
            id: clientBrewId,
            parameters: parameters ? JSON.stringify(parameters) : null,
            daysOffRoast: fromFrozen ? frozenDaysOffRoast(state) : ambientDaysOffRoast(state),
            brewedFromFrozen: !!fromFrozen,
            inventoryGrams: deduction.grams,
          },
          include: { bag: { include: { bean: { include: { roaster: true } } } }, method: true },
        });
      });
      if (brew && 'missingDose' in brew) {
        return reply.code(400).send({ error: 'ValidationError', message: 'A dose is required when brewing from tracked frozen stock.' });
      }
      return brew ?? reply.code(404).send({ error: 'NotFound', message: 'Bag or method not found' });
    } catch (error) {
      if (!(error instanceof InventoryConflict)) throw error;
      return reply.code(409).send({ error: 'InvalidTransition', message: error.message });
    }
  });

  // PATCH /api/brews/:id
  server.patch('/brews/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = BrewLogCreateSchema.omit({ clientBrewId: true }).partial().safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'ValidationError', message: parsed.error.message });
    }

    try {
      const updated = await writeTransaction(async (tx) => {
        const brew = await tx.brewLog.findUnique({ where: { id }, include: { bag: true } });
        if (!brew) return null;
        const { parameters, fromFrozen, ...changes } = parsed.data;
        const oldParams = brew.parameters ? JSON.parse(brew.parameters) : {};
        const newParams = { ...oldParams, ...parameters };
        const frozen = fromFrozen ?? brew.brewedFromFrozen;
        const bagId = changes.bagId ?? brew.bagId;
        const sourceChanged = bagId !== brew.bagId || frozen !== brew.brewedFromFrozen;
        let inventoryGrams = brew.inventoryGrams;
        let daysOffRoast = changes.daysOffRoast === undefined ? brew.daysOffRoast : changes.daysOffRoast;
        // Historical rows do not record how much was actually deducted.
        if (inventoryGrams !== null && (sourceChanged || newParams.dose !== oldParams.dose)) {
          const restored = restoreDose(brew.bag, brew);
          if (bagId !== brew.bagId && inventoryGrams) {
            await tx.bag.update({ where: { id: brew.bagId }, data: toBagUpdate(restored) });
          }
          const target = bagId === brew.bagId
            ? brew.bag
            : await tx.bag.findUnique({ where: { id: bagId } });
          if (!target) throw new InventoryConflict('The selected bag no longer exists.');
          const state = bagId === brew.bagId ? restored : toFreezeState(target);
          const deduction = deductDose(state, newParams.dose, frozen);
          inventoryGrams = deduction.grams;
          if (sourceChanged) {
            daysOffRoast = frozen ? frozenDaysOffRoast(state) : ambientDaysOffRoast(state);
          }
          await tx.bag.update({ where: { id: bagId }, data: toBagUpdate(deduction.state) });
        }
        if (changes.methodId && !await tx.method.findUnique({ where: { id: changes.methodId } })) {
          throw new InventoryConflict('The selected method no longer exists.');
        }
        return tx.brewLog.update({
          where: { id },
          data: {
            ...changes, brewedFromFrozen: frozen, inventoryGrams, daysOffRoast,
            ...(parameters && { parameters: JSON.stringify(newParams) }),
          },
        });
      });
      return updated ?? reply.code(404).send({ error: 'NotFound', message: 'Brew not found' });
    } catch (error) {
      if (!(error instanceof InventoryConflict)) throw error;
      return reply.code(409).send({ error: 'InvalidTransition', message: error.message });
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
        suggestionAccepted: null,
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

    return writeTransaction(async (tx) => {
      const brew = await tx.brewLog.findUnique({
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
        const recipe = await tx.beanMethodRecipe.upsert({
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

        await tx.brewLog.update({ where: { id }, data: { suggestionAccepted: true } });
        return { success: true, applied: true, appliedTo: 'next', adjustment, recipe };
      }

      // applyTo === 'bag': fold the change into the bean's persistent recipe.
      const brewParams = brew.parameters ? JSON.parse(brew.parameters) : {};
      const existing = await tx.beanMethodRecipe.findUnique({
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
          delete overrides.water;
          overrides.ratio = adjustment.target;
          break;
      }

      const recipe = await tx.beanMethodRecipe.upsert({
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

      await tx.brewLog.update({ where: { id }, data: { suggestionAccepted: true } });
      return { success: true, applied: true, appliedTo: 'bag', adjustment, recipe };
    });
  });

  // DELETE /api/brews/:id
  server.delete('/brews/:id', async (request, reply) => {
    const { id } = request.params as { id: string };

    const deleted = await writeTransaction(async (tx) => {
      const brew = await tx.brewLog.findUnique({ where: { id }, include: { bag: true } });
      if (!brew) return false;
      if (brew.inventoryGrams) {
        await tx.bag.update({
          where: { id: brew.bagId }, data: toBagUpdate(restoreDose(brew.bag, brew)),
        });
      }
      await tx.brewLog.delete({ where: { id } });
      return true;
    });
    return deleted
      ? { success: true }
      : reply.code(404).send({ error: 'NotFound', message: 'Brew not found' });
  });
}
