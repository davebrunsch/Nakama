import { lt } from 'drizzle-orm';
import type { Context } from 'hono';
import { getDb } from '../db';
import { authAuditLogs } from '../db/schema';
import { getClientIp } from './rateLimit';

export type AuditAction =
  | 'LOGIN_SUCCESS'
  | 'LOGIN_FAILED'
  | 'LOGIN_RATE_LIMITED'
  | 'LOGOUT'
  | 'MFA_ENABLED'
  | 'MFA_DISABLED'
  | 'MFA_RESET'
  | 'PASSWORD_CHANGED'
  | 'SESSIONS_REVOKED'
  | 'USER_CREATED'
  | 'USER_DELETED';

const RETENTION_DAYS = 90;
let lastPurgeAt = 0;

export function summarizeUserAgent(ua: string | null | undefined): string {
  if (!ua) return 'Appareil inconnu';

  let os = 'Autre';
  if (/iPhone/i.test(ua)) os = 'iPhone';
  else if (/iPad/i.test(ua)) os = 'iPad';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Linux/i.test(ua)) os = 'Linux';

  let browser = '';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/CriOS|Chrome\//i.test(ua)) browser = 'Chrome';
  else if (/Safari\//i.test(ua)) browser = 'Safari';

  return browser ? `${os} · ${browser}` : os;
}

export async function logAuditEvent(
  c: Context,
  entry: {
    userId?: number | null;
    username: string;
    action: AuditAction;
    success: boolean;
    detail?: string | null;
  },
): Promise<void> {
  const db = getDb();
  if (!db) return;

  try {
    const ip = getClientIp(c).slice(0, 64);
    const ua = c.req.header('user-agent')?.slice(0, 255) ?? null;

    await db.insert(authAuditLogs).values({
      userId: entry.userId ?? null,
      username: entry.username.slice(0, 64),
      action: entry.action,
      success: entry.success,
      ip,
      userAgent: ua,
      detail: entry.detail ? entry.detail.slice(0, 255) : null,
    });

    const now = Date.now();
    if (now - lastPurgeAt > 6 * 60 * 60 * 1000) {
      lastPurgeAt = now;
      const cutoff = new Date(now - RETENTION_DAYS * 24 * 60 * 60 * 1000);
      await db.delete(authAuditLogs).where(lt(authAuditLogs.createdAt, cutoff)).catch(() => {});
    }
  } catch (err) {
    console.error('logAuditEvent warning:', err instanceof Error ? err.message : err);
  }
}
