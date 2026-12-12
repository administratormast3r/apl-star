import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { PermissionKey, PublicUser, UserRole } from '../src/types/star.ts';

const FALLBACK_RUNTIME_JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');
let jwtSecretGetter: (() => string) | null = null;

export function configureJwtSecretGetter(getter: () => string): void {
  jwtSecretGetter = getter;
}

function getRuntimeJwtSecret(): string {
  const resolved = jwtSecretGetter ? jwtSecretGetter() : FALLBACK_RUNTIME_JWT_SECRET;
  return resolved || FALLBACK_RUNTIME_JWT_SECRET;
}

export const SESSION_COOKIE_NAME = 'star_session';

export interface AuthTokenPayload {
  username: string;
  role: UserRole;
  nisnNip: string;
  nama: string;
  purpose?: string;
}

export interface DbSetupTokenPayload {
  purpose: 'login-db-setup';
  username: string;
  role: 'Admin';
}

export interface AuthenticatedRequest extends Request {
  authUser?: AuthTokenPayload;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.includes(':')) {
    return false;
  }
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const keyBuffer = Buffer.from(keyHex, 'hex');
  const derived = crypto.scryptSync(password, salt, 64);
  if (keyBuffer.length !== derived.length) return false;
  return crypto.timingSafeEqual(keyBuffer, derived);
}

export function signJwt(user: PublicUser): string {
  const payload: AuthTokenPayload = {
    username: user.Username,
    role: user.Role,
    nisnNip: user.NISN_NIP_Terkait,
    nama: user.Nama_Lengkap,
  };
  return jwt.sign(payload, getRuntimeJwtSecret(), { expiresIn: '7d' });
}

export function verifyJwt(token: string): AuthTokenPayload {
  const decoded = jwt.verify(token, getRuntimeJwtSecret()) as AuthTokenPayload;
  if (decoded.purpose) {
    throw new Error('Token tujuan khusus tidak dapat digunakan sebagai sesi utama.');
  }
  return decoded;
}

export function signDbSetupToken(username: string): string {
  const payload: DbSetupTokenPayload = {
    purpose: 'login-db-setup',
    username: username || 'admin',
    role: 'Admin',
  };
  return jwt.sign(payload, getRuntimeJwtSecret(), { expiresIn: '15m' });
}

export function verifyDbSetupToken(token: string): DbSetupTokenPayload {
  const decoded = jwt.verify(token, getRuntimeJwtSecret()) as Partial<DbSetupTokenPayload>;
  if (decoded.purpose !== 'login-db-setup' || decoded.role !== 'Admin') {
    throw new Error('Token pengaturan database tidak valid atau telah kedaluwarsa.');
  }
  return decoded as DbSetupTokenPayload;
}

export function parseCookieHeader(cookieHeader?: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      result[key] = decodeURIComponent(val);
    } catch {
      result[key] = val;
    }
  }
  return result;
}

function isHttpsRequest(req?: Request): boolean {
  if (!req) return true;
  if (req.secure) return true;
  const xfProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  if (xfProto === 'https') return true;
  const origin = String(req.headers.origin || '').trim().toLowerCase();
  if (origin.startsWith('https://')) return true;
  return false;
}

export function setSessionCookie(res: Response, token: string, req?: Request): void {
  const maxAge = 7 * 24 * 60 * 60;
  const attrs = isHttpsRequest(req)
    ? `Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=None; Partitioned`
    : `Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax`;
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; ${attrs}`
  );
}

export function clearSessionCookie(res: Response, req?: Request): void {
  const attrs = isHttpsRequest(req)
    ? 'Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned'
    : 'Path=/; Max-Age=0; HttpOnly; SameSite=Lax';
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; ${attrs}`
  );
}

export function extractRequestToken(req: Request): { token: string; source: 'bearer' | 'cookie' | 'none' } {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return { token: bearer, source: 'bearer' };
  }
  const cookies = parseCookieHeader(req.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME];
  if (cookieToken) {
    return { token: cookieToken, source: 'cookie' };
  }
  return { token: '', source: 'none' };
}

function isSafeCookieMutationOrigin(req: Request): boolean {
  if (req.headers['x-requested-with'] === 'STAR-PWA') {
    return true;
  }
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] || req.headers.host || '').toString().split(',')[0].trim();
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export function authenticateJWT(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const { token, source } = extractRequestToken(req);
  if (!token) {
    res.status(401).json({ error: 'Token otentikasi diperlukan.' });
    return;
  }
  if (source === 'cookie' && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase())) {
    if (!isSafeCookieMutationOrigin(req)) {
      res.status(403).json({ error: 'Permintaan mutasi lintas origin ditolak.' });
      return;
    }
  }
  try {
    req.authUser = verifyJwt(token);
    next();
  } catch {
    res.status(401).json({ error: 'Token tidak valid atau telah kedaluwarsa.' });
  }
}

export function requireRoles(...allowedRoles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Belum terotentikasi.' });
      return;
    }
    if (!allowedRoles.includes(req.authUser.role)) {
      res.status(403).json({
        error: 'Akses Ditolak: Peran Anda tidak memiliki izin untuk aksi ini.',
      });
      return;
    }
    next();
  };
}

export function requirePermission(
  permission: PermissionKey,
  getRolePermissions: (role: UserRole) => PermissionKey[]
) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Belum terotentikasi.' });
      return;
    }
    if (req.authUser.role === 'Admin') {
      next();
      return;
    }
    const allowed = getRolePermissions(req.authUser.role);
    if (!allowed.includes(permission)) {
      res.status(403).json({
        error: `Akses Ditolak: Izin "${permission}" dinonaktifkan untuk peran ${req.authUser.role}.`,
      });
      return;
    }
    next();
  };
}
