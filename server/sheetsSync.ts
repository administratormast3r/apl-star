import dns from 'dns/promises';
import net from 'net';

const ALLOWED_APPS_SCRIPT_HOSTS = new Set([
  'script.google.com',
  'script.googleusercontent.com',
]);

const ALLOWED_SPREADSHEET_HOSTS = new Set(['docs.google.com']);

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata',
]);

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  if (a >= 224) return true; // multicast / reserved
  return false;
}

function isPrivateOrReservedIp(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (net.isIPv4(lower)) {
    return isPrivateOrReservedIpv4(lower);
  }
  if (net.isIPv6(lower)) {
    if (lower === '::' || lower === '::1') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd')) return true; // ULA fc00::/7
    if (lower.startsWith('fe8') || lower.startsWith('fe9') || lower.startsWith('fea') || lower.startsWith('feb')) {
      return true; // link-local fe80::/10
    }
    if (lower.startsWith('ff')) return true; // multicast
    if (lower.startsWith('::ffff:')) {
      const mapped = lower.slice(7);
      if (net.isIPv4(mapped)) return isPrivateOrReservedIpv4(mapped);
    }
    return false;
  }
  return true;
}

function validatePublicHttpsUrlSyntax(rawUrl: string, label: string): { valid: boolean; url?: URL; error?: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, error: `${label} kosong.` };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') {
      return { valid: false, error: `${label} wajib menggunakan protokol HTTPS.` };
    }
    if (parsed.username || parsed.password) {
      return { valid: false, error: `${label} tidak boleh menyertakan kredensial pada URL.` };
    }
    const hostname = parsed.hostname.toLowerCase();
    if (!hostname || !hostname.includes('.')) {
      return { valid: false, error: `Host pada ${label} tidak valid.` };
    }
    if (
      BLOCKED_HOSTNAMES.has(hostname) ||
      hostname.endsWith('.local') ||
      hostname.endsWith('.internal') ||
      hostname.endsWith('.localhost') ||
      hostname.endsWith('.arpa')
    ) {
      return { valid: false, error: 'Alamat jaringan lokal/internal tidak diizinkan.' };
    }
    if (net.isIP(hostname) !== 0 || isPrivateOrReservedIp(hostname) === false && net.isIP(hostname) !== 0) {
      return { valid: false, error: 'Alamat IP langsung tidak diizinkan.' };
    }
    return { valid: true, url: parsed };
  } catch {
    return { valid: false, error: `Format ${label} tidak valid.` };
  }
}

export function validateSpreadsheetUrl(rawUrl: string): { valid: boolean; url?: URL; error?: string } {
  const base = validatePublicHttpsUrlSyntax(rawUrl, 'Link Google Spreadsheet');
  if (!base.valid || !base.url) return base;
  const hostname = base.url.hostname.toLowerCase();
  if (ALLOWED_SPREADSHEET_HOSTS.has(hostname) && !base.url.pathname.includes('/spreadsheets')) {
    return {
      valid: false,
      error: 'Link Google Docs harus berupa halaman Google Spreadsheets (/spreadsheets/...).',
    };
  }
  return base;
}

export function validateAppsScriptUrl(rawUrl: string): { valid: boolean; url?: URL; error?: string } {
  return validatePublicHttpsUrlSyntax(rawUrl, 'URL Apps Script');
}

async function assertPublicDnsHost(hostname: string): Promise<void> {
  const lower = hostname.toLowerCase();
  if (net.isIP(lower) !== 0) {
    throw new Error('Alamat IP langsung tidak diizinkan.');
  }
  if (
    BLOCKED_HOSTNAMES.has(lower) ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower.endsWith('.localhost')
  ) {
    throw new Error('Host internal tidak diizinkan.');
  }
  const records = await dns.lookup(lower, { all: true });
  if (!records || records.length === 0) {
    throw new Error(`Host ${lower} tidak dapat di-resolve.`);
  }
  for (const rec of records) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw new Error('Target mengarah ke alamat IP privat atau internal yang diblokir.');
    }
  }
}

