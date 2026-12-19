import { Router } from 'express';
import { config } from './config.js';
import { withWorkspace, authTransaction, query } from './db.js';
import {
  ENUMS, TIMEZONES, CURRENCIES, PRIORITY_RANK,
  validate, optional, newId, normalizeEmail, titleCase,
  signToken, verifySignedToken, defaultSettings, EMAIL_RE, asIso, asDateOnly,
} from './util.js';
import {
  hashPassword, verifyPassword, needsPasswordRehash, validateNewPassword,
  sha256Hex, randomToken, hashIp, checkRateLimit,
  encryptSecret, decryptSecret, generateTotpSecret, verifyTotp, otpauthUrl,
} from './security.js';
import {
  SESSION_COOKIE, CSRF_COOKIE, readCookie, setAuthCookies, clearAuthCookies,
  createSession, revokeSessionByToken, resolveSession, csrfIsValid,
  requireAuth, optionalAuth, publicUser, logAudit, clientIp,
} from './auth.js';
import {
  mapProperty, mapBooking, mapCleaning, mapMaintenance, mapInventory,
  fail, findProperty, propertyName, logActivity, dashboardData,
} from './repo.js';

const router = Router();

/* ------------------------------- helpers ------------------------------- */

function rateLimited(res, retryAfter) {
  res.set('Retry-After', String(retryAfter));
  return fail(res, 429, 'Too many attempts. Please try again later.');
}

async function enforceRateLimit(req, res, key, limit, windowSeconds) {
  const result = await checkRateLimit(key, limit, windowSeconds);
  if (!result.allowed) {
    rateLimited(res, result.retryAfter);
    return false;
  }
  return true;
}

function hasRole(auth, ...roles) {
  return roles.includes(auth.membershipRole);
}

function denyRole(res) {
  return fail(res, 403, 'You do not have permission to perform this action.');
}

const canManage = (auth) => hasRole(auth, 'owner', 'admin', 'manager');
const canDelete = (auth) => hasRole(auth, 'owner', 'admin');

function emailDevPayload(payload) {
  return config.emailDevTokens ? payload : {};
}

function workspaceSummary(auth) {
  return {
    id: auth.workspaceId,
    name: auth.workspaceName,
    slug: auth.workspaceSlug,
    isDemo: auth.isDemo,
    role: auth.membershipRole,
  };
}

function authResponse(auth, csrfToken) {
  return {
    user: publicUser(auth.user),
    workspace: workspaceSummary(auth),
    csrfToken,
  };
}

async function issueToken(client, userId, purpose, ttlMs) {
  const token = randomToken(32);
  const ttlSeconds = Math.floor(ttlMs / 1000);
  await client.query(
    `INSERT INTO auth_tokens (id, user_id, purpose, token_hash, expires_at)
     VALUES ($1,$2,$3,$4,$5)`,
    [newId('tok'), userId, purpose, sha256Hex(token), new Date(Date.now() + ttlMs)],
  );
  void ttlSeconds;
  return token;
}

async function findUserForAuth(client, email) {
  const { rows } = await client.query(
    `SELECT u.*, m.workspace_id, m.role AS membership_role, w.name AS workspace_name, w.slug AS workspace_slug, w.is_demo
     FROM users u
     JOIN memberships m ON m.user_id = u.id
     JOIN workspaces w ON w.id = m.workspace_id
     WHERE lower(u.email) = lower($1)
     ORDER BY m.created_at ASC
     LIMIT 1`,
    [email],
  );
  return rows[0] || null;
}

function authFromUserRow(row, sessionId, csrfTokenHash) {
  return {
    sessionId,
    csrfTokenHash,
    workspaceId: row.workspace_id,
    workspaceName: row.workspace_name,
    workspaceSlug: row.workspace_slug,
    isDemo: row.is_demo,
    membershipRole: row.membership_role,
    user: {
      id: row.id,
      name: row.name,
      email: row.email,
      role: titleCase(row.membership_role),
      emailVerified: Boolean(row.email_verified_at),
      mfaEnabled: Boolean(row.mfa_enabled),
      workspaceId: row.workspace_id,
      workspaceName: row.workspace_name,
      workspaceRole: row.membership_role,
    },
  };
}

/* ------------------------------- auth ------------------------------- */

router.post('/auth/signup', async (req, res, next) => {
  try {
    const ipHash = hashIp(clientIp(req));
    if (!(await enforceRateLimit(req, res, `signup:${ipHash}`, 20, 3600))) return;

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const email = normalizeEmail(body.email);
    const password = typeof body.password === 'string' ? body.password : '';
    const fields = {};
    if (name.length < 2 || name.length > 80) fields.name = 'Name must be 2–80 characters';
    if (!EMAIL_RE.test(email) || email.length > 254) fields.email = 'Enter a valid email address';
    const passwordError = validateNewPassword(password);
    if (passwordError) fields.password = passwordError;
    if (Object.keys(fields).length) return fail(res, 400, 'Please check the form and try again.', fields);

    const result = await authTransaction(async (client) => {
      const existing = await client.query('SELECT 1 FROM users WHERE lower(email) = lower($1)', [email]);
      if (existing.rowCount) return { conflict: true };

      const now = new Date();
      const userId = newId('usr');
      const workspaceId = newId('wsp');
      const slug = `workspace-${randomToken(8).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 10)}`;
      const passwordHash = await hashPassword(password);
      const settings = defaultSettings(email);
      settings.orgName = `${name}'s workspace`;

      await client.query(
        `INSERT INTO workspaces (id, name, slug, is_demo, settings, created_at, updated_at)
         VALUES ($1,$2,$3,false,$4::jsonb,$5,$5)`,
        [workspaceId, settings.orgName, slug, JSON.stringify(settings), now],
      );
      await client.query(
        `INSERT INTO users (id, email, name, role, password_hash, created_at, updated_at)
         VALUES ($1,$2,$3,'owner',$4,$5,$5)`,
        [userId, email, name, passwordHash, now],
      );
      await client.query(
        "INSERT INTO memberships (workspace_id, user_id, role, created_at) VALUES ($1,$2,'owner',$3)",
        [workspaceId, userId, now],
      );
      await client.query("SELECT set_config('app.workspace_id', $1, true)", [workspaceId]);
      await client.query("SELECT set_config('app.user_id', $1, true)", [userId]);
      const session = await createSession(client, {
        userId, workspaceId, ip: clientIp(req), userAgent: req.get('user-agent') || '',
      });
      await logAudit(client, {
        workspaceId,
        user: { id: userId, name, email },
      }, 'auth.signup', { targetType: 'user', targetId: userId, ipHash: ipHash });
      await logActivity(client, workspaceId, 'system', 'Workspace created', name);
      const verificationToken = await issueToken(client, userId, 'verify_email', 24 * 3600 * 1000);
      const user = {
        id: userId, name, email, role: 'owner', workspaceRole: 'owner',
        workspaceId, workspaceName: settings.orgName, emailVerified: false, mfaEnabled: false,
      };
      return { session, verificationToken, user, workspaceId, workspaceName: settings.orgName };
    });

    if (result.conflict) {
      return fail(res, 409, 'That email is already in use.', { email: 'That email is already in use.' });
    }

    setAuthCookies(res, result.session.sessionToken, result.session.csrfToken);
    const payload = {
      user: publicUser(result.user),
      workspace: { id: result.workspaceId, name: result.workspaceName, isDemo: false, role: 'owner' },
      csrfToken: result.session.csrfToken,
      verificationSent: true,
      ...emailDevPayload({ devVerificationToken: result.verificationToken }),
    };
    return res.status(201).json(payload);
  } catch (err) {
    if (err?.code === '23505') {
      return fail(res, 409, 'That email is already in use.', { email: 'That email is already in use.' });
    }
    return next(err);
  }
});

