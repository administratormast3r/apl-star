import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export interface WebAuthnCredentialRecord {
  username: string;
  credentialId: string;
  publicKeyBase64: string;
  counter: number;
  transports?: string[];
  registeredAt: string;
}

const CREDENTIALS_FILE = path.resolve(process.cwd(), '.data', 'star-webauthn-credentials.json');

let credentialsCache: WebAuthnCredentialRecord[] | null = null;

function ensureDataDir(): void {
  const dir = path.dirname(CREDENTIALS_FILE);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export function loadWebAuthnCredentials(): WebAuthnCredentialRecord[] {
  if (credentialsCache) return credentialsCache;
  ensureDataDir();
  if (fs.existsSync(CREDENTIALS_FILE)) {
    try {
      const raw = fs.readFileSync(CREDENTIALS_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        credentialsCache = parsed as WebAuthnCredentialRecord[];
        return credentialsCache;
      }
    } catch {
      credentialsCache = [];
    }
  } else {
    credentialsCache = [];
  }
  return credentialsCache || [];
}

export function saveWebAuthnCredentials(list: WebAuthnCredentialRecord[]): void {
  ensureDataDir();
  credentialsCache = list;
  const tmp = `${CREDENTIALS_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(list, null, 2), 'utf-8');
  fs.renameSync(tmp, CREDENTIALS_FILE);
}

export function getCredentialsForUser(username: string): WebAuthnCredentialRecord[] {
  const all = loadWebAuthnCredentials();
  const clean = username.trim().toLowerCase();
  return all.filter((c: WebAuthnCredentialRecord) => c.username.trim().toLowerCase() === clean);
}

export function storeWebAuthnCredential(record: WebAuthnCredentialRecord): void {
  const all = loadWebAuthnCredentials();
  const filtered = all.filter(
    (c: WebAuthnCredentialRecord) => !(c.username.toLowerCase() === record.username.toLowerCase() && c.credentialId === record.credentialId)
  );
  filtered.push(record);
  saveWebAuthnCredentials(filtered);
}
