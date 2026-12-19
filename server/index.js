import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { apiRouter } from './routes.js';
import { config, requireDatabaseConfig } from './config.js';
import { query, closePools } from './db.js';
import { migrate } from './migrations.js';
import { seedDemoWorkspace, seedAuthRolesForDemo, verifyDemoCounts } from './seed.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.join(__dirname, '..', 'dist');

export async function bootstrap({ seed = true } = {}) {
  requireDatabaseConfig();
  await migrate({ log: true });
  if (seed) {
    const result = await seedDemoWorkspace();
    await seedAuthRolesForDemo();
    const counts = await verifyDemoCounts();
    console.log(`[staypilot] demo workspace ready (${result.seeded ? 'seeded' : 'existing'}): ${JSON.stringify(counts)}`);
  }
  const dbCheck = await query('SELECT 1 AS ok');
  if (dbCheck.rows[0]?.ok !== 1) throw new Error('Database connectivity check failed');
}

export const app = express();
app.disable('x-powered-by');
app.set('trust proxy', config.trustProxy ? 1 : false);

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
  );
  if (config.isProd) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  // Never cache authenticated API responses.
  if (req.path.startsWith('/api')) res.setHeader('Cache-Control', 'no-store');
  next();
});

app.use(express.json({ limit: '64kb' }));

app.get('/api/health', async (req, res) => {
  try {
    await query('SELECT 1');
    return res.json({ ok: true, service: 'staypilot', database: 'postgresql' });
  } catch {
    return res.status(503).json({ ok: false, service: 'staypilot' });
  }
});
app.use('/api', apiRouter);

if (fs.existsSync(distDir)) {
  app.use(
    express.static(distDir, {
      index: false,
      setHeaders: (res, filePath) => {
        if (filePath.includes(`${path.sep}assets${path.sep}`)) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        }
      },
    }),
  );
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    res.setHeader('Cache-Control', 'no-cache');
    return res.sendFile(path.join(distDir, 'index.html'));
  });
} else {
  app.use((req, res) => {
    res.status(503).send('Client build not found. Run "npm run build" before starting the server.');
  });
}

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON body.' });
  if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'Request body is too large.' });
  console.error('[staypilot] unexpected error:', {
    message: err?.message,
    code: err?.code,
    requestId: req.get('x-request-id') || undefined,
  });
  return res.status(500).json({ error: 'Unexpected server error. Please try again.' });
});

const isEntry = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntry) {
  try {
    await bootstrap({ seed: process.env.SEED_DEMO !== 'false' });
    const port = Number(process.env.PORT) || 3000;
    const host = '0.0.0.0';
    const server = app.listen(port, host, () => {
      console.log(`[staypilot] server listening on http://${host}:${port}`);
    });
    const shutdown = async (signal) => {
      console.log(`[staypilot] ${signal} received, shutting down`);
      server.close(async () => {
        await closePools().catch(() => {});
        process.exit(0);
      });
      setTimeout(() => process.exit(1), 8000).unref();
    };
    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));
  } catch (err) {
    console.error('[staypilot] startup failed:', err?.message || err);
    process.exit(1);
  }
}
