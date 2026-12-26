import type { Prisma } from '@prisma/client';
import { prisma } from './client.js';

// This app runs one API process against SQLite. Queue the stock and recipe
// read/modify/write operations so each transaction sees the previous result.
let pending = Promise.resolve();

export function writeTransaction<T>(operation: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  const result = pending.then(() => prisma.$transaction(operation));
  pending = result.then(() => undefined, () => undefined);
  return result;
}
