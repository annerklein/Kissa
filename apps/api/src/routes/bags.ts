import { writeTransaction } from '../db/write.js';
import { FastifyInstance, FastifyReply } from 'fastify';
import type { Bag } from '@prisma/client';
import { prisma } from '../db/client.js';
import {
  BagUpdateSchema,
  computeGrinderDelta,
  freezeBag,
  thawBag,
  describeBagPools,
  deriveStatus,
  type BagFreezeState,
  type BagLifecycleStatus,
  type FreezeOutcome,
} from '@kissa/shared';

/** Bag columns the freeze/thaw rules operate on. */
export function toFreezeState(bag: Bag): BagFreezeState {
  return {
    roastDate: bag.roastDate,
    remainingGrams: bag.remainingGrams,
    frozenGrams: bag.frozenGrams,
    frozenAt: bag.frozenAt,
    totalFrozenDays: bag.totalFrozenDays,
    frozenBankedDays: bag.frozenBankedDays,
    bagSizeGrams: bag.bagSizeGrams,
    status: bag.status as BagLifecycleStatus,
  };
}

/**
 * Columns to write back after a lifecycle operation.
 *
 * `isAvailable` tracks the ambient rotation: a bag is in rotation when there is
 * coffee in the tube. A bag with only a frozen portion left drops out of the
 * rotation and shows up in the freezer section instead.
 */
export function toBagUpdate(state: BagFreezeState) {
  const status = deriveStatus(state);
  return {
    remainingGrams: state.remainingGrams,
    frozenGrams: state.frozenGrams,
    frozenAt: state.frozenAt as Date | null,
    totalFrozenDays: Math.round(state.totalFrozenDays),
    frozenBankedDays: state.frozenBankedDays,
    status,
    isAvailable: status === 'OPEN',
  };
}

/** Attach the derived two-pool view that the UI renders. */
function withPools(bag: Bag) {
  return { ...bag, pools: describeBagPools(toFreezeState(bag)) };
}

