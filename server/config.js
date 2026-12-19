const isProd = process.env.NODE_ENV === 'production';

function required(name) {
  const value = process.env[name];
  if (!value || !value.trim()) {
    throw new Error(`Missing required environment variable ${name}.`);
  }
  return value.trim();
}

function devSecret() {
  const secret = process.env.APP_SECRET;
  if (secret && secret.trim().length >= 32) return secret.trim();
  if (isProd) {
    throw new Error('Missing required environment variable APP_SECRET (minimum 32 characters).');
  }
  return 'staypilot-local-development-only-secret-not-for-production';
}

export const config = {
  isProd,
  port: Number(process.env.PORT || 3000),
  databaseUrl: process.env.DATABASE_URL || '',
  databaseAdminUrl: process.env.DATABASE_ADMIN_URL || process.env.DATABASE_URL || '',
  appSecret: devSecret(),
  totpEncryptionKey: process.env.TOTP_ENCRYPTION_KEY || process.env.APP_SECRET || 'staypilot-local-development-only-secret-not-for-production',
  appUrl: (process.env.APP_URL || `http://localhost:${Number(process.env.PORT || 3000)}`).replace(/\/$/, ''),
  emailDevTokens: process.env.EMAIL_DEV_TOKENS === 'true' || (!isProd && process.env.EMAIL_DEV_TOKENS !== 'false'),
  resendApiKey: process.env.RESEND_API_KEY || '',
  emailFrom: process.env.EMAIL_FROM || '',
  trustProxy: process.env.TRUST_PROXY === 'true',
};

export function requireDatabaseConfig() {
  if (!config.databaseUrl) {
    throw new Error('Missing required environment variable DATABASE_URL.');
  }
  if (process.env.NODE_ENV === 'test' && !process.env.APP_SECRET) {
    config.appSecret = 'staypilot-local-development-only-secret-not-for-production';
  }
}
