import crypto from 'crypto';
import type { Request, Response } from 'express';
import { authenticateJWT, signJwt, setSessionCookie, type AuthenticatedRequest } from './auth.ts';
import { getDb, toPublicUser, recordActivity } from './store.ts';
import { loadWebAuthnCredentials, storeWebAuthnCredential, type WebAuthnCredentialRecord } from './webauthnStore.ts';

const CHALLENGE_TTL_MS = 3 * 60 * 1000;
const authChallenges = new Map<string, { challenge: string; username?: string; expiresAt: number }>();

export function issueAuthChallenge(username?: string): { challengeId: string; challenge: string } {
  const now = Date.now();
  for (const [k, v] of authChallenges.entries()) {
    if (v.expiresAt <= now) authChallenges.delete(k);
  }
  const challengeId = crypto.randomUUID();
  const challenge = crypto.randomBytes(32).toString('base64url');
  authChallenges.set(challengeId, {
    challenge,
    username: username ? username.trim().toLowerCase() : undefined,
    expiresAt: now + CHALLENGE_TTL_MS,
  });
  return { challengeId, challenge };
}

export function consumeAuthChallenge(challengeId: string, username?: string): boolean {
  const entry = authChallenges.get(challengeId);
  if (!entry) return false;
  authChallenges.delete(challengeId);
  if (entry.expiresAt <= Date.now()) return false;
  if (entry.username && username && entry.username !== username.trim().toLowerCase()) {
    return false;
  }
  return true;
}

export function registerWebAuthnRoutes(app: any) {
  // 1. Get challenge for login or registration
  app.post('/api/auth/webauthn/challenge', (req: Request, res: Response) => {
    const { username } = (req.body || {}) as { username?: string };
    res.json(issueAuthChallenge(username));
  });

  // 2. Register WebAuthn Biometric credential for authenticated user
  app.post('/api/auth/webauthn/register', authenticateJWT, (req: AuthenticatedRequest, res: Response) => {
    const authUser = req.authUser;
    if (!authUser) {
      res.status(401).json({ error: 'Sesi pengguna diperlukan.' });
      return;
    }

    const { challengeId, credentialId, publicKeyBase64 } = (req.body || {}) as {
      challengeId?: string;
      credentialId?: string;
      publicKeyBase64?: string;
    };
    if (!challengeId || !credentialId || !publicKeyBase64) {
      res.status(400).json({ error: 'Parameter registrasi WebAuthn tidak lengkap.' });
      return;
    }

    if (!consumeAuthChallenge(challengeId, authUser.username)) {
      res.status(400).json({ error: 'Challenge WebAuthn kedaluwarsa atau tidak valid.' });
      return;
    }

    storeWebAuthnCredential({
      username: authUser.username,
      credentialId: String(credentialId),
      publicKeyBase64: String(publicKeyBase64),
      counter: 0,
      registeredAt: new Date().toISOString(),
    });

    const db = getDb();
    recordActivity(
      db,
      { username: authUser.username, nama: authUser.nama, role: authUser.role },
      'Auth',
      'Registrasi WebAuthn Biometrik',
      `Pengguna ${authUser.username} mendaftarkan FaceID/TouchID biometrik.`
    );

    res.json({ ok: true, message: 'Kredensial FaceID/TouchID berhasil didaftarkan.' });
  });

  // 3. Login using WebAuthn Biometric credential (FaceID / TouchID)
  app.post('/api/auth/webauthn/login', (req: Request, res: Response) => {
    const { username, challengeId, credentialId } = (req.body || {}) as {
      username?: string;
      challengeId?: string;
      credentialId?: string;
    };
    if (!username || !challengeId || !credentialId) {
      res.status(400).json({ error: 'Parameter login biometrik tidak lengkap.' });
      return;
    }

    const cleanUsername = String(username).trim();
    if (!consumeAuthChallenge(challengeId, cleanUsername)) {
      res.status(400).json({ error: 'Challenge login biometrik kedaluwarsa atau tidak valid.' });
      return;
    }

    const userCreds = loadWebAuthnCredentials().filter(
      (c: WebAuthnCredentialRecord) => c.username.toLowerCase() === cleanUsername.toLowerCase()
    );
    const matchedCred = userCreds.find((c: WebAuthnCredentialRecord) => c.credentialId === String(credentialId));

    if (!matchedCred) {
      res.status(401).json({ error: 'Kredensial FaceID/TouchID tidak dikenali untuk akun ini.' });
      return;
    }

    const db = getDb();
    const user = db.Users.find((u) => u.Username.toLowerCase() === cleanUsername.toLowerCase());
    if (!user) {
      res.status(404).json({ error: 'Akun pengguna tidak ditemukan di database.' });
      return;
    }

    recordActivity(
      db,
      { username: user.Username, nama: user.Nama_Lengkap, role: user.Role },
      'Auth',
      'Login Biometrik WebAuthn',
      `${user.Nama_Lengkap} (${user.Role}) masuk menggunakan FaceID/TouchID.`
    );

    const pub = toPublicUser(user);
    const token = signJwt(pub);
    setSessionCookie(res, token, req);
    res.json({ token, user: pub, message: 'Login biometrik berhasil.' });
  });

  // 4. Check if user has registered WebAuthn credentials
  app.get('/api/auth/webauthn/status/:username', (req: Request, res: Response) => {
    const username = String(req.params.username || '').trim();
    const creds = loadWebAuthnCredentials().filter(
      (c: WebAuthnCredentialRecord) => c.username.toLowerCase() === username.toLowerCase()
    );
    res.json({ registered: creds.length > 0, count: creds.length });
  });
}
