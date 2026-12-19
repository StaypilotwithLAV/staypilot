import crypto from 'node:crypto';
import { config } from './config.js';
import { authTransaction, withWorkspace } from './db.js';
import { newId, titleCase } from './util.js';
import { randomToken, sha256Hex, hashIp } from './security.js';

export const SESSION_COOKIE = 'sp_session';
export const CSRF_COOKIE = 'sp_csrf';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function readCookie(req, name) {
  const header = req.headers?.cookie || '';
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    if (part.slice(0, idx).trim() === name) {
      try { return decodeURIComponent(part.slice(idx + 1).trim()); } catch { return part.slice(idx + 1).trim(); }
    }
  }
  return null;
}

function cookieOptions(maxAgeMs, httpOnly = true) {
  return {
    httpOnly,
    secure: config.isProd,
    sameSite: 'lax',
    path: '/',
    maxAge: maxAgeMs,
  };
}

export function setAuthCookies(res, sessionToken, csrfToken) {
  res.cookie(SESSION_COOKIE, sessionToken, cookieOptions(SESSION_TTL_MS, true));
  res.cookie(CSRF_COOKIE, csrfToken, cookieOptions(SESSION_TTL_MS, false));
}

export function clearAuthCookies(res) {
  res.clearCookie(SESSION_COOKIE, { path: '/', httpOnly: true, sameSite: 'lax', secure: config.isProd });
  res.clearCookie(CSRF_COOKIE, { path: '/', httpOnly: false, sameSite: 'lax', secure: config.isProd });
}

export async function createSession(client, { userId, workspaceId, ip, userAgent }) {
  const sessionToken = randomToken(32);
  const csrfToken = randomToken(24);
  const id = newId('ses');
  const tokenHash = sha256Hex(sessionToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await client.query(
    `INSERT INTO sessions (id, user_id, workspace_id, token_hash, csrf_token_hash, expires_at, ip_hash, user_agent)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [id, userId, workspaceId, tokenHash, sha256Hex(csrfToken), expiresAt, hashIp(ip), String(userAgent || '').slice(0, 300)],
  );
  return { id, sessionToken, csrfToken, expiresAt };
}

export async function revokeSessionByToken(sessionToken) {
  if (!sessionToken) return;
  await authTransaction(async (client) => {
    await client.query('UPDATE sessions SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL', [sha256Hex(sessionToken)]);
  });
}

/** Resolves the cookie session and its workspace membership. */
export async function resolveSession(req) {
  const sessionToken = readCookie(req, SESSION_COOKIE);
  if (!sessionToken) return null;
  const tokenHash = sha256Hex(sessionToken);
  const context = await authTransaction(async (client) => {
    const { rows } = await client.query(
      `SELECT s.id AS session_id, s.csrf_token_hash, s.expires_at, s.workspace_id,
              u.id AS user_id, u.email, u.name, u.role AS user_role, u.created_at AS user_created_at,
              u.email_verified_at, u.mfa_enabled,
              w.name AS workspace_name, w.slug AS workspace_slug, w.is_demo,
              m.role AS membership_role
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       JOIN workspaces w ON w.id = s.workspace_id
       JOIN memberships m ON m.workspace_id = s.workspace_id AND m.user_id = s.user_id
       WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > now()
       LIMIT 1`,
      [tokenHash],
    );
    return rows[0] || null;
  });
  if (!context) return null;
  return {
    sessionId: context.session_id,
    csrfTokenHash: context.csrf_token_hash,
    workspaceId: context.workspace_id,
    workspaceName: context.workspace_name,
    workspaceSlug: context.workspace_slug,
    isDemo: context.is_demo,
    membershipRole: context.membership_role,
    user: {
      id: context.user_id,
      name: context.name,
      email: context.email,
      role: titleCase(context.membership_role),
      createdAt: context.user_created_at,
      emailVerified: Boolean(context.email_verified_at),
      mfaEnabled: Boolean(context.mfa_enabled),
      workspaceId: context.workspace_id,
      workspaceName: context.workspace_name,
      workspaceRole: context.membership_role,
    },
  };
}

export function csrfIsValid(req, auth) {
  if (!auth) return false;
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return true;
  const cookieToken = readCookie(req, CSRF_COOKIE);
  const headerToken = req.get('x-csrf-token');
  if (!cookieToken || !headerToken || cookieToken !== headerToken) return false;
  const expected = Buffer.from(auth.csrfTokenHash);
  const supplied = Buffer.from(sha256Hex(headerToken));
  return expected.length === supplied.length && crypto.timingSafeEqual(expected, supplied);
}

export async function requireAuth(req, res, next) {
  try {
    const auth = await resolveSession(req);
    if (!auth) return res.status(401).json({ error: 'Authentication required.' });
    if (!csrfIsValid(req, auth)) {
      return res.status(403).json({ error: 'Invalid or missing CSRF token.' });
    }
    req.auth = auth;
    req.user = auth.user;
    req.workspaceId = auth.workspaceId;
    return next();
  } catch (err) {
    return next(err);
  }
}

export async function optionalAuth(req, res, next) {
  try {
    const auth = await resolveSession(req);
    if (auth) {
      req.auth = auth;
      req.user = auth.user;
      req.workspaceId = auth.workspaceId;
    }
    return next();
  } catch (err) {
    return next(err);
  }
}

export function publicUser(user, extra = {}) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: titleCase(user.role || user.workspaceRole || 'owner'),
    emailVerified: Boolean(user.emailVerified ?? user.email_verified_at),
    mfaEnabled: Boolean(user.mfaEnabled ?? user.mfa_enabled),
    workspaceId: user.workspaceId || extra.workspaceId,
    workspaceName: user.workspaceName || extra.workspaceName,
    workspaceRole: user.workspaceRole || user.membershipRole || user.role,
  };
}

export async function logAudit(client, auth, action, opts = {}) {
  const id = newId('aud');
  await client.query(
    `INSERT INTO audit_logs (id, workspace_id, actor_user_id, actor_name, actor_email, action, target_type, target_id, metadata, ip_hash)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10)`,
    [
      id,
      auth.workspaceId,
      auth.user?.id || opts.actorUserId || null,
      auth.user?.name || opts.actorName || 'System',
      auth.user?.email || opts.actorEmail || '',
      action,
      opts.targetType || null,
      opts.targetId || null,
      JSON.stringify(opts.metadata || {}),
      opts.ipHash || null,
    ],
  );
}

export async function logAuditInWorkspace(workspaceId, actor, action, opts = {}) {
  return withWorkspace(workspaceId, actor?.id || '', async (client) => {
    await logAudit(client, {
      workspaceId,
      user: actor || { id: null, name: 'System', email: '' },
    }, action, opts);
  });
}

export function clientIp(req) {
  if (config.trustProxy) {
    const forwarded = req.headers?.['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.trim()) return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || 'unknown';
}
