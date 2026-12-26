import { randomUUID } from 'node:crypto';
import { describe, it, expect, afterAll } from 'vitest';
import { closeApp, createBag, createBrewSetup, getApp, json } from './helpers.js';
import { prisma } from '../db/client.js';

afterAll(closeApp);

async function fixture(grams: number) {
  const app = await getApp();
  const { bean, v60 } = await createBrewSetup(app, randomUUID());
  const bag = await createBag(app, bean.id, { bagSizeGrams: grams });
  const stock = () => prisma.bag.findUniqueOrThrow({ where: { id: bag.id } });
  const brew = (dose: number, extra = {}) => app.inject({
    method: 'POST', url: '/api/brews',
    payload: { bagId: bag.id, methodId: v60.id, parameters: { dose, grindSize: 40 }, ...extra },
  });
  return { app, bean, v60, bag, stock, brew };
}

describe('brew inventory transactions', () => {
  it('serializes concurrent doses and rejects overdraw', async () => {
    const { stock, brew } = await fixture(40);
    const results = await Promise.all([brew(16), brew(16)]);
    expect(results.map((result) => result.statusCode)).toEqual([200, 200]);
    expect((await stock()).remainingGrams).toBe(8);
    expect((await brew(9)).statusCode).toBe(409);
    expect((await stock()).remainingGrams).toBe(8);
    await brew(8);
    expect(await stock()).toMatchObject({ status: 'FINISHED', isAvailable: false });
  });

  it('keeps grinder and stock on a rejected method and deduplicates offline replays', async () => {
    const { stock, brew } = await fixture(100);
    const before = await prisma.grinderState.findFirst();
    expect((await brew(10, { methodId: randomUUID() })).statusCode).toBe(404);
    expect(await prisma.grinderState.findFirst()).toEqual(before);
    expect((await stock()).remainingGrams).toBe(100);
    const clientBrewId = randomUUID();
    const first = json(await brew(12, { clientBrewId }));
    expect(json(await brew(12, { clientBrewId })).id).toBe(first.id);
    expect((await stock()).remainingGrams).toBe(88);
  });

  it('moves a corrected dose across pools and restores a depleted freezer on deletion', async () => {
    const { app, bag, stock, brew } = await fixture(50);
    await app.inject({ method: 'POST', url: `/api/bags/${bag.id}/freeze`, payload: { grams: 20 } });
    const log = json(await brew(12));
    const url = `/api/brews/${log.id}`;
    const edit = (dose: number) => app.inject({
      method: 'PATCH', url, payload: { parameters: { dose }, fromFrozen: true },
    });
    expect((await edit(21)).statusCode).toBe(409);
    expect(await stock()).toMatchObject({ remainingGrams: 18, frozenGrams: 20 });
    expect((await edit(20)).statusCode).toBe(200);
    expect(await stock()).toMatchObject({ remainingGrams: 30, frozenGrams: 0 });
    await app.inject({ method: 'DELETE', url });
    expect(await stock()).toMatchObject({ remainingGrams: 30, frozenGrams: 20 });
  });

  it('creates directly frozen stock and scales pours to an adjusted ratio', async () => {
    const { app, bean, v60 } = await fixture(100);
    const frozen = await createBag(app, bean.id, { bagSizeGrams: 50, status: 'FROZEN' });
    expect(frozen).toMatchObject({ remainingGrams: 0, frozenGrams: 50 });
    expect((await app.inject({ method: 'POST', url: `/api/bags/${frozen.id}/thaw` })).statusCode).toBe(200);
    await prisma.beanMethodRecipe.create({ data: {
      beanId: bean.id, methodId: v60.id, grinderTarget: 40,
      recipeOverrides: JSON.stringify({ dose: 15, water: 270 }),
      pendingAdjustment: JSON.stringify({ kind: 'ratio', target: 17 }),
    } });
    const { scaledRecipe } = json(await app.inject({
      method: 'GET', url: `/api/brews/screen?bagId=${frozen.id}&methodId=${v60.id}`,
    }));
    expect(scaledRecipe.ratio).toBe(17);
    const total = scaledRecipe.steps.reduce((sum: number, step: { waterAmount?: number }) =>
      sum + (step.waterAmount ?? 0), 0);
    expect(total).toBeCloseTo(scaledRecipe.water);
  });
});