router.post('/auth/login', async (req, res, next) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const email = normalizeEmail(body.email);
    const password = typeof body.password === 'string' ? body.password : '';
    const fields = {};
    if (!email) fields.email = 'Email is required';
    if (!password) fields.password = 'Password is required';
    if (Object.keys(fields).length) return fail(res, 400, 'Please check the form and try again.', fields);

    const ipHash = hashIp(clientIp(req));
    if (!(await enforceRateLimit(req, res, `login-ip:${ipHash}`, 40, 900))) return;
    if (!(await enforceRateLimit(req, res, `login:${ipHash}:${email}`, 10, 900))) return;

    const row = await authTransaction(async (client) => findUserForAuth(client, email));
    const valid = row ? await verifyPassword(password, row.password_hash) : false;
    if (!row || !valid) {
      return fail(res, 401, 'Incorrect email or password.');
    }

    if (row.mfa_enabled && row.mfa_secret_encrypted) {
      const pendingToken = signToken({ purpose: 'mfa', userId: row.id, workspaceId: row.workspace_id }, config.appSecret, 300);
      return res.json({ mfaRequired: true, pendingToken });
    }

    const result = await authTransaction(async (client) => {
      if (needsPasswordRehash(row.password_hash)) {
        const upgraded = await hashPassword(password);
        await client.query('UPDATE users SET password_hash = $1, updated_at = now() WHERE id = $2', [upgraded, row.id]);
      }
      await client.query('UPDATE users SET last_login_at = now() WHERE id = $1', [row.id]);
      const session = await createSession(client, {
        userId: row.id, workspaceId: row.workspace_id, ip: clientIp(req), userAgent: req.get('user-agent') || '',
      });
      await client.query("SELECT set_config('app.workspace_id', $1, true)", [row.workspace_id]);
      await client.query("SELECT set_config('app.user_id', $1, true)", [row.id]);
      await logAudit(client, authFromUserRow(row, session.id, session.csrfTokenHash), 'auth.login', {
        targetType: 'session', targetId: session.id, ipHash,
      });
      return { session, row };
    });

    setAuthCookies(res, result.session.sessionToken, result.session.csrfToken);
    return res.json(authResponse(authFromUserRow(result.row, result.session.id, result.session.csrfTokenHash), result.session.csrfToken));
  } catch (err) {
    return next(err);
  }
});

router.post('/auth/mfa/verify', async (req, res, next) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const pending = verifySignedToken(body.pendingToken, config.appSecret);
    if (!pending || pending.purpose !== 'mfa') return fail(res, 400, 'Your sign-in challenge has expired. Please sign in again.');
    const userId = pending.userId;
    const ipHash = hashIp(clientIp(req));
    if (!(await enforceRateLimit(req, res, `mfa:${hashIp(`${userId}:${Date.now()}`.slice(0, 0) + clientIp(req))}`, 10, 300))) return;

    const row = await authTransaction(async (client) => {
      const { rows } = await client.query(
        `SELECT u.*, m.workspace_id, m.role AS membership_role, w.name AS workspace_name, w.slug AS workspace_slug, w.is_demo
         FROM users u JOIN memberships m ON m.user_id = u.id JOIN workspaces w ON w.id = m.workspace_id
         WHERE u.id = $1 AND w.id = $2 LIMIT 1`,
        [userId, pending.workspaceId],
      );
      return rows[0] || null;
    });
    if (!row || !row.mfa_enabled) return fail(res, 400, 'Two-factor authentication is not enabled for this account.');
    const secret = decryptSecret(row.mfa_secret_encrypted);
    if (!verifyTotp(secret, body.code)) return fail(res, 401, 'Invalid authentication code.', { code: 'Enter the current 6-digit code' });

    const result = await authTransaction(async (client) => {
      await client.query('UPDATE users SET last_login_at = now() WHERE id = $1', [row.id]);
      const session = await createSession(client, {
        userId: row.id, workspaceId: row.workspace_id, ip: clientIp(req), userAgent: req.get('user-agent') || '',
      });
      await client.query("SELECT set_config('app.workspace_id', $1, true)", [row.workspace_id]);
      await client.query("SELECT set_config('app.user_id', $1, true)", [row.id]);
      await logAudit(client, authFromUserRow(row, session.id, session.csrfTokenHash), 'auth.login_mfa', {
        targetType: 'session', targetId: session.id, ipHash,
      });
      return { session, row };
    });
    setAuthCookies(res, result.session.sessionToken, result.session.csrfToken);
    return res.json(authResponse(authFromUserRow(result.row, result.session.id, result.session.csrfTokenHash), result.session.csrfToken));
  } catch (err) {
    return next(err);
  }
});

