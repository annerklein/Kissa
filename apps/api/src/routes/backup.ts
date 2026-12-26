import type { FastifyInstance } from 'fastify';
import { createReadStream } from 'node:fs';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { prisma } from '../db/client.js';

export async function backupRoutes(server: FastifyInstance) {
  server.get('/backup/db', async (request, reply) => {
    const directory = await mkdtemp(join(tmpdir(), 'kissa-backup-'));
    const snapshot = join(directory, 'kissa.db');
    const cleanup = () => rm(directory, { recursive: true, force: true }).catch((error) => {
      request.log.warn({ err: error }, 'Could not remove backup snapshot');
    });

    try {
      await prisma.$executeRaw`VACUUM INTO ${snapshot}`;
      const { size } = await stat(snapshot);
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      const stream = createReadStream(snapshot);
      stream.once('close', () => void cleanup());
      reply.raw.once('close', () => stream.destroy());
      return reply
        .type('application/x-sqlite3')
        .header('Content-Disposition', `attachment; filename="kissa-backup-${timestamp}.db"`)
        .header('Content-Length', size)
        .send(stream);
    } catch (error) {
      await cleanup();
      request.log.error({ err: error }, 'Backup failed');
      return reply.code(500).send({ error: 'Backup failed' });
    }
  });
}
