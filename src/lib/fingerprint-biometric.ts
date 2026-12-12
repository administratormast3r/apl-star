export type FingerLabel =
  | 'Jempol Kanan'
  | 'Telunjuk Kanan'
  | 'Jari Tengah Kanan'
  | 'Jempol Kiri'
  | 'Telunjuk Kiri';

export const FINGER_OPTIONS: FingerLabel[] = [
  'Jempol Kanan',
  'Telunjuk Kanan',
  'Jari Tengah Kanan',
  'Jempol Kiri',
  'Telunjuk Kiri',
];

export type FingerprintCaptureMode = 'webauthn' | 'usb-scanner' | 'device-tap';

export interface FingerprintTemplateMetadata {
  mode: FingerprintCaptureMode;
  credentialId: string;
  fingerLabel: FingerLabel;
  enrolledAt: string;
  algorithm: string;
  rpId?: string;
  hashPrefix?: string;
}

export interface FingerprintEnrollmentResult {
  fingerprintId: string;
  templateJson: string;
  mode: FingerprintCaptureMode;
  fingerLabel: FingerLabel;
}

export type FingerprintVerifyOutcome =
  | {
      ok: true;
      fingerprintId: string;
      mode: FingerprintCaptureMode;
    }
  | {
      ok: false;
      reason: 'unsupported' | 'iframe-blocked' | 'cancelled' | 'not-found' | 'failed';
      message: string;
    };

function base64UrlToUint8Array(base64url: string): Uint8Array<ArrayBuffer> {
  const padded = base64url.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const base64 = padded + '='.repeat(padLen);
  const bin = atob(base64);
  const buffer = new ArrayBuffer(bin.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function arrayBufferToBase64Url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let bin = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const hashBuf = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(hashBuf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Deterministic fallback hash only if WebCrypto subtle is absent in insecure HTTP context
  let h1 = 0x811c9dc5;
  for (let i = 0; i < data.length; i += 1) {
    h1 ^= data[i];
    h1 = Math.imul(h1, 0x01000193);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0').repeat(4);
}

export function isWebAuthnSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(window.PublicKeyCredential) &&
    Boolean(navigator.credentials) &&
    typeof navigator.credentials.create === 'function' &&
    typeof navigator.credentials.get === 'function'
  );
}

export async function checkPlatformFingerprintAvailability(): Promise<boolean> {
  if (!isWebAuthnSupported()) return false;
  try {
    if (typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === 'function') {
      return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    }
    return false;
  } catch {
    return false;
  }
}

export function parseFingerprintTemplate(templateJson?: string): FingerprintTemplateMetadata | null {
  if (!templateJson) return null;
  try {
    const parsed = JSON.parse(templateJson) as Partial<FingerprintTemplateMetadata>;
    if (!parsed || typeof parsed !== 'object' || !parsed.credentialId) return null;
    return {
      mode: parsed.mode || 'device-tap',
      credentialId: String(parsed.credentialId),
      fingerLabel: (parsed.fingerLabel as FingerLabel) || 'Jempol Kanan',
      enrolledAt: parsed.enrolledAt || '',
      algorithm: parsed.algorithm || 'SHA-256',
      rpId: parsed.rpId,
      hashPrefix: parsed.hashPrefix,
    };
  } catch {
    return null;
  }
}

export function classifyWebAuthnError(err: unknown): {
  reason: 'unsupported' | 'iframe-blocked' | 'cancelled' | 'failed';
  message: string;
} {
  const msg = err instanceof Error ? err.message : String(err || '');
  const lower = msg.toLowerCase();
  if (
    lower.includes('permissions-policy') ||
    lower.includes('publickey-credentials') ||
    lower.includes('not enabled in this document') ||
    lower.includes('feature is not enabled') ||
    lower.includes('insecure') ||
    lower.includes('secure context') ||
    lower.includes('https') ||
    lower.includes('origin')
  ) {
    return {
      reason: 'iframe-blocked',
      message:
        'Sensor biometrik WebAuthn memerlukan HTTPS/localhost atau dibatasi oleh iframe. Gunakan Scanner Fingerprint USB atau Mode Sensor Sekolah.',
    };
  }
  if (err instanceof DOMException && err.name === 'NotAllowedError') {
    return {
      reason: 'cancelled',
      message: 'Pemindaian sidik jari dibatalkan atau waktu sensor habis.',
    };
  }
  if (err instanceof DOMException && err.name === 'SecurityError') {
    return {
      reason: 'iframe-blocked',
      message: 'Akses WebAuthn memerlukan konteks aman HTTPS atau di luar iframe terbatas.',
    };
  }
  return {
    reason: 'failed',
    message: msg || 'Sensor sidik jari perangkat tidak merespons.',
  };
}

export async function enrollStudentFingerprintWebAuthn(params: {
  challengeBase64: string;
  nisn: string;
  nama: string;
  fingerLabel: FingerLabel;
}): Promise<{ ok: true; data: FingerprintEnrollmentResult } | { ok: false; reason: string; message: string }> {
  if (typeof window !== 'undefined' && window.isSecureContext === false) {
    return {
      ok: false,
      reason: 'unsupported',
      message:
        'Sensor biometrik browser (WebAuthn) hanya aktif pada HTTPS/localhost. Gunakan Scanner Fingerprint USB atau Mode Sensor Sekolah.',
    };
  }
  if (!isWebAuthnSupported()) {
    return {
      ok: false,
      reason: 'unsupported',
      message: 'Peramban tidak mendukung sensor sidik jari WebAuthn.',
    };
  }

  try {
    const userIdBytes = new TextEncoder().encode(`STAR-FP-${params.nisn}`);
    const challengeBytes = base64UrlToUint8Array(params.challengeBase64);
    const credential = (await navigator.credentials.create({
      publicKey: {
        challenge: challengeBytes,
        rp: {
          name: 'STAR Attendance Fingerprint',
        },
        user: {
          id: userIdBytes,
          name: params.nisn,
          displayName: `${params.nama} (${params.nisn})`,
        },
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 },
          { type: 'public-key', alg: -257 },
        ],
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          userVerification: 'required',
          residentKey: 'preferred',
        },
        timeout: 45000,
        attestation: 'none',
      },
    })) as PublicKeyCredential | null;

    if (!credential || !credential.rawId) {
      return {
        ok: false,
        reason: 'cancelled',
        message: 'Registrasi sidik jari tidak menghasilkan ID kredensial.',
      };
    }

    const fingerprintId = arrayBufferToBase64Url(credential.rawId);
    const meta: FingerprintTemplateMetadata = {
      mode: 'webauthn',
      credentialId: fingerprintId,
      fingerLabel: params.fingerLabel,
      enrolledAt: new Date().toISOString(),
      algorithm: 'WebAuthn-Platform-ES256',
      rpId: typeof window !== 'undefined' ? window.location.hostname : undefined,
      hashPrefix: fingerprintId.slice(0, 12),
    };

    return {
      ok: true,
      data: {
        fingerprintId,
        templateJson: JSON.stringify(meta),
        mode: 'webauthn',
        fingerLabel: params.fingerLabel,
      },
    };
  } catch (err) {
    const classified = classifyWebAuthnError(err);
    return {
      ok: false,
      reason: classified.reason,
      message: classified.message,
    };
  }
}