router.post('/auth/logout', optionalAuth, async (req, res, next) => {
  try {
    if (req.auth && !csrfIsValid(req, req.auth)) {
      return fail(res, 403, 'Invalid or missing CSRF token.');
    }
    const sessionToken = readCookie(req, SESSION_COOKIE);
    if (req.auth) {
      const auth = req.auth;
      await withWorkspace(auth.workspaceId, auth.user.id, async (client) => {
        await logAudit(client, auth, 'auth.logout', { targetType: 'session', targetId: auth.sessionId, ipHash: hashIp(clientIp(req)) });
        await client.query('UPDATE sessions SET revoked_at = now() WHERE id = $1', [auth.sessionId]);
      });
    } else if (sessionToken) {
      await revokeSessionByToken(sessionToken);
    }
    clearAuthCookies(res);
    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

router.get('/auth/me', requireAuth, (req, res) => {
  res.json({
    ...authResponse(req.auth, readCookie(req, CSRF_COOKIE) || ''),
    expiresAt: null,
  });
});

router.patch('/auth/profile', requireAuth, async (req, res, next) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const fields = {};
    const nextName = body.name !== undefined ? String(body.name).trim() : req.auth.user.name;
    const nextEmail = body.email !== undefined ? normalizeEmail(body.email) : req.auth.user.email;
    if (nextName.length < 2 || nextName.length > 80) fields.name = 'Name must be 2–80 characters';
    if (!EMAIL_RE.test(nextEmail) || nextEmail.length > 254) fields.email = 'Enter a valid email address';
    if (Object.keys(fields).length) return fail(res, 400, 'Please check the form and try again.', fields);

    const result = await withWorkspace(req.workspaceId, req.auth.user.id, async (client) => {
      const taken = await client.query('SELECT 1 FROM users WHERE lower(email) = lower($1) AND id <> $2', [nextEmail, req.auth.user.id]);
      if (taken.rowCount) return { conflict: true };
      await client.query(
        'UPDATE users SET name = $1, email = $2, updated_at = now() WHERE id = $3',
        [nextName, nextEmail, req.auth.user.id],
      );
      await logActivity(client, req.workspaceId, 'settings', 'Account profile updated', nextName);
      await logAudit(client, req.auth, 'account.profile_updated', { targetType: 'user', targetId: req.auth.user.id });
      return { ok: true };
    });
    if (result.conflict) return fail(res, 409, 'That email is already in use.', { email: 'That email is already in use.' });
    return res.json({
      user: publicUser({ ...req.auth.user, name: nextName, email: nextEmail }),
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/auth/password', requireAuth, async (req, res, next) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
    const fields = {};
    if (!currentPassword) fields.currentPassword = 'Current password is required';
    if (!newPassword) fields.newPassword = 'New password is required';
    else {
      const passwordError = validateNewPassword(newPassword);
      if (passwordError) fields.newPassword = passwordError;
    }
    if (Object.keys(fields).length) return fail(res, 400, 'Please check the form and try again.', fields);

    const result = await withWorkspace(req.workspaceId, req.auth.user.id, async (client) => {
      const { rows } = await client.query('SELECT id, password_hash FROM users WHERE id = $1', [req.auth.user.id]);
      if (!rows[0]) return { missing: true };
      const valid = await verifyPassword(currentPassword, rows[0].password_hash);
      if (!valid) return { invalidCurrent: true };
      const newHash = await hashPassword(newPassword);
      await client.query('UPDATE users SET password_hash = $1, updated_at = now() WHERE id = $2', [newHash, req.auth.user.id]);
      await client.query(
        'UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND workspace_id = $2 AND id <> $3 AND revoked_at IS NULL',
        [req.auth.user.id, req.workspaceId, req.auth.sessionId],
      );
      await logActivity(client, req.workspaceId, 'settings', 'Account password changed', req.auth.user.name);
      await logAudit(client, req.auth, 'account.password_changed', { targetType: 'user', targetId: req.auth.user.id });
      return { ok: true };
    });
    if (result.missing) return fail(res, 404, 'Account not found.');
    if (result.invalidCurrent) {
      return fail(res, 400, 'Your current password is incorrect.', { currentPassword: 'Your current password is incorrect.' });
    }
    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

router.post('/auth/forgot-password', async (req, res, next) => {
  try {
    const email = normalizeEmail(req.body?.email);
    const ipHash = hashIp(clientIp(req));
    if (!(await enforceRateLimit(req, res, `forgot:${ipHash}`, 10, 900))) return;
    if (!EMAIL_RE.test(email)) return fail(res, 400, 'Please enter a valid email address.', { email: 'Enter a valid email address' });

    const devToken = await authTransaction(async (client) => {
      const row = await findUserForAuth(client, email);
      if (!row) return null;
      const token = await issueToken(client, row.id, 'reset_password', 60 * 60 * 1000);
      await client.query("SELECT set_config('app.workspace_id', $1, true)", [row.workspace_id]);
      await client.query("SELECT set_config('app.user_id', $1, true)", [row.id]);
      await logAudit(client, authFromUserRow(row, '', ''), 'auth.password_reset_requested', { targetType: 'user', targetId: row.id, ipHash });
      return token;
    });
    const payload = { ok: true, message: 'If that email is registered, a password reset link has been issued.' };
    return res.json({ ...payload, ...emailDevPayload({ devToken }) });
  } catch (err) {
    return next(err);
  }
});

router.post('/auth/reset-password', async (req, res, next) => {
  try {
    const token = typeof req.body?.token === 'string' ? req.body.token : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    const ipHash = hashIp(clientIp(req));
    if (!(await enforceRateLimit(req, res, `reset:${ipHash}`, 15, 900))) return;
    if (!token) return fail(res, 400, 'This reset link is invalid or has expired.');
    const passwordError = validateNewPassword(newPassword);
    if (passwordError) return fail(res, 400, 'Please check the form and try again.', { newPassword: passwordError });

    const result = await authTransaction(async (client) => {
      const { rows } = await client.query(
        `SELECT t.id, t.user_id, u.email, u.name, m.workspace_id, m.role AS membership_role,
                w.name AS workspace_name, w.slug AS workspace_slug, w.is_demo
         FROM auth_tokens t
         JOIN users u ON u.id = t.user_id
         JOIN memberships m ON m.user_id = u.id
         JOIN workspaces w ON w.id = m.workspace_id
         WHERE t.token_hash = $1 AND t.purpose = 'reset_password' AND t.consumed_at IS NULL AND t.expires_at > now()
         ORDER BY m.created_at ASC LIMIT 1`,
        [sha256Hex(token)],
      );
      const row = rows[0];
      if (!row) return { invalid: true };
      const newHash = await hashPassword(newPassword);
      await client.query('UPDATE auth_tokens SET consumed_at = now() WHERE id = $1', [row.id]);
      await client.query('UPDATE users SET password_hash = $1, updated_at = now() WHERE id = $2', [newHash, row.user_id]);
      await client.query('UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [row.user_id]);
      await client.query("SELECT set_config('app.workspace_id', $1, true)", [row.workspace_id]);
      await client.query("SELECT set_config('app.user_id', $1, true)", [row.user_id]);
      await logAudit(client, { workspaceId: row.workspace_id, user: { id: row.user_id, name: row.name, email: row.email } }, 'auth.password_reset_completed', {
        targetType: 'user', targetId: row.user_id, ipHash,
      });
      return { ok: true };
    });
    if (result.invalid) return fail(res, 400, 'This reset link is invalid or has expired.');
    clearAuthCookies(res);
    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

router.post('/auth/verify-email', async (req, res, next) => {
  try {
    const token = typeof req.body?.token === 'string' ? req.body.token : '';
    if (!token) return fail(res, 400, 'This verification link is invalid or has expired.');
    const result = await authTransaction(async (client) => {
      const { rows } = await client.query(
        `SELECT t.id, t.user_id, u.email, u.name, m.workspace_id
         FROM auth_tokens t
         JOIN users u ON u.id = t.user_id
         JOIN memberships m ON m.user_id = u.id
         WHERE t.token_hash = $1 AND t.purpose = 'verify_email' AND t.consumed_at IS NULL AND t.expires_at > now()
         ORDER BY m.created_at ASC LIMIT 1`,
        [sha256Hex(token)],
      );
      const row = rows[0];
      if (!row) return { invalid: true };
      await client.query('UPDATE auth_tokens SET consumed_at = now() WHERE id = $1', [row.id]);
      await client.query('UPDATE users SET email_verified_at = COALESCE(email_verified_at, now()), updated_at = now() WHERE id = $1', [row.user_id]);
      await client.query("SELECT set_config('app.workspace_id', $1, true)", [row.workspace_id]);
      await client.query("SELECT set_config('app.user_id', $1, true)", [row.user_id]);
      await logAudit(client, { workspaceId: row.workspace_id, user: { id: row.user_id, name: row.name, email: row.email } }, 'auth.email_verified', {
        targetType: 'user', targetId: row.user_id,
      });
      return { ok: true, email: row.email };
    });
    if (result.invalid) return fail(res, 400, 'This verification link is invalid or has expired.');
    return res.json({ ok: true, email: result.email });
  } catch (err) {
    return next(err);
  }
});

router.post('/auth/resend-verification', async (req, res, next) => {
  try {
    const email = normalizeEmail(req.body?.email);
    const ipHash = hashIp(clientIp(req));
    if (!(await enforceRateLimit(req, res, `resend-verify:${ipHash}`, 10, 900))) return;
    if (!EMAIL_RE.test(email)) return fail(res, 400, 'Please enter a valid email address.', { email: 'Enter a valid email address' });
    const devToken = await authTransaction(async (client) => {
      const row = await findUserForAuth(client, email);
      if (!row || row.email_verified_at) return null;
      const token = await issueToken(client, row.id, 'verify_email', 24 * 3600 * 1000);
      await client.query("SELECT set_config('app.workspace_id', $1, true)", [row.workspace_id]);
      await client.query("SELECT set_config('app.user_id', $1, true)", [row.id]);
      await logAudit(client, authFromUserRow(row, '', ''), 'auth.verification_resent', { targetType: 'user', targetId: row.id, ipHash });
      return token;
    });
    return res.json({ ok: true, ...emailDevPayload({ devToken }) });
  } catch (err) {
    return next(err);
  }
});

router.post('/auth/mfa/setup', requireAuth, async (req, res, next) => {
  try {
    const result = await withWorkspace(req.workspaceId, req.auth.user.id, async (client) => {
      const { rows } = await client.query('SELECT mfa_enabled, mfa_secret_encrypted FROM users WHERE id = $1', [req.auth.user.id]);
      if (!rows[0]) return { missing: true };
      if (rows[0].mfa_enabled) return { alreadyEnabled: true };
      const secret = generateTotpSecret();
      await client.query('UPDATE users SET mfa_pending_secret_encrypted = $1, updated_at = now() WHERE id = $2', [encryptSecret(secret), req.auth.user.id]);
      await logAudit(client, req.auth, 'mfa.setup_started', { targetType: 'user', targetId: req.auth.user.id });
      return { secret, otpauthUrl: otpauthUrl(secret, req.auth.user.email) };
    });
    if (result.missing) return fail(res, 404, 'Account not found.');
    if (result.alreadyEnabled) return fail(res, 409, 'Two-factor authentication is already enabled.');
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

router.post('/auth/mfa/enable', requireAuth, async (req, res, next) => {
  try {
    const result = await withWorkspace(req.workspaceId, req.auth.user.id, async (client) => {
      const { rows } = await client.query('SELECT mfa_pending_secret_encrypted FROM users WHERE id = $1', [req.auth.user.id]);
      const pending = rows[0]?.mfa_pending_secret_encrypted;
      if (!pending) return { invalid: true };
      const secret = decryptSecret(pending);
      if (!verifyTotp(secret, req.body?.code)) return { badCode: true };
      await client.query(
        `UPDATE users SET mfa_enabled = true, mfa_secret_encrypted = $1, mfa_pending_secret_encrypted = NULL, updated_at = now() WHERE id = $2`,
        [pending, req.auth.user.id],
      );
      await logAudit(client, req.auth, 'mfa.enabled', { targetType: 'user', targetId: req.auth.user.id });
      return { ok: true };
    });
    if (result.invalid) return fail(res, 400, 'Start two-factor setup first.');
    if (result.badCode) return fail(res, 400, 'Invalid authentication code.', { code: 'Enter the current 6-digit code' });
    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

router.post('/auth/mfa/disable', requireAuth, async (req, res, next) => {
  try {
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const code = req.body?.code;
    const result = await withWorkspace(req.workspaceId, req.auth.user.id, async (client) => {
      const { rows } = await client.query('SELECT password_hash, mfa_enabled, mfa_secret_encrypted FROM users WHERE id = $1', [req.auth.user.id]);
      const row = rows[0];
      if (!row) return { missing: true };
      if (!row.mfa_enabled) return { ok: true };
      if (!(await verifyPassword(password, row.password_hash))) return { badPassword: true };
      const secret = decryptSecret(row.mfa_secret_encrypted);
      if (!verifyTotp(secret, code)) return { badCode: true };
      await client.query(
        'UPDATE users SET mfa_enabled = false, mfa_secret_encrypted = NULL, mfa_pending_secret_encrypted = NULL, updated_at = now() WHERE id = $1',
        [req.auth.user.id],
      );
      await logAudit(client, req.auth, 'mfa.disabled', { targetType: 'user', targetId: req.auth.user.id });
      return { ok: true };
    });
    if (result.missing) return fail(res, 404, 'Account not found.');
    if (result.badPassword) return fail(res, 400, 'Your password is incorrect.', { password: 'Your password is incorrect.' });
    if (result.badCode) return fail(res, 400, 'Invalid authentication code.', { code: 'Enter the current 6-digit code' });
    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

router.get('/auth/sessions', requireAuth, async (req, res, next) => {
  try {
    const items = await withWorkspace(req.workspaceId, req.auth.user.id, async (client) => {
      const { rows } = await client.query(
        `SELECT id, created_at, expires_at, revoked_at, user_agent
         FROM sessions WHERE user_id = $1 AND workspace_id = $2
         ORDER BY created_at DESC`,
        [req.auth.user.id, req.workspaceId],
      );
      return rows.map((r) => ({
        id: r.id,
        createdAt: asIso(r.created_at),
        expiresAt: asIso(r.expires_at),
        revokedAt: asIso(r.revoked_at),
        current: r.id === req.auth.sessionId,
        userAgent: r.user_agent || '',
      }));
    });
    res.json({ items });
  } catch (err) {
    return next(err);
  }
});

router.delete('/auth/sessions/:id', requireAuth, async (req, res, next) => {
  try {
    const revoked = await withWorkspace(req.workspaceId, req.auth.user.id, async (client) => {
      const { rowCount, rows } = await client.query(
        `UPDATE sessions SET revoked_at = now()
         WHERE id = $1 AND user_id = $2 AND workspace_id = $3 AND revoked_at IS NULL
         RETURNING id`,
        [req.params.id, req.auth.user.id, req.workspaceId],
      );
      if (!rowCount) return false;
      await logAudit(client, req.auth, 'session.revoked', { targetType: 'session', targetId: rows[0].id });
      return true;
    });
    if (!revoked) return fail(res, 404, 'Session not found.');
    if (req.params.id === req.auth.sessionId) clearAuthCookies(res);
    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

router.post('/auth/sessions/revoke-others', requireAuth, async (req, res, next) => {
  try {
    const count = await withWorkspace(req.workspaceId, req.auth.user.id, async (client) => {
      const { rowCount } = await client.query(
        `UPDATE sessions SET revoked_at = now()
         WHERE user_id = $1 AND workspace_id = $2 AND id <> $3 AND revoked_at IS NULL`,
        [req.auth.user.id, req.workspaceId, req.auth.sessionId],
      );
      await logAudit(client, req.auth, 'session.revoked_others', { metadata: { count: rowCount } });
      return rowCount;
    });
    res.json({ ok: true, revoked: count });
  } catch (err) {
    return next(err);
  }
});

router.get('/audit-logs', requireAuth, async (req, res, next) => {
  try {
    if (!hasRole(req.auth, 'owner', 'admin')) return denyRole(res);
    const items = await withWorkspace(req.workspaceId, req.auth.user.id, async (client) => {
      const { rows } = await client.query(
        `SELECT id, actor_name, actor_email, action, target_type, target_id, metadata, created_at
         FROM audit_logs WHERE workspace_id = $1 ORDER BY created_at DESC LIMIT 100`,
        [req.workspaceId],
      );
      return rows.map((r) => ({
        id: r.id,
        actorName: r.actor_name,
        actorEmail: r.actor_email,
        action: r.action,
        targetType: r.target_type,
        targetId: r.target_id,
        metadata: r.metadata,
        createdAt: asIso(r.created_at),
      }));
    });
    res.json({ items });
  } catch (err) {
    return next(err);
  }
});

/* ------------------------------- team ------------------------------- */

router.get('/team', requireAuth, async (req, res, next) => {
  try {
    const items = await withWorkspace(req.workspaceId, req.auth.user.id, async (client) => {
      const { rows } = await client.query('SELECT id, name, role FROM staff WHERE workspace_id = $1 ORDER BY created_at ASC', [req.workspaceId]);
      return rows;
    });
    res.json({ items });
  } catch (err) {
    return next(err);
  }
});

/* ------------------------------- dashboard ------------------------------- */

router.get('/dashboard', requireAuth, async (req, res, next) => {
  try {
    const data = await withWorkspace(req.workspaceId, req.auth.user.id, (client) => dashboardData(client, req.workspaceId));
    res.json(data);
  } catch (err) {
    return next(err);
  }
});

/* ------------------------------- properties ------------------------------- */

const propertySpec = {
  name: { label: 'Property name', type: 'string', required: true, min: 2, max: 80 },
  code: { label: 'Property code', type: 'string', required: true, min: 2, max: 12 },
  type: { label: 'Property type', type: 'enum', required: true, values: ENUMS.propertyType },
  status: { label: 'Status', type: 'enum', required: true, values: ENUMS.propertyStatus },
  address: { label: 'Address', type: 'string', max: 160 },
  city: { label: 'City', type: 'string', required: true, min: 2, max: 60 },
  country: { label: 'Country', type: 'string', required: true, min: 2, max: 60 },
  bedrooms: { label: 'Bedrooms', type: 'number', required: true, integer: true, min: 0, max: 30 },
  bathrooms: { label: 'Bathrooms', type: 'number', required: true, min: 0, max: 20 },
  maxGuests: { label: 'Max guests', type: 'number', required: true, integer: true, min: 1, max: 60 },
  nightlyRate: { label: 'Nightly rate', type: 'number', required: true, min: 1, max: 100000 },
  notes: { label: 'Notes', type: 'string', max: 600 },
};

router.get('/properties', requireAuth, async (req, res, next) => {
  try {
    const items = await withWorkspace(req.workspaceId, req.auth.user.id, async (client) => {
      const { rows } = await client.query(
        `SELECT p.*,
          (SELECT count(*)::int FROM bookings b
            WHERE b.workspace_id = p.workspace_id AND b.property_id = p.id
              AND b.status NOT IN ('cancelled', 'checked_out') AND b.check_out >= CURRENT_DATE) AS upcoming_stays,
          ((SELECT count(*)::int FROM cleaning_tasks t
            WHERE t.workspace_id = p.workspace_id AND t.property_id = p.id AND t.status <> 'done')
           + (SELECT count(*)::int FROM maintenance_tickets m
            WHERE m.workspace_id = p.workspace_id AND m.property_id = p.id AND m.status <> 'resolved')) AS open_tasks
         FROM properties p WHERE p.workspace_id = $1 ORDER BY p.created_at ASC, p.id ASC`,
        [req.workspaceId],
      );
      return rows.map((r) => ({
        ...mapProperty(r),
        stats: { upcomingStays: r.upcoming_stays, openTasks: r.open_tasks },
      }));
    });
    res.json({ items });
  } catch (err) {
    return next(err);
  }
});

router.post('/properties', requireAuth, async (req, res, next) => {
  try {
    if (!canManage(req.auth)) return denyRole(res);
    const { out, errors, ok } = validate(req.body, propertySpec);
    if (!ok || Object.keys(errors).length) return fail(res, 400, 'Please check the form and try again.', errors);
    const result = await withWorkspace(req.workspaceId, req.auth.user.id, async (client) => {
      const dup = await client.query('SELECT 1 FROM properties WHERE workspace_id = $1 AND lower(code) = lower($2)', [req.workspaceId, out.code]);
      if (dup.rowCount) return { conflict: true };
      const id = newId('prp');
      const now = new Date();
      const { rows } = await client.query(
        `INSERT INTO properties
          (id, workspace_id, name, code, type, status, address, city, country, bedrooms, bathrooms,
           max_guests, nightly_rate, notes, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$15) RETURNING *`,
        [id, req.workspaceId, out.name, out.code, out.type, out.status, out.address || '', out.city, out.country,
          out.bedrooms, out.bathrooms, out.maxGuests, out.nightlyRate, out.notes || '', now],
      );
      await logActivity(client, req.workspaceId, 'property', `Property added — ${out.name} (${out.status})`, req.auth.user.name);
      await logAudit(client, req.auth, 'property.created', { targetType: 'property', targetId: id });
      return { row: rows[0] };
    });
    if (result.conflict) return fail(res, 400, 'Please check the form and try again.', { code: 'That property code is already in use' });
    return res.status(201).json({ item: mapProperty(result.row) });
  } catch (err) {
    return next(err);
  }
});

router.patch('/properties/:id', requireAuth, async (req, res, next) => {
  try {
    if (!canManage(req.auth)) return denyRole(res);
    const { out, errors, ok } = validate(req.body, optional(propertySpec));
    if (!ok || Object.keys(errors).length) return fail(res, 400, 'Please check the form and try again.', errors);
    const result = await withWorkspace(req.workspaceId, req.auth.user.id, async (client) => {
      const existing = await findProperty(client, req.workspaceId, req.params.id);
      if (!existing) return { missing: true };
      if (out.code) {
        const dup = await client.query(
          'SELECT 1 FROM properties WHERE workspace_id = $1 AND lower(code) = lower($2) AND id <> $3',
          [req.workspaceId, out.code, req.params.id],
        );
        if (dup.rowCount) return { conflict: true };
      }
      const next = { ...mapProperty(existing), ...out };
      const { rows } = await client.query(
        `UPDATE properties SET name=$1, code=$2, type=$3, status=$4, address=$5, city=$6, country=$7,
           bedrooms=$8, bathrooms=$9, max_guests=$10, nightly_rate=$11, notes=$12, updated_at=now()
         WHERE workspace_id=$13 AND id=$14 RETURNING *`,
        [next.name, next.code, next.type, next.status, next.address || '', next.city, next.country,
          next.bedrooms, next.bathrooms, next.maxGuests, next.nightlyRate, next.notes || '', req.workspaceId, req.params.id],
      );
      await logActivity(client, req.workspaceId, 'property', `Property updated — ${next.name}`, req.auth.user.name);
      await logAudit(client, req.auth, 'property.updated', { targetType: 'property', targetId: req.params.id });
      return { row: rows[0] };
    });
    if (result.missing) return fail(res, 404, 'Property not found.');
    if (result.conflict) return fail(res, 400, 'Please check the form and try again.', { code: 'That property code is already in use' });
    return res.json({ item: mapProperty(result.row) });
  } catch (err) {
    return next(err);
  }
});

router.delete('/properties/:id', requireAuth, async (req, res, next) => {
  try {
    if (!canDelete(req.auth)) return denyRole(res);
    const result = await withWorkspace(req.workspaceId, req.auth.user.id, async (client) => {
      const existing = await findProperty(client, req.workspaceId, req.params.id);
      if (!existing) return { missing: true };
      await client.query('DELETE FROM inventory_items WHERE workspace_id = $1 AND property_id = $2', [req.workspaceId, req.params.id]);
      await client.query('DELETE FROM properties WHERE workspace_id = $1 AND id = $2', [req.workspaceId, req.params.id]);
      await logActivity(client, req.workspaceId, 'property', `Property removed — ${existing.name} and related records`, req.auth.user.name);
      await logAudit(client, req.auth, 'property.deleted', { targetType: 'property', targetId: req.params.id, metadata: { name: existing.name } });
      return { ok: true };
    });
    if (result.missing) return fail(res, 404, 'Property not found.');
    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

/* ------------------------------- bookings ------------------------------- */

const bookingSpec = {
  propertyId: { label: 'Property', type: 'string', required: true, max: 60 },
  guestName: { label: 'Guest name', type: 'string', required: true, min: 2, max: 80 },
  guestEmail: { label: 'Guest email', type: 'string', max: 120, email: true },
  checkIn: { label: 'Check-in date', type: 'date', required: true },
  checkOut: { label: 'Check-out date', type: 'date', required: true },
  guests: { label: 'Guests', type: 'number', required: true, integer: true, min: 1, max: 40 },
  source: { label: 'Source', type: 'enum', required: true, values: ENUMS.bookingSource },
  status: { label: 'Status', type: 'enum', required: true, values: ENUMS.bookingStatus },
  totalAmount: { label: 'Total amount', type: 'number', required: true, min: 0, max: 500000 },
  notes: { label: 'Notes', type: 'string', max: 600 },
};

function checkBookingCross(property, merged, errors) {
  if (!property) {
    errors.propertyId = 'Select an existing property';
    return;
  }
  if (merged.checkIn && merged.checkOut && merged.checkOut <= merged.checkIn) {
    errors.checkOut = 'Check-out must be after check-in';
  }
  if (merged.guests && merged.guests > property.max_guests) {
    errors.guests = `${property.name} sleeps a maximum of ${property.max_guests} guests`;
  }
}

router.get('/bookings', requireAuth, async (req, res, next) => {
  try {
    const items = await withWorkspace(req.workspaceId, req.auth.user.id, async (client) => {
      const { rows } = await client.query(
        `SELECT b.*, p.name AS property_name FROM bookings b
         JOIN properties p ON p.id = b.property_id AND p.workspace_id = b.workspace_id
         WHERE b.workspace_id = $1 ORDER BY b.check_in DESC`,
        [req.workspaceId],
      );
      return rows.map(mapBooking);
    });
    res.json({ items });
  } catch (err) {
    return next(err);
  }
});

router.post('/bookings', requireAuth, async (req, res, next) => {
  try {
    if (!canManage(req.auth)) return denyRole(res);
    const { out, errors, ok } = validate(req.body, bookingSpec);
    const result = await withWorkspace(req.workspaceId, req.auth.user.id, async (client) => {
      const property = await findProperty(client, req.workspaceId, out.propertyId);
      const crossErrors = { ...errors };
      checkBookingCross(property, out, crossErrors);
      if (!ok || Object.keys(crossErrors).length) return { validation: crossErrors };
      const id = newId('bkg');
      const { rows } = await client.query(
        `INSERT INTO bookings
          (id, workspace_id, property_id, guest_name, guest_email, check_in, check_out, guests,
           source, status, total_amount, notes, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,now()) RETURNING *`,
        [id, req.workspaceId, out.propertyId, out.guestName, out.guestEmail || '', out.checkIn, out.checkOut,
          out.guests, out.source, out.status, out.totalAmount, out.notes || ''],
      );
      await logActivity(client, req.workspaceId, 'booking', `New booking — ${out.guestName} at ${property.name}`, req.auth.user.name);
      await logAudit(client, req.auth, 'booking.created', { targetType: 'booking', targetId: id });
      return { row: { ...rows[0], property_name: property.name } };
    });
    if (result.validation) return fail(res, 400, 'Please check the form and try again.', result.validation);
    return res.status(201).json({ item: mapBooking(result.row) });
  } catch (err) {
    return next(err);
  }
});

router.patch('/bookings/:id', requireAuth, async (req, res, next) => {
  try {
    if (!canManage(req.auth)) return denyRole(res);
    const { out, errors, ok } = validate(req.body, optional(bookingSpec));
    const result = await withWorkspace(req.workspaceId, req.auth.user.id, async (client) => {
      const { rows: existingRows } = await client.query(
        `SELECT b.*, p.name AS property_name FROM bookings b
         JOIN properties p ON p.id = b.property_id AND p.workspace_id = b.workspace_id
         WHERE b.workspace_id = $1 AND b.id = $2`,
        [req.workspaceId, req.params.id],
      );
      if (!existingRows[0]) return { missing: true };
      const existing = mapBooking(existingRows[0]);
      const merged = { ...existing, ...out };
      const property = await findProperty(client, req.workspaceId, merged.propertyId);
      const crossErrors = { ...errors };
      checkBookingCross(property, merged, crossErrors);
      if (!ok || Object.keys(crossErrors).length) return { validation: crossErrors };
      const { rows } = await client.query(
        `UPDATE bookings SET property_id=$1, guest_name=$2, guest_email=$3, check_in=$4, check_out=$5,
           guests=$6, source=$7, status=$8, total_amount=$9, notes=$10
         WHERE workspace_id=$11 AND id=$12 RETURNING *`,
        [merged.propertyId, merged.guestName, merged.guestEmail || '', merged.checkIn, merged.checkOut,
          merged.guests, merged.source, merged.status, merged.totalAmount, merged.notes || '', req.workspaceId, req.params.id],
      );
      const statusChanged = out.status && out.status !== existing.status;
      if (statusChanged) {
        await logActivity(client, req.workspaceId, 'booking', `Booking ${out.status.replace('_', ' ')} — ${merged.guestName} at ${property.name}`, req.auth.user.name);
      } else {
        await logActivity(client, req.workspaceId, 'booking', `Booking updated — ${merged.guestName}`, req.auth.user.name);
      }
      await logAudit(client, req.auth, 'booking.updated', { targetType: 'booking', targetId: req.params.id });
      return { row: { ...rows[0], property_name: property.name } };
    });
    if (result.missing) return fail(res, 404, 'Booking not found.');
    if (result.validation) return fail(res, 400, 'Please check the form and try again.', result.validation);
    return res.json({ item: mapBooking(result.row) });
  } catch (err) {
    return next(err);
  }
});

router.delete('/bookings/:id', requireAuth, async (req, res, next) => {
  try {
    if (!canDelete(req.auth)) return denyRole(res);
    const result = await withWorkspace(req.workspaceId, req.auth.user.id, async (client) => {
      const { rows } = await client.query('DELETE FROM bookings WHERE workspace_id = $1 AND id = $2 RETURNING guest_name', [req.workspaceId, req.params.id]);
      if (!rows[0]) return { missing: true };
      await logActivity(client, req.workspaceId, 'booking', `Booking removed — ${rows[0].guest_name}`, req.auth.user.name);
      await logAudit(client, req.auth, 'booking.deleted', { targetType: 'booking', targetId: req.params.id });
      return { ok: true };
    });
    if (result.missing) return fail(res, 404, 'Booking not found.');
    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

/* ------------------------------- cleaning ------------------------------- */

const cleaningSpec = {
  propertyId: { label: 'Property', type: 'string', required: true, max: 60 },
  bookingId: { label: 'Linked booking', type: 'string', max: 60 },
  type: { label: 'Task type', type: 'enum', required: true, values: ENUMS.cleaningType },
  scheduledFor: { label: 'Scheduled time', type: 'datetime', required: true },
  assignee: { label: 'Assignee', type: 'string', max: 80 },
  status: { label: 'Status', type: 'enum', required: true, values: ENUMS.cleaningStatus },
  notes: { label: 'Notes', type: 'string', max: 600 },
};

async function checkBookingRef(client, workspaceId, propertyId, bookingId, errors) {
  if (bookingId !== undefined && bookingId !== null && bookingId !== '') {
    const { rows } = await client.query('SELECT property_id FROM bookings WHERE workspace_id = $1 AND id = $2', [workspaceId, bookingId]);
    if (!rows[0]) errors.bookingId = 'Select an existing booking';
    else if (propertyId && rows[0].property_id !== propertyId) errors.bookingId = 'The linked booking belongs to another property';
  }
}

router.get('/cleaning', requireAuth, async (req, res, next) => {
  try {
    const items = await withWorkspace(req.workspaceId, req.auth.user.id, async (client) => {
      const { rows } = await client.query(
        `SELECT t.*, p.name AS property_name FROM cleaning_tasks t
         JOIN properties p ON p.id = t.property_id AND p.workspace_id = t.workspace_id
         WHERE t.workspace_id = $1 ORDER BY t.scheduled_for ASC`,
        [req.workspaceId],
      );
      return rows.map(mapCleaning);
    });
    res.json({ items });
  } catch (err) {
    return next(err);
  }
});

router.post('/cleaning', requireAuth, async (req, res, next) => {
  try {
    if (!hasRole(req.auth, 'owner', 'admin', 'manager', 'staff')) return denyRole(res);
    const { out, errors, ok } = validate(req.body, cleaningSpec);
    const result = await withWorkspace(req.workspaceId, req.auth.user.id, async (client) => {
      const property = await findProperty(client, req.workspaceId, out.propertyId);
      const allErrors = { ...errors };
      if (!property) allErrors.propertyId = 'Select an existing property';
      await checkBookingRef(client, req.workspaceId, out.propertyId, out.bookingId, allErrors);
      if (!ok || Object.keys(allErrors).length) return { validation: allErrors };
      const id = newId('cln');
      const { rows } = await client.query(
        `INSERT INTO cleaning_tasks
          (id, workspace_id, property_id, booking_id, type, scheduled_for, assignee, status, notes, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,now()) RETURNING *`,
        [id, req.workspaceId, out.propertyId, out.bookingId || null, out.type, out.scheduledFor,
          out.assignee || '', out.status, out.notes || ''],
      );
      await logActivity(client, req.workspaceId, 'cleaning', `Cleaning task created — ${property.name}`, req.auth.user.name);
      await logAudit(client, req.auth, 'cleaning.created', { targetType: 'cleaning_task', targetId: id });
      return { row: { ...rows[0], property_name: property.name } };
    });
    if (result.validation) return fail(res, 400, 'Please check the form and try again.', result.validation);
    return res.status(201).json({ item: mapCleaning(result.row) });
  } catch (err) {
    return next(err);
  }
});

router.patch('/cleaning/:id', requireAuth, async (req, res, next) => {
  try {
    if (!hasRole(req.auth, 'owner', 'admin', 'manager', 'staff')) return denyRole(res);
    const { out, errors, ok } = validate(req.body, optional(cleaningSpec));
    const result = await withWorkspace(req.workspaceId, req.auth.user.id, async (client) => {
      const { rows: existingRows } = await client.query(
        `SELECT t.*, p.name AS property_name FROM cleaning_tasks t
         JOIN properties p ON p.id = t.property_id AND p.workspace_id = t.workspace_id
         WHERE t.workspace_id = $1 AND t.id = $2`,
        [req.workspaceId, req.params.id],
      );
      if (!existingRows[0]) return { missing: true };
      const existing = mapCleaning(existingRows[0]);
      const merged = { ...existing, ...out };
      if (out.bookingId === '') merged.bookingId = null;
      const property = await findProperty(client, req.workspaceId, merged.propertyId);
      const allErrors = { ...errors };
      if (!property) allErrors.propertyId = 'Select an existing property';
      await checkBookingRef(client, req.workspaceId, merged.propertyId, merged.bookingId, allErrors);
      if (!ok || Object.keys(allErrors).length) return { validation: allErrors };
      const { rows } = await client.query(
        `UPDATE cleaning_tasks SET property_id=$1, booking_id=$2, type=$3, scheduled_for=$4,
           assignee=$5, status=$6, notes=$7 WHERE workspace_id=$8 AND id=$9 RETURNING *`,
        [merged.propertyId, merged.bookingId || null, merged.type, merged.scheduledFor || existing.scheduledFor,
          merged.assignee || '', merged.status, merged.notes || '', req.workspaceId, req.params.id],
      );
      if (out.status === 'done') {
        await logActivity(client, req.workspaceId, 'cleaning', `Cleaning completed — ${property.name}`, out.assignee || req.auth.user.name);
      } else if (out.status) {
        await logActivity(client, req.workspaceId, 'cleaning', `Cleaning task marked ${out.status.replace('_', ' ')} — ${property.name}`, req.auth.user.name);
      } else {
        await logActivity(client, req.workspaceId, 'cleaning', `Cleaning task updated — ${property.name}`, req.auth.user.name);
      }
      await logAudit(client, req.auth, 'cleaning.updated', { targetType: 'cleaning_task', targetId: req.params.id });
      return { row: { ...rows[0], property_name: property.name } };
    });
    if (result.missing) return fail(res, 404, 'Cleaning task not found.');
    if (result.validation) return fail(res, 400, 'Please check the form and try again.', result.validation);
    return res.json({ item: mapCleaning(result.row) });
  } catch (err) {
    return next(err);
  }
});

router.delete('/cleaning/:id', requireAuth, async (req, res, next) => {
  try {
    if (!hasRole(req.auth, 'owner', 'admin', 'manager')) return denyRole(res);
    const result = await withWorkspace(req.workspaceId, req.auth.user.id, async (client) => {
      const { rows } = await client.query(
        `DELETE FROM cleaning_tasks t WHERE t.workspace_id = $1 AND t.id = $2 RETURNING t.property_id`,
        [req.workspaceId, req.params.id],
      );
      if (!rows[0]) return { missing: true };
      const name = await propertyName(client, req.workspaceId, rows[0].property_id);
      await logActivity(client, req.workspaceId, 'cleaning', `Cleaning task removed — ${name}`, req.auth.user.name);
      await logAudit(client, req.auth, 'cleaning.deleted', { targetType: 'cleaning_task', targetId: req.params.id });
      return { ok: true };
    });
    if (result.missing) return fail(res, 404, 'Cleaning task not found.');
    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

/* ------------------------------- maintenance ------------------------------- */

const maintenanceSpec = {
  propertyId: { label: 'Property', type: 'string', required: true, max: 60 },
  title: { label: 'Issue title', type: 'string', required: true, min: 3, max: 120 },
  category: { label: 'Category', type: 'enum', required: true, values: ENUMS.maintenanceCategory },
  priority: { label: 'Priority', type: 'enum', required: true, values: ENUMS.priority },
  status: { label: 'Status', type: 'enum', required: true, values: ENUMS.maintenanceStatus },
  assignee: { label: 'Assignee', type: 'string', max: 80 },
  estimatedCost: { label: 'Estimated cost', type: 'number', min: 0, max: 100000 },
  reportedAt: { label: 'Reported date', type: 'date' },
  notes: { label: 'Notes', type: 'string', max: 600 },
};

router.get('/maintenance', requireAuth, async (req, res, next) => {
  try {
    const items = await withWorkspace(req.workspaceId, req.auth.user.id, async (client) => {
      const { rows } = await client.query(
        `SELECT m.*, p.name AS property_name FROM maintenance_tickets m
         JOIN properties p ON p.id = m.property_id AND p.workspace_id = m.workspace_id
         WHERE m.workspace_id = $1`,
        [req.workspaceId],
      );
      return rows.map(mapMaintenance).sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || b.reportedAt.localeCompare(a.reportedAt));
    });
    res.json({ items });
  } catch (err) {
    return next(err);
  }
});

router.post('/maintenance', requireAuth, async (req, res, next) => {
  try {
    if (!canManage(req.auth)) return denyRole(res);
    const { out, errors, ok } = validate(req.body, maintenanceSpec);
    const result = await withWorkspace(req.workspaceId, req.auth.user.id, async (client) => {
      const property = await findProperty(client, req.workspaceId, out.propertyId);
      const allErrors = { ...errors };
      if (!property) allErrors.propertyId = 'Select an existing property';
      if (!ok || Object.keys(allErrors).length) return { validation: allErrors };
      const now = new Date();
      const reportedAt = out.reportedAt ? new Date(`${out.reportedAt}T09:00:00`).toISOString() : now;
      const id = newId('mnt');
      const { rows } = await client.query(
        `INSERT INTO maintenance_tickets
          (id, workspace_id, property_id, title, category, priority, status, assignee,
           estimated_cost, reported_at, notes, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
        [id, req.workspaceId, out.propertyId, out.title, out.category, out.priority, out.status,
          out.assignee || '', out.estimatedCost ?? 0, reportedAt, out.notes || '', now],
      );
      await logActivity(client, req.workspaceId, 'maintenance', `Ticket raised — ${out.title} at ${property.name}`, req.auth.user.name);
      await logAudit(client, req.auth, 'maintenance.created', { targetType: 'maintenance_ticket', targetId: id });
      return { row: { ...rows[0], property_name: property.name } };
    });
    if (result.validation) return fail(res, 400, 'Please check the form and try again.', result.validation);
    return res.status(201).json({ item: mapMaintenance(result.row) });
  } catch (err) {
    return next(err);
  }
});

router.patch('/maintenance/:id', requireAuth, async (req, res, next) => {
  try {
    if (!canManage(req.auth)) return denyRole(res);
    const { out, errors, ok } = validate(req.body, optional(maintenanceSpec));
    const result = await withWorkspace(req.workspaceId, req.auth.user.id, async (client) => {
      const { rows: existingRows } = await client.query(
        `SELECT m.*, p.name AS property_name FROM maintenance_tickets m
         JOIN properties p ON p.id = m.property_id AND p.workspace_id = m.workspace_id
         WHERE m.workspace_id = $1 AND m.id = $2`,
        [req.workspaceId, req.params.id],
      );
      if (!existingRows[0]) return { missing: true };
      const existing = mapMaintenance(existingRows[0]);
      const merged = { ...existing, ...out };
      const property = await findProperty(client, req.workspaceId, merged.propertyId);
      const allErrors = { ...errors };
      if (!property) allErrors.propertyId = 'Select an existing property';
      if (!ok || Object.keys(allErrors).length) return { validation: allErrors };
      if (out.reportedAt) merged.reportedAt = new Date(`${out.reportedAt}T09:00:00`).toISOString();
      const { rows } = await client.query(
        `UPDATE maintenance_tickets SET property_id=$1, title=$2, category=$3, priority=$4, status=$5,
           assignee=$6, estimated_cost=$7, reported_at=$8, notes=$9
         WHERE workspace_id=$10 AND id=$11 RETURNING *`,
        [merged.propertyId, merged.title, merged.category, merged.priority, merged.status,
          merged.assignee || '', merged.estimatedCost ?? 0, merged.reportedAt, merged.notes || '', req.workspaceId, req.params.id],
      );
      if (out.status === 'resolved') {
        await logActivity(client, req.workspaceId, 'maintenance', `Ticket resolved — ${merged.title} at ${property.name}`, req.auth.user.name);
      } else {
        await logActivity(client, req.workspaceId, 'maintenance', `Ticket updated — ${merged.title}`, req.auth.user.name);
      }
      await logAudit(client, req.auth, 'maintenance.updated', { targetType: 'maintenance_ticket', targetId: req.params.id });
      return { row: { ...rows[0], property_name: property.name } };
    });
    if (result.missing) return fail(res, 404, 'Maintenance ticket not found.');
    if (result.validation) return fail(res, 400, 'Please check the form and try again.', result.validation);
    return res.json({ item: mapMaintenance(result.row) });
  } catch (err) {
    return next(err);
  }
});

router.delete('/maintenance/:id', requireAuth, async (req, res, next) => {
  try {
    if (!canDelete(req.auth)) return denyRole(res);
    const result = await withWorkspace(req.workspaceId, req.auth.user.id, async (client) => {
      const { rows } = await client.query(
        'DELETE FROM maintenance_tickets WHERE workspace_id = $1 AND id = $2 RETURNING title, property_id',
        [req.workspaceId, req.params.id],
      );
      if (!rows[0]) return { missing: true };
      await logActivity(client, req.workspaceId, 'maintenance', `Ticket removed — ${rows[0].title}`, req.auth.user.name);
      await logAudit(client, req.auth, 'maintenance.deleted', { targetType: 'maintenance_ticket', targetId: req.params.id });
      return { ok: true };
    });
    if (result.missing) return fail(res, 404, 'Maintenance ticket not found.');
    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

/* ------------------------------- inventory ------------------------------- */

const inventorySpec = {
  propertyId: { label: 'Property', type: 'string', max: 60 },
  name: { label: 'Item name', type: 'string', required: true, min: 2, max: 80 },
  category: { label: 'Category', type: 'enum', required: true, values: ENUMS.inventoryCategory },
  quantity: { label: 'Quantity', type: 'number', required: true, integer: true, min: 0, max: 100000 },
  unit: { label: 'Unit', type: 'string', required: true, min: 1, max: 16 },
  parLevel: { label: 'Par level', type: 'number', required: true, integer: true, min: 0, max: 100000 },
  unitCost: { label: 'Unit cost', type: 'number', required: true, min: 0, max: 100000 },
  supplier: { label: 'Supplier', type: 'string', max: 80 },
};

router.get('/inventory', requireAuth, async (req, res, next) => {
  try {
    const items = await withWorkspace(req.workspaceId, req.auth.user.id, async (client) => {
      const { rows } = await client.query(
        `SELECT i.*, p.name AS property_name FROM inventory_items i
         LEFT JOIN properties p ON p.id = i.property_id AND p.workspace_id = i.workspace_id
         WHERE i.workspace_id = $1`,
        [req.workspaceId],
      );
      return rows.map(mapInventory).sort((a, b) => a.name.localeCompare(b.name));
    });
    res.json({ items });
  } catch (err) {
    return next(err);
  }
});

router.post('/inventory', requireAuth, async (req, res, next) => {
  try {
    if (!canManage(req.auth)) return denyRole(res);
    const { out, errors, ok } = validate(req.body, inventorySpec);
    const result = await withWorkspace(req.workspaceId, req.auth.user.id, async (client) => {
      let prop = null;
      const allErrors = { ...errors };
      if (out.propertyId) {
        prop = await findProperty(client, req.workspaceId, out.propertyId);
        if (!prop) allErrors.propertyId = 'Select an existing property';
      }
      if (!ok || Object.keys(allErrors).length) return { validation: allErrors };
      const id = newId('inv');
      const { rows } = await client.query(
        `INSERT INTO inventory_items
          (id, workspace_id, property_id, name, category, quantity, unit, par_level, unit_cost, supplier, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,now()) RETURNING *`,
        [id, req.workspaceId, out.propertyId || null, out.name, out.category, out.quantity, out.unit,
          out.parLevel, out.unitCost, out.supplier || ''],
      );
      await logActivity(client, req.workspaceId, 'inventory', `Stock item added — ${out.name}`, req.auth.user.name);
      await logAudit(client, req.auth, 'inventory.created', { targetType: 'inventory_item', targetId: id });
      return { row: { ...rows[0], property_name: prop?.name || null } };
    });
    if (result.validation) return fail(res, 400, 'Please check the form and try again.', result.validation);
    return res.status(201).json({ item: mapInventory(result.row) });
  } catch (err) {
    return next(err);
  }
});

router.patch('/inventory/:id', requireAuth, async (req, res, next) => {
  try {
    if (!canManage(req.auth)) return denyRole(res);
    const { out, errors, ok } = validate(req.body, optional(inventorySpec));
    const result = await withWorkspace(req.workspaceId, req.auth.user.id, async (client) => {
      const { rows: existingRows } = await client.query(
        `SELECT i.*, p.name AS property_name FROM inventory_items i
         LEFT JOIN properties p ON p.id = i.property_id AND p.workspace_id = i.workspace_id
         WHERE i.workspace_id = $1 AND i.id = $2`,
        [req.workspaceId, req.params.id],
      );
      if (!existingRows[0]) return { missing: true };
      const existing = mapInventory(existingRows[0]);
      const merged = { ...existing, ...out };
      let prop = null;
      const allErrors = { ...errors };
      if (merged.propertyId) {
        prop = await findProperty(client, req.workspaceId, merged.propertyId);
        if (!prop) allErrors.propertyId = 'Select an existing property';
      }
      if (!ok || Object.keys(allErrors).length) return { validation: allErrors };
      const { rows } = await client.query(
        `UPDATE inventory_items SET property_id=$1, name=$2, category=$3, quantity=$4, unit=$5,
           par_level=$6, unit_cost=$7, supplier=$8, updated_at=now()
         WHERE workspace_id=$9 AND id=$10 RETURNING *`,
        [merged.propertyId || null, merged.name, merged.category, merged.quantity, merged.unit,
          merged.parLevel, merged.unitCost, merged.supplier || '', req.workspaceId, req.params.id],
      );
      if (Object.keys(out).length > 1 || (Object.keys(out).length === 1 && !('updatedAt' in out))) {
        await logActivity(client, req.workspaceId, 'inventory', `Stock updated — ${merged.name} (${merged.quantity} ${merged.unit})`, req.auth.user.name);
      }
      await logAudit(client, req.auth, 'inventory.updated', { targetType: 'inventory_item', targetId: req.params.id });
      return { row: { ...rows[0], property_name: prop?.name || null } };
    });
    if (result.missing) return fail(res, 404, 'Inventory item not found.');
    if (result.validation) return fail(res, 400, 'Please check the form and try again.', result.validation);
    return res.json({ item: mapInventory(result.row) });
  } catch (err) {
    return next(err);
  }
});

router.delete('/inventory/:id', requireAuth, async (req, res, next) => {
  try {
    if (!canDelete(req.auth)) return denyRole(res);
    const result = await withWorkspace(req.workspaceId, req.auth.user.id, async (client) => {
      const { rows } = await client.query(
        'DELETE FROM inventory_items WHERE workspace_id = $1 AND id = $2 RETURNING name',
        [req.workspaceId, req.params.id],
      );
      if (!rows[0]) return { missing: true };
      await logActivity(client, req.workspaceId, 'inventory', `Stock item removed — ${rows[0].name}`, req.auth.user.name);
      await logAudit(client, req.auth, 'inventory.deleted', { targetType: 'inventory_item', targetId: req.params.id });
      return { ok: true };
    });
    if (result.missing) return fail(res, 404, 'Inventory item not found.');
    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
});

/* ------------------------------- settings ------------------------------- */

router.get('/settings', requireAuth, async (req, res, next) => {
  try {
    const settings = await withWorkspace(req.workspaceId, req.auth.user.id, async (client) => {
      const { rows } = await client.query('SELECT settings FROM workspaces WHERE id = $1', [req.workspaceId]);
      return rows[0]?.settings || defaultSettings(req.auth.user.email);
    });
    res.json({ settings });
  } catch (err) {
    return next(err);
  }
});

router.patch('/settings', requireAuth, async (req, res, next) => {
  try {
    if (!hasRole(req.auth, 'owner', 'admin')) return denyRole(res);
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const result = await withWorkspace(req.workspaceId, req.auth.user.id, async (client) => {
      const { rows } = await client.query('SELECT settings FROM workspaces WHERE id = $1', [req.workspaceId]);
      const s = { ...defaultSettings(req.auth.user.email), ...(rows[0]?.settings || {}) };
      s.notifications = { ...defaultSettings().notifications, ...(s.notifications || {}) };
      s.operations = { ...defaultSettings().operations, ...(s.operations || {}) };
      const errors = {};
      if (body.orgName !== undefined) {
        const v = String(body.orgName).trim();
        if (v.length < 2 || v.length > 80) errors.orgName = 'Organisation name must be 2–80 characters';
        else s.orgName = v;
      }
      if (body.contactEmail !== undefined) {
        const v = String(body.contactEmail).trim();
        if (!EMAIL_RE.test(v)) errors.contactEmail = 'Enter a valid email address';
        else s.contactEmail = v;
      }
      if (body.timezone !== undefined) {
        if (!TIMEZONES.includes(body.timezone)) errors.timezone = 'Choose a supported timezone';
        else s.timezone = body.timezone;
      }
      if (body.currency !== undefined) {
        if (!CURRENCIES.includes(body.currency)) errors.currency = 'Choose a supported currency';
        else s.currency = body.currency;
      }
      if (body.notifications !== undefined) {
        if (typeof body.notifications !== 'object' || body.notifications === null) errors.notifications = 'Invalid notification settings';
        else {
          for (const key of Object.keys(s.notifications)) {
            if (body.notifications[key] !== undefined) {
              if (typeof body.notifications[key] !== 'boolean') errors[`notifications.${key}`] = 'Must be true or false';
              else s.notifications[key] = body.notifications[key];
            }
          }
        }
      }
      if (body.operations !== undefined) {
        if (typeof body.operations !== 'object' || body.operations === null) errors.operations = 'Invalid operations settings';
        else {
          const ops = body.operations;
          if (ops.defaultTurnoverHours !== undefined) {
            const v = Number(ops.defaultTurnoverHours);
            if (!Number.isFinite(v) || v < 1 || v > 24) errors['operations.defaultTurnoverHours'] = 'Turnover window must be between 1 and 24 hours';
            else s.operations.defaultTurnoverHours = Math.round(v);
          }
          for (const key of ['autoAssignCleaners', 'autoAssignMaintenance', 'requireInspection']) {
            if (ops[key] !== undefined) {
              if (typeof ops[key] !== 'boolean') errors[`operations.${key}`] = 'Must be true or false';
              else s.operations[key] = ops[key];
            }
          }
        }
      }
      if (Object.keys(errors).length) return { validation: errors };
      await client.query('UPDATE workspaces SET settings = $1::jsonb, updated_at = now() WHERE id = $2', [JSON.stringify(s), req.workspaceId]);
      await logActivity(client, req.workspaceId, 'settings', 'Workspace settings updated', req.auth.user.name);
      await logAudit(client, req.auth, 'settings.updated', { targetType: 'workspace', targetId: req.workspaceId });
      return { settings: s };
    });
    if (result.validation) return fail(res, 400, 'Please check the form and try again.', result.validation);
    return res.json({ settings: result.settings });
  } catch (err) {
    return next(err);
  }
});

router.use((req, res) => fail(res, 404, 'Not found.'));

export const apiRouter = router;