export async function bagsRoutes(server: FastifyInstance) {
  // GET /api/bags
  server.get('/bags', async () => {
    const bags = await prisma.bag.findMany({
      include: {
        bean: {
          include: {
            roaster: true,
            recipes: true,
          },
        },
      },
      orderBy: { roastDate: 'desc' },
    });
    return bags.map((bag) => withPools(bag as Bag & Record<string, unknown>));
  });

  // GET /api/available-beans
  server.get('/available-beans', async (request) => {
    const { methodId } = request.query as { methodId?: string };

    // Get current grinder state
    let grinder = await prisma.grinderState.findFirst();
    if (!grinder) {
      grinder = await prisma.grinderState.create({
        data: { id: 'default', grinderModel: 'Comandante C40', currentSetting: 20 },
      });
    }

    // Get default method if not specified
    let selectedMethodId = methodId;
    if (!selectedMethodId) {
      const defaultMethod = await prisma.method.findFirst({
        where: { name: 'v60' },
      });
      selectedMethodId = defaultMethod?.id;
    }

    const include = {
      bean: {
        include: {
          roaster: true,
          recipes: true,
        },
      },
      brewLogs: {
        orderBy: { brewedAt: 'desc' as const },
        take: 1,
      },
    };

    // The ambient rotation: bags with coffee in the tube.
    const bags = await prisma.bag.findMany({
      where: { isAvailable: true, status: 'OPEN' },
      include,
      orderBy: { roastDate: 'desc' },
    });

    // The freezer: anything holding frozen coffee, whether the whole bag is
    // frozen or only a portion. A partially frozen bag deliberately appears in
    // both lists — there really is coffee in the tube and coffee in the freezer.
    const frozenBagsRaw = await prisma.bag.findMany({
      where: {
        OR: [{ status: 'FROZEN' }, { frozenGrams: { gt: 0 } }],
        NOT: { status: 'FINISHED' },
      },
      include,
      orderBy: { roastDate: 'desc' },
    });

    const grinderDeltaFor = (recipes: Array<{ methodId: string; grinderTarget: number | null; pendingAdjustment: string | null }>) => {
      const recipe = recipes.find((r) => r.methodId === selectedMethodId);
      if (recipe?.grinderTarget === null || recipe?.grinderTarget === undefined) return undefined;
      let target = recipe.grinderTarget;
      if (recipe.pendingAdjustment) {
        try {
          const adjustment = JSON.parse(recipe.pendingAdjustment);
          if (adjustment.kind === 'grindClicks') {
            target = Math.max(1, Math.min(99, target + adjustment.delta));
          }
        } catch {
          // Match the brew screen's fallback to the saved recipe.
        }
      }
      return computeGrinderDelta(grinder!.currentSetting, target);
    };

    const bagsWithDelta = bags
      .filter((bag) => bag.bean.recipes.some((r) => r.methodId === selectedMethodId))
      .map((bag) => {
        const lastBrew = bag.brewLogs[0];
        return {
          ...withPools(bag as Bag & Record<string, unknown>),
          lastBrew: lastBrew
            ? { brewedAt: lastBrew.brewedAt, computedScore: lastBrew.computedScore }
            : undefined,
          grinderDelta: grinderDeltaFor(bag.bean.recipes),
        };
      });

    // Frozen bags now carry a recipe and grinder delta too, because they can be
    // brewed straight from frozen. hasRecipeForMethod tells the UI whether that
    // is possible for the currently selected method.
    const frozenBags = frozenBagsRaw.map((bag) => {
      const lastBrew = bag.brewLogs[0];
      return {
        ...withPools(bag as Bag & Record<string, unknown>),
        lastBrew: lastBrew
          ? { brewedAt: lastBrew.brewedAt, computedScore: lastBrew.computedScore }
          : undefined,
        grinderDelta: grinderDeltaFor(bag.bean.recipes),
        hasRecipeForMethod: bag.bean.recipes.some((r) => r.methodId === selectedMethodId),
      };
    });

    return {
      bags: bagsWithDelta,
      frozenBags,
      currentGrinderSetting: grinder.currentSetting,
      selectedMethodId,
    };
  });

  // GET /api/bags/:id
  server.get('/bags/:id', async (request, reply) => {
    const { id } = request.params as { id: string };

    const bag = await prisma.bag.findUnique({
      where: { id },
      include: {
        bean: {
          include: {
            roaster: true,
            recipes: true,
          },
        },
        brewLogs: {
          orderBy: { brewedAt: 'desc' },
        },
      },
    });

    if (!bag) {
      return reply.status(404).send({
        error: 'NotFound',
        message: 'Bag not found',
      });
    }

    return withPools(bag as Bag & Record<string, unknown>);
  });

  /**
   * Shared handler for the two lifecycle endpoints.
   *
   * Both operations are expressed as a single intent — "freeze this much", "thaw
   * this much" — instead of being inferred from a status/frozenGrams patch. The
   * old inference is what let a full thaw reset remainingGrams to the bag size
   * and silently resurrect coffee that had already been drunk.
   */
  async function runLifecycle(
    id: string,
    grams: unknown,
    apply: (state: BagFreezeState, grams: number | null) => FreezeOutcome,
    reply: FastifyReply
  ) {
    if (grams !== undefined && grams !== null) {
      if (typeof grams !== 'number' || !Number.isFinite(grams)) {
        return reply.status(400).send({
          error: 'ValidationError',
          message: 'grams must be a number, or omitted to apply to the whole bag',
        });
      }
    }

    return writeTransaction(async (tx) => {
      const bag = await tx.bag.findUnique({ where: { id } });
      if (!bag) {
        return reply.status(404).send({ error: 'NotFound', message: 'Bag not found' });
      }

      const outcome = apply(toFreezeState(bag), (grams as number | undefined) ?? null);

      if (!outcome.ok) {
        // A rejected lifecycle request is a conflict with the bag's current
        // contents, not a malformed request.
        return reply.status(409).send({ error: 'InvalidTransition', message: outcome.error });
      }

      const updated = await tx.bag.update({
        where: { id },
        data: toBagUpdate(outcome.state),
        include: { bean: { include: { roaster: true } } },
      });

      return {
        ...withPools(updated as Bag & Record<string, unknown>),
        gramsMoved: outcome.grams,
      };
    });
  }

  // POST /api/bags/:id/freeze  { grams?: number }
  // grams omitted freezes everything currently in the tube.
  server.post('/bags/:id/freeze', async (request, reply) => {
    const { id } = request.params as { id: string };
    const { grams } = (request.body ?? {}) as { grams?: number | null };
    return runLifecycle(id, grams, (state, g) => freezeBag(state, { grams: g }), reply);
  });

  // POST /api/bags/:id/thaw  { grams?: number }
  // grams omitted thaws everything.
  server.post('/bags/:id/thaw', async (request, reply) => {
    const { id } = request.params as { id: string };
    const { grams } = (request.body ?? {}) as { grams?: number | null };
    return runLifecycle(id, grams, (state, g) => thawBag(state, { grams: g }), reply);
  });

  // PATCH /api/bags/:id
  server.patch('/bags/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = BagUpdateSchema.safeParse(request.body);

    if (!body.success) {
      return reply.status(400).send({
        error: 'ValidationError',
        message: body.error.message,
      });
    }

    return writeTransaction(async (tx) => {
      const currentBag = await tx.bag.findUnique({ where: { id } });
      if (!currentBag) {
        return reply.status(404).send({
          error: 'NotFound',
          message: 'Bag not found',
        });
      }

      const data = body.data as Record<string, unknown>;

      // frozenGrams is derived state now — it is the size of the frozen pool, not
      // an instruction. Setting it directly is how the old partial-freeze path
      // corrupted gram counts, so point callers at the explicit endpoints.
      if ('frozenGrams' in data) {
        return reply.status(400).send({
          error: 'ValidationError',
          message:
            'frozenGrams is derived from the freeze/thaw operations. Use POST /api/bags/:id/freeze or /thaw instead.',
        });
      }

      const updateData: Record<string, unknown> = { ...data };
      const targetStatus = data.status as BagLifecycleStatus | undefined;
      const state = toFreezeState(currentBag);

      // Status flips that mean "freeze/thaw the whole bag" run through the same
      // lifecycle rules as the dedicated endpoints, so there is one implementation.
      if (targetStatus === 'FROZEN' && currentBag.status !== 'FROZEN') {
        const outcome = freezeBag(state);
        if (!outcome.ok) {
          return reply.status(409).send({ error: 'InvalidTransition', message: outcome.error });
        }
        Object.assign(updateData, toBagUpdate(outcome.state));
      } else if (
        targetStatus &&
        targetStatus !== 'FROZEN' &&
        currentBag.status === 'FROZEN' &&
        targetStatus !== 'FINISHED'
      ) {
        const outcome = thawBag(state);
        if (!outcome.ok) {
          return reply.status(409).send({ error: 'InvalidTransition', message: outcome.error });
        }
        Object.assign(updateData, toBagUpdate(outcome.state), { openedDate: new Date() });
      }

      try {
        const bag = await tx.bag.update({
          where: { id },
          data: updateData,
          include: {
            bean: {
              include: { roaster: true },
            },
          },
        });

        return withPools(bag as Bag & Record<string, unknown>);
      } catch {
        return reply.status(404).send({
          error: 'NotFound',
          message: 'Bag not found',
        });
      }
    });
  });

  // DELETE /api/bags/:id
  server.delete('/bags/:id', async (request, reply) => {
    const { id } = request.params as { id: string };

    try {
      await prisma.bag.delete({ where: { id } });
      return { success: true };
    } catch {
      return reply.status(404).send({
        error: 'NotFound',
        message: 'Bag not found',
      });
    }
  });
}
