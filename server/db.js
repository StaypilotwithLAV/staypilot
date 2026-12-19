import pg from 'pg';
import { config } from './config.js';

const { Pool, types } = pg;
types.setTypeParser(1700, (value) => (value === null ? null : Number.parseFloat(value)));
types.setTypeParser(20, (value) => (value === null ? null : Number.parseInt(value, 10)));

const appPool = new Pool({
  connectionString: config.databaseUrl,
  max: Number(process.env.DB_POOL_MAX || 8),
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
});

const adminPool = new Pool({
  connectionString: config.databaseAdminUrl,
  max: 3,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
});

appPool.on('error', (err) => console.error('[staypilot] database pool error:', err.message));
adminPool.on('error', (err) => console.error('[staypilot] admin database pool error:', err.message));

export async function query(text, params = []) {
  return appPool.query(text, params);
}

export async function adminQuery(text, params = []) {
  return adminPool.query(text, params);
}

export async function transaction(fn) {
  const client = await appPool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* connection already aborted */ }
    throw err;
  } finally {
    client.release();
  }
}

export async function adminTransaction(fn) {
  const client = await adminPool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* connection already aborted */ }
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Runs authenticated workspace operations inside a transaction with the
 * workspace/user context set as local settings consumed by PostgreSQL RLS.
 */
export async function withWorkspace(workspaceId, userId, fn) {
  return transaction(async (client) => {
    await client.query("SELECT set_config('app.workspace_id', $1, true)", [workspaceId]);
    await client.query("SELECT set_config('app.user_id', $1, true)", [userId || '']);
    await client.query("SELECT set_config('app.auth_phase', '', true)");
    return fn(client);
  });
}

/** Authentication flows run before a workspace context is resolved. */
export async function authTransaction(fn) {
  return transaction(async (client) => {
    await client.query("SELECT set_config('app.auth_phase', 'auth', true)");
    await client.query("SELECT set_config('app.workspace_id', '', true)");
    await client.query("SELECT set_config('app.user_id', '', true)");
    return fn(client);
  });
}

export async function closePools() {
  await Promise.all([appPool.end(), adminPool.end()]);
}