const resolvedUrlCache = new Map<string, { resolvedUrl: string; expiresAt: number }>();
const RESOLVED_URL_CACHE_TTL_MS = 5 * 60 * 1000;

export async function resolveSafeRemoteUrl(
  rawUrl: string,
  expectedKind: 'spreadsheet' | 'appsScript'
): Promise<{ ok: boolean; resolvedUrl?: string; error?: string }> {
  const cacheKey = `${expectedKind}:${rawUrl.trim()}`;
  const cached = resolvedUrlCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return { ok: true, resolvedUrl: cached.resolvedUrl };
  }

  const syntaxCheck =
    expectedKind === 'spreadsheet' ? validateSpreadsheetUrl(rawUrl) : validateAppsScriptUrl(rawUrl);
  if (!syntaxCheck.valid || !syntaxCheck.url) {
    return { ok: false, error: syntaxCheck.error };
  }

  let current = syntaxCheck.url;
  const isOfficialGoogle = (u: URL) =>
    expectedKind === 'spreadsheet'
      ? ALLOWED_SPREADSHEET_HOSTS.has(u.hostname.toLowerCase()) && u.pathname.includes('/spreadsheets')
      : ALLOWED_APPS_SCRIPT_HOSTS.has(u.hostname.toLowerCase());

  if (isOfficialGoogle(current)) {
    const resolvedUrl = current.toString();
    resolvedUrlCache.set(cacheKey, { resolvedUrl, expiresAt: Date.now() + RESOLVED_URL_CACHE_TTL_MS });
    return { ok: true, resolvedUrl };
  }

  // Shortlink / custom HTTPS redirect chain resolution with SSRF validation on every hop
  for (let hop = 0; hop < 6; hop += 1) {
    try {
      await assertPublicDnsHost(current.hostname);
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Host tidak aman.' };
    }

    if (isOfficialGoogle(current)) {
      const resolvedUrl = current.toString();
      resolvedUrlCache.set(cacheKey, { resolvedUrl, expiresAt: Date.now() + RESOLVED_URL_CACHE_TTL_MS });
      return { ok: true, resolvedUrl };
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      let res = await fetch(current.toString(), {
        method: 'HEAD',
        redirect: 'manual',
        signal: controller.signal,
      });
      if (res.status === 405 || res.status === 501) {
        res = await fetch(current.toString(), {
          method: 'GET',
          redirect: 'manual',
          signal: controller.signal,
        });
      }
      clearTimeout(timer);

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        if (!location) break;
        const nextUrl = new URL(location, current);
        const nextCheck = validatePublicHttpsUrlSyntax(nextUrl.toString(), 'Link tujuan redirect');
        if (!nextCheck.valid || !nextCheck.url) {
          return { ok: false, error: nextCheck.error || 'Tujuan redirect tidak valid.' };
        }
        current = nextCheck.url;
        continue;
      }
      break;
    } catch {
      // Allow saving/falling back if network preview cannot resolve external shortlink at save time
      return { ok: true, resolvedUrl: current.toString() };
    }
  }

  if (expectedKind === 'spreadsheet' && !isOfficialGoogle(current)) {
    return {
      ok: true,
      resolvedUrl: current.toString(),
    };
  }

  return { ok: true, resolvedUrl: current.toString() };
}

function parseAppsScriptJson<T>(rawText: string): { ok: true; data: T } | { ok: false; error: string } {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { ok: false, error: 'Respons kosong dari Google Apps Script.' };
  }
  if (trimmed.startsWith('<')) {
    return {
      ok: false,
      error:
        'Google Apps Script mengembalikan halaman HTML (bukan JSON). Pastikan Web App di-deploy dengan akses "Anyone" dan telah diotorisasi.',
    };
  }
  try {
    return { ok: true, data: JSON.parse(trimmed) as T };
  } catch {
    return { ok: false, error: 'Format respons Google Apps Script tidak valid (bukan JSON).' };
  }
}