export async function createHardwareOrTapFingerprint(params: {
  nisn: string;
  fingerLabel: FingerLabel;
  rawSensorCode?: string;
}): Promise<FingerprintEnrollmentResult> {
  const cleanedSensor = (params.rawSensorCode || '').trim();
  const mode: FingerprintCaptureMode = cleanedSensor ? 'usb-scanner' : 'device-tap';
  const seed = cleanedSensor
    ? `USB:${params.nisn}:${cleanedSensor}`
    : `TAP:${params.nisn}:${params.fingerLabel}:${Date.now()}`;
  const digest = await sha256Hex(seed);
  const fingerprintId = cleanedSensor
    ? `FP-${params.nisn}-${digest.slice(0, 10).toUpperCase()}`
    : `FP-${params.nisn}-${digest.slice(0, 10).toUpperCase()}`;

  const meta: FingerprintTemplateMetadata = {
    mode,
    credentialId: fingerprintId,
    fingerLabel: params.fingerLabel,
    enrolledAt: new Date().toISOString(),
    algorithm: 'SHA-256-Template',
    hashPrefix: digest.slice(0, 16),
  };

  return {
    fingerprintId,
    templateJson: JSON.stringify(meta),
    mode,
    fingerLabel: params.fingerLabel,
  };
}

export async function computeUsbSensorToken(nisn: string, rawSensorCode: string): Promise<string> {
  const digest = await sha256Hex(`USB:${nisn}:${rawSensorCode.trim()}`);
  return `FP-${nisn}-${digest.slice(0, 10).toUpperCase()}`;
}

export async function verifyStudentFingerprintWebAuthn(params: {
  challengeBase64: string;
  allowCredentialIds?: string[];
}): Promise<FingerprintVerifyOutcome> {
  if (typeof window !== 'undefined' && window.isSecureContext === false) {
    return {
      ok: false,
      reason: 'unsupported',
      message:
        'Sensor WebAuthn membutuhkan koneksi HTTPS/localhost. Gunakan Scanner Fingerprint USB atau pilih siswa dari daftar.',
    };
  }
  if (!isWebAuthnSupported()) {
    return {
      ok: false,
      reason: 'unsupported',
      message: 'Browser ini belum mendukung sensor WebAuthn. Gunakan Scanner USB atau daftar siswa terdaftar.',
    };
  }

  try {
    const challengeBytes = base64UrlToUint8Array(params.challengeBase64);
    const allowCredentials: PublicKeyCredentialDescriptor[] | undefined =
      params.allowCredentialIds && params.allowCredentialIds.length > 0
        ? params.allowCredentialIds.map((id) => ({
            type: 'public-key',
            id: base64UrlToUint8Array(id),
          }))
        : undefined;

    const assertion = (await navigator.credentials.get({
      publicKey: {
        challenge: challengeBytes,
        allowCredentials,
        userVerification: 'required',
        timeout: 45000,
      },
    })) as PublicKeyCredential | null;

    if (!assertion || !assertion.rawId) {
      return {
        ok: false,
        reason: 'not-found',
        message: 'Sidik jari tidak dikenali oleh sensor perangkat.',
      };
    }

    const fingerprintId = arrayBufferToBase64Url(assertion.rawId);
    return {
      ok: true,
      fingerprintId,
      mode: 'webauthn',
    };
  } catch (err) {
    const classified = classifyWebAuthnError(err);
    return {
      ok: false,
      reason: classified.reason,
      message: classified.message,
    };
  }
}
