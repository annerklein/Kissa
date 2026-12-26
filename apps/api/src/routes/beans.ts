import { z } from 'zod';
import { writeTransaction } from '../db/write.js';
import { FastifyInstance } from 'fastify';
import { prisma } from '../db/client.js';
import { BeanCreateSchema, BeanUpdateSchema, BagCreateSchema } from '@kissa/shared';

const optionalPositive = z.number().finite().positive().nullish();
const RecipeInputSchema = z.object({
  grinderTarget: z.number().finite().min(1).max(99).nullish(),
  recipeOverrides: z.object({
    dose: optionalPositive,
    water: optionalPositive,
    ratio: optionalPositive,
    waterTemp: z.number().finite().min(80).max(100).nullish(),
    extractionTime: optionalPositive,
    steepTime: optionalPositive,
  }).passthrough().optional(),
});

const NewBeanSchema = BeanCreateSchema.extend({
  bag: z.object({
    roastDate: z.coerce.date(),
    bagSizeGrams: z.number().int().positive().optional(),
  }).optional(),
  recipes: z.array(RecipeInputSchema.extend({ methodId: z.string().uuid() })).optional(),
});

export async function beansRoutes(server: FastifyInstance) {
  // GET /api/beans
  server.get('/beans', async () => {
    return prisma.bean.findMany({
      include: {
        roaster: true,
        bags: {
          orderBy: { roastDate: 'desc' },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  });

  // GET /api/beans/:id (full profile)
  server.get('/beans/:id', async (request, reply) => {
    const { id } = request.params as { id: string };

    const bean = await prisma.bean.findUnique({
      where: { id },
      include: {
        roaster: true,
        recipes: {
          include: { method: true },
        },
        bags: {
          include: {
            brewLogs: {
              orderBy: { brewedAt: 'desc' },
            },
          },
          orderBy: { roastDate: 'desc' },
        },
      },
    });

    if (!bean) {
      return reply.status(404).send({
        error: 'NotFound',
        message: 'Bean not found',
      });
    }

    // Calculate tasting notes comparison
    const allBrews = bean.bags.flatMap((bag) => bag.brewLogs);
    const actualNotesCount: Record<string, number> = {};

    for (const brew of allBrews) {
      if (brew.tastingNotesActual) {
        const notes = JSON.parse(brew.tastingNotesActual) as string[];
        for (const note of notes) {
          actualNotesCount[note] = (actualNotesCount[note] || 0) + 1;
        }
      }
    }

    const expectedNotes = bean.tastingNotesExpected
      ? (JSON.parse(bean.tastingNotesExpected) as string[])
      : [];

    return {
      ...bean,
      tastingNotesComparison: {
        expected: expectedNotes,
        actual: actualNotesCount,
      },
    };
  });

  // POST /api/beans
  server.post('/beans', async (request, reply) => {
    const body = NewBeanSchema.safeParse(request.body);

    if (!body.success) {
      return reply.status(400).send({
        error: 'ValidationError',
        message: body.error.message,
      });
    }

    const { tastingNotesExpected, bag, recipes, ...rest } = body.data;

    const bean = await prisma.bean.create({
      data: {
        ...rest,
        bags: bag ? { create: { ...bag, remainingGrams: bag.bagSizeGrams } } : undefined,
        recipes: recipes ? { create: recipes.map(({ recipeOverrides, ...recipe }) => ({
          ...recipe, recipeOverrides: recipeOverrides ? JSON.stringify(recipeOverrides) : undefined,
        })) } : undefined,
        tastingNotesExpected: tastingNotesExpected
          ? JSON.stringify(tastingNotesExpected)
          : null,
      },
      include: { roaster: true },
    });

    return bean;
  });

  // PATCH /api/beans/:id
  server.patch('/beans/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = BeanUpdateSchema.safeParse(request.body);

    if (!body.success) {
      return reply.status(400).send({
        error: 'ValidationError',
        message: body.error.message,
      });
    }

    const { tastingNotesExpected, ...rest } = body.data;

    try {
      const bean = await prisma.bean.update({
        where: { id },
        data: {
          ...rest,
          ...(tastingNotesExpected !== undefined && {
            tastingNotesExpected: tastingNotesExpected
              ? JSON.stringify(tastingNotesExpected)
              : null,
          }),
        },
        include: { roaster: true },
      });

      return bean;
    } catch {
      return reply.status(404).send({
        error: 'NotFound',
        message: 'Bean not found',
      });
    }
  });

  // DELETE /api/beans/:id
  server.delete('/beans/:id', async (request, reply) => {
    const { id } = request.params as { id: string };

    try {
      await prisma.bean.delete({ where: { id } });
      return { success: true };
    } catch {
      return reply.status(404).send({
        error: 'NotFound',
        message: 'Bean not found',
      });
    }
  });

  // POST /api/beans/:id/bags
  server.post('/beans/:id/bags', async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = BagCreateSchema.omit({ beanId: true }).safeParse(request.body);

    if (!body.success) {
      return reply.status(400).send({
        error: 'ValidationError',
        message: body.error.message,
      });
    }

    // Build bag data - handle frozen bag creation
    const bagData: Record<string, any> = {
      beanId: id,
      ...body.data,
    };

    // Initialize remainingGrams from bagSizeGrams if provided
    if (bagData.bagSizeGrams && bagData.remainingGrams === undefined) {
      bagData.remainingGrams = Math.max(0, bagData.bagSizeGrams - (bagData.frozenGrams ?? 0));
    }

    // If creating a frozen bag, set frozenAt automatically
    if (bagData.status === 'FROZEN') {
      bagData.frozenAt = bagData.frozenAt || new Date();
      bagData.isAvailable = false;
      if (bagData.remainingGrams != null || bagData.frozenGrams != null) {
        bagData.frozenGrams = (bagData.frozenGrams ?? 0) + (bagData.remainingGrams ?? 0);
        bagData.remainingGrams = 0;
      }
    }

    // Create the bag - recipes are now on the bean, no inheritance needed per bag
    const bag = await prisma.bag.create({
      data: bagData as any,
    });

    return bag;
  });

  // PATCH /api/beans/:id/recipes/:methodId
  server.patch('/beans/:id/recipes/:methodId', async (request, reply) => {
    const { id: beanId, methodId } = request.params as { id: string; methodId: string };
    const parsed = RecipeInputSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'ValidationError', message: parsed.error.message });
    }
    const { grinderTarget, recipeOverrides } = parsed.data;
    const where = { beanId_methodId: { beanId, methodId } };
    return writeTransaction(async (tx) => {
      const existing = await tx.beanMethodRecipe.findUnique({ where });
      let recipeJson: string | undefined;
      if (recipeOverrides) {
        const overrides = existing?.recipeOverrides ? JSON.parse(existing.recipeOverrides) : {};
        for (const [key, value] of Object.entries(recipeOverrides)) {
          if (value === null) delete overrides[key];
          else overrides[key] = value;
        }
        recipeJson = JSON.stringify(overrides);
      }
      const data = { grinderTarget, recipeOverrides: recipeJson };
      return tx.beanMethodRecipe.upsert({ where, update: data, create: { beanId, methodId, ...data } });
    });
  });

  // DELETE /api/beans/:id/recipes/:methodId
  server.delete('/beans/:id/recipes/:methodId', async (request, reply) => {
    const { id: beanId, methodId } = request.params as { id: string; methodId: string };

    await prisma.beanMethodRecipe.delete({
      where: {
        beanId_methodId: { beanId, methodId },
      },
    });

    return { success: true };
  });
}
