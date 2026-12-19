import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { adminQuery } from './db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.join(__dirname, 'migrations');
const LOCK_KEY = 72819031; // stable advisory lock id for schema migrations

export async function migrate({ log = true } = {}) {
  await adminQuery('SELECT pg_advisory_lock($1)', [LOCK_KEY]);
  try {
    await adminQuery(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    const applied = new Set((await adminQuery('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
    const files = (await fs.readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith('.sql')).sort();
    const ran = [];
    for (const file of files) {
      if (applied.has(file)) continue;
      const sql = await fs.readFile(path.join(MIGRATIONS_DIR, file), 'utf8');
      const client = await (await import('./db.js')).adminTransaction(async (c) => {
        await c.query(sql);
        await c.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
        return c;
      });
      void client;
      ran.push(file);
      if (log) console.log(`[staypilot] applied migration ${file}`);
    }
    return { applied: [...applied], ran };
  } finally {
    await adminQuery('SELECT pg_advisory_unlock($1)', [LOCK_KEY]);
  }
}