function formatFetchError(err: unknown, fallback: string): string {
  if (err instanceof Error) {
    if (err.name === 'AbortError' || /abort/i.test(err.message)) {
      return 'Koneksi ke Google Apps Script melebihi batas waktu (timeout). Silakan coba lagi.';
    }
    return err.message || fallback;
  }
  return fallback;
}

export async function pushToAppsScript(
  appsScriptUrl: string,
  action: string,
  sheet: string,
  payload: unknown,
  spreadsheetUrl?: string,
  timeoutMs?: number,
  periodKey?: string
): Promise<{ synced: boolean; message: string; spreadsheetUrl?: string }> {
  const check = validateAppsScriptUrl(appsScriptUrl);
  if (!check.valid || !check.url) {
    return { synced: false, message: check.error || 'Apps Script belum dikonfigurasi.' };
  }

  const resolvedScript = await resolveSafeRemoteUrl(check.url.toString(), 'appsScript');
  if (!resolvedScript.ok || !resolvedScript.resolvedUrl) {
    return { synced: false, message: resolvedScript.error || 'URL Apps Script tidak valid.' };
  }

  let resolvedSheetUrl = spreadsheetUrl?.trim() || undefined;
  if (resolvedSheetUrl) {
    const sheetRes = await resolveSafeRemoteUrl(resolvedSheetUrl, 'spreadsheet');
    if (sheetRes.ok && sheetRes.resolvedUrl) {
      resolvedSheetUrl = sheetRes.resolvedUrl;
    }
  }

  const effectiveTimeout =
    typeof timeoutMs === 'number' && timeoutMs > 0
      ? timeoutMs
      : action === 'syncAll' || action === 'ensureAndSyncAll'
        ? 120000
        : 35000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), effectiveTimeout);
  try {
    const res = await fetch(resolvedScript.resolvedUrl, {
      method: 'POST',
      redirect: 'follow',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        action,
        sheet,
        data: payload,
        spreadsheetUrl: resolvedSheetUrl,
        ...(periodKey ? { periodKey } : {}),
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      return { synced: false, message: `Apps Script HTTP ${res.status}` };
    }

    const rawText = await res.text();
    const parsed = parseAppsScriptJson<{
      status?: string;
      message?: string;
      spreadsheetUrl?: string;
    }>(rawText);

    if (!parsed.ok) {
      return { synced: false, message: parsed.error };
    }

    const json = parsed.data;
    if (json?.status === 'error') {
      return {
        synced: false,
        message: json.message || 'Terjadi kesalahan pada Google Apps Script.',
      };
    }

    return {
      synced: true,
      message: 'Tersinkron ke Google Sheets.',
      spreadsheetUrl: json?.spreadsheetUrl,
    };
  } catch (err) {
    return {
      synced: false,
      message: formatFetchError(err, 'Gagal menghubungi Google Apps Script.'),
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function pullFromAppsScript(
  appsScriptUrl: string,
  spreadsheetUrl?: string,
  timeoutMs = 45000,
  periodKey?: string
): Promise<{ ok: boolean; data?: Record<string, unknown[]>; spreadsheetUrl?: string; error?: string }> {
  const check = validateAppsScriptUrl(appsScriptUrl);
  if (!check.valid || !check.url) {
    return { ok: false, error: check.error || 'URL Apps Script belum dikonfigurasi.' };
  }

  const resolvedScript = await resolveSafeRemoteUrl(check.url.toString(), 'appsScript');
  if (!resolvedScript.ok || !resolvedScript.resolvedUrl) {
    return { ok: false, error: resolvedScript.error || 'URL Apps Script tidak valid.' };
  }

  let resolvedSheetUrl = spreadsheetUrl?.trim() || undefined;
  if (resolvedSheetUrl) {
    const sheetRes = await resolveSafeRemoteUrl(resolvedSheetUrl, 'spreadsheet');
    if (sheetRes.ok && sheetRes.resolvedUrl) {
      resolvedSheetUrl = sheetRes.resolvedUrl;
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const target = new URL(resolvedScript.resolvedUrl);
    target.searchParams.set('action', 'getAll');
    if (resolvedSheetUrl) {
      target.searchParams.set('spreadsheetUrl', resolvedSheetUrl);
    }
    if (periodKey) {
      target.searchParams.set('periodKey', periodKey);
    }
    const res = await fetch(target.toString(), {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
    });
    if (!res.ok) {
      return { ok: false, error: `Apps Script merespons HTTP ${res.status}` };
    }
    const rawText = await res.text();
    const parsed = parseAppsScriptJson<{
      status?: string;
      message?: string;
      spreadsheetUrl?: string;
      data?: Record<string, unknown[]>;
    }>(rawText);
    if (!parsed.ok) {
      return { ok: false, error: parsed.error };
    }
    const json = parsed.data;
    if (json.status === 'error') {
      return { ok: false, error: json.message || 'Google Apps Script mengembalikan error.' };
    }
    if (!json.data || typeof json.data !== 'object') {
      return { ok: false, error: 'Data sheet tidak ditemukan dalam respons Google Apps Script.' };
    }
    return { ok: true, data: json.data, spreadsheetUrl: json.spreadsheetUrl };
  } catch (err) {
    return {
      ok: false,
      error: formatFetchError(err, 'Gagal menarik data dari Apps Script.'),
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function pingAppsScript(
  appsScriptUrl: string,
  spreadsheetUrl?: string,
  timeoutMs = 12000,
  periodKey?: string
): Promise<{ ok: boolean; spreadsheetUrl?: string; version?: string; message?: string; error?: string }> {
  const check = validateAppsScriptUrl(appsScriptUrl);
  if (!check.valid || !check.url) {
    return { ok: false, error: check.error || 'URL Apps Script belum dikonfigurasi.' };
  }

  const resolvedScript = await resolveSafeRemoteUrl(check.url.toString(), 'appsScript');
  if (!resolvedScript.ok || !resolvedScript.resolvedUrl) {
    return { ok: false, error: resolvedScript.error || 'URL Apps Script tidak valid.' };
  }

  let resolvedSheetUrl = spreadsheetUrl?.trim() || undefined;
  if (resolvedSheetUrl) {
    const sheetRes = await resolveSafeRemoteUrl(resolvedSheetUrl, 'spreadsheet');
    if (sheetRes.ok && sheetRes.resolvedUrl) {
      resolvedSheetUrl = sheetRes.resolvedUrl;
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const target = new URL(resolvedScript.resolvedUrl);
    target.searchParams.set('action', 'ping');
    if (resolvedSheetUrl) {
      target.searchParams.set('spreadsheetUrl', resolvedSheetUrl);
    }
    if (periodKey) {
      target.searchParams.set('periodKey', periodKey);
    }
    const res = await fetch(target.toString(), {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
    });
    if (!res.ok) {
      return { ok: false, error: `Apps Script merespons HTTP ${res.status}` };
    }
    const rawText = await res.text();
    const parsed = parseAppsScriptJson<{
      status?: string;
      version?: string;
      message?: string;
      spreadsheetUrl?: string;
    }>(rawText);
    if (!parsed.ok) {
      return { ok: false, error: parsed.error };
    }
    const json = parsed.data;
    if (json.status === 'error') {
      return { ok: false, error: json.message || 'Google Apps Script mengembalikan error.' };
    }
    return {
      ok: true,
      spreadsheetUrl: json.spreadsheetUrl,
      version: json.version ? String(json.version).trim() : undefined,
      message: json.message || 'Apps Script terhubung.',
    };
  } catch (err) {
    return {
      ok: false,
      error: formatFetchError(err, 'Gagal menghubungi Google Apps Script.'),
    };
  } finally {
    clearTimeout(timer);
  }
}
