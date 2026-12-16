import crypto from 'crypto';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import * as webpush from 'web-push';
import {
  authenticateJWT,
  clearSessionCookie,
  configureJwtSecretGetter,
  extractRequestToken,
  hashPassword,
  requireRoles,
  setSessionCookie,
  signDbSetupToken,
  signJwt,
  verifyDbSetupToken,
  verifyJwt,
  verifyPassword,
  type AuthenticatedRequest,
  type DbSetupTokenPayload,
} from './server/auth.ts';
import {
  dispatchFonnteWhatsApp,
  formatAlpaMessage,
  formatPresensiMessage,
  formatTeguranTerlambatMessage,
} from './server/fonnte.ts';
import {
  pingAppsScript,
  pullFromAppsScript,
  pushToAppsScript,
  resolveSafeRemoteUrl,
} from './server/sheetsSync.ts';
import { registerWebAuthnRoutes } from './server/webauthnRoutes.ts';
import {
  appendActivityLog,
  appendParentNotification,
  createAcademicYearAndSemester,
  DEFAULT_APPS_SCRIPT_URL,
  DEFAULT_SPREADSHEET_URL,
  getAdminPasscodeMode,
  getDb,
  getFonnteToken,
  getJwtSecret,
  getJwtSecretMode,
  getOrCreateVapidKeys,
  getPeriodKey,
  getSettingSekolahForSheetsSync,
  hasAdminPasscode,
  hydrateDatabaseFromSheets,
  listAvailableAcademicYears,
  normalizeGuruNip,
  removeSharedAdminByUsername,
  resetAdminPasscodeDefault,
  resetSchoolDataKeepUsers,
  restoreDatabaseFromBackup,
  saveDb,
  seedSampleSchoolDataset,
  setActivitySyncHook,
  setAdminPasscode,
  setFonnteToken,
  setJwtSecret,
  switchAcademicYearAndSemester,
  syncDerivedKelas,
  syncDerivedPejabatFromGuru,
  toPublicUser,
  verifyAdminPasscode,
  wibNowHHMM,
  wibTodayISO,
  wibWeekdayIndex,
  type StarDatabase,
} from './server/store.ts';
import {
  formatNisn,
  type ActivityCategory,
  type ActivityLog,
  type AttendanceStatus,
  type GuruRole,
  type ParentNotification,
  type PermissionKey,
  type PushSubscriptionRecord,
  type SheetGuru,
  type SheetIzin,
  type SheetKelas,
  type SheetPelanggaran,
  type SheetPresensi,
  type SheetSiswa,
  type SheetUser,
  type SignatureMode,
  type UserRole,
  type WeeklyChartDay,
  type WhatsAppLog,
} from './src/types/star.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config();
configureJwtSecretGetter(getJwtSecret);
// Ensure persistent default JWT secret, VAPID keys & default emergency Admin Passcode (123456) are initialized on boot
getJwtSecret();
hasAdminPasscode();
const vapidKeys = getOrCreateVapidKeys();
webpush.setVapidDetails('mailto:admin@star-tarakanita.sch.id', vapidKeys.publicKey, vapidKeys.privateKey);

function resolveServerPort(): number {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    if ((args[i] === '--port' || args[i] === '-p') && args[i + 1]) {
      const p = Number(args[i + 1]);
      if (!Number.isNaN(p) && p > 0) return p;
    }
    if (args[i].startsWith('--port=')) {
      const p = Number(args[i].split('=')[1]);
      if (!Number.isNaN(p) && p > 0) return p;
    }
  }
  if (process.env.PORT) {
    const p = Number(process.env.PORT);
    if (!Number.isNaN(p) && p > 0) return p;
  }
  // If running in AI Studio cloud preview environment, maintain port 3000
  if (process.env.DEFAULT_APP_PORT || process.env.CONTROL_PLANE_PORT || process.env.K_SERVICE) {
    return 3000;
  }
  // Default port for on-premise / local server computer
  return 7410;
}

const PORT = resolveServerPort();
const VALID_ROLES: UserRole[] = [
  'Admin',
  'Kepsek',
  'WKS',
  'Walas',
  'Siswa',
  'Ortu',
  'Guru_Mapel',
];

const SAFE_SIGNATURE_DATA_URL_RE = /^data:image\/(?:png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/;

function sanitizeSignatureImageUrl(raw: unknown): { ok: boolean; value: string; error?: string } {
  if (raw === undefined || raw === null) return { ok: true, value: '' };
  const trimmed = String(raw).trim();
  if (!trimmed) return { ok: true, value: '' };
  if (trimmed.length > 48000) {
    return {
      ok: false,
      value: '',
      error: 'Ukuran gambar tanda tangan terlalu besar. Gunakan gambar kecil/terkompresi (maks ~35 KB).',
    };
  }
  if (!SAFE_SIGNATURE_DATA_URL_RE.test(trimmed)) {
    return {
      ok: false,
      value: '',
      error: 'Format gambar tanda tangan harus PNG, JPG/JPEG, atau WEBP.',
    };
  }
  return { ok: true, value: trimmed };
}

function sanitizeSignatureMode(raw: unknown, hasImage: boolean): SignatureMode {
  if (raw === 'image' && hasImage) return 'image';
  return 'barcode';
}

function calcHaversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

function todayISO(): string {
  return wibTodayISO(0);
}

function nowTimeHHMM(): string {
  return wibNowHHMM();
}

function findGuruForAuthUser(
  db: StarDatabase,
  username: string,
  nisnNip: string,
  namaLengkap?: string
): SheetGuru | null {
  const cleanNip = normalizeGuruNip(nisnNip);
  const cleanUsername = String(username || '').trim().toLowerCase();
  const cleanNama = String(namaLengkap || '').trim().toLowerCase();
  return (
    db.Guru.find((g) => {
      const gNip = normalizeGuruNip(g.NIP);
      if (cleanNip && gNip && gNip === cleanNip) return true;
      const syntheticKey = `guru_${g.Nama_Guru.trim().replace(/\s+/g, '_').toLowerCase()}`;
      if (cleanUsername && syntheticKey === cleanUsername) return true;
      if (nisnNip && syntheticKey === String(nisnNip).trim().toLowerCase()) return true;
      const gName = g.Nama_Guru.trim().toLowerCase();
      if (cleanNama && gName === cleanNama) return true;
      if (cleanUsername && gName === cleanUsername) return true;
      return false;
    }) || null
  );
}

function getWalasClassForUser(username: string, nisnNip: string): string {
  const db = getDb();
  const cleanUser = String(username || '').trim().toLowerCase();
  const user = db.Users.find((u) => u.Username.toLowerCase() === cleanUser);
  const guru = findGuruForAuthUser(db, username, nisnNip, user?.Nama_Lengkap);
  return guru?.Kelas_Wali || '';
}

const parentSseClients = new Map<string, Set<express.Response>>();

function registerParentSseClient(nisn: string, res: express.Response): () => void {
  const cleanNisn = String(nisn || '').trim();
  let set = parentSseClients.get(cleanNisn);
  if (!set) {
    set = new Set();
    parentSseClients.set(cleanNisn, set);
  }
  set.add(res);
  return () => {
    const cur = parentSseClients.get(cleanNisn);
    if (!cur) return;
    cur.delete(res);
    if (cur.size === 0) {
      parentSseClients.delete(cleanNisn);
    }
  };
}

async function emitParentNotification(
  db: StarDatabase,
  params: {
    nisn: string;
    namaSiswa: string;
    kelas: string;
    tipe: 'masuk' | 'pulang' | 'izin' | 'alpa';
    status: string;
    jam: string;
    metode: string;
    alasanTerlambat?: string;
    extraDetail?: string;
  }
): Promise<ParentNotification> {
  const schoolName = db.Setting_Sekolah.Nama_Sekolah || 'STAR Tarakanita';
  let title = `Kehadiran ${params.namaSiswa}`;
  let message = `${params.namaSiswa} (${params.kelas}) tercatat ${params.status} pada ${params.jam}.`;

  if (params.tipe === 'masuk') {
    title =
      params.status === 'Terlambat'
        ? `Ananda Terlambat: ${params.namaSiswa}`
        : `Ananda Hadir di Sekolah: ${params.namaSiswa}`;
    message = `${params.namaSiswa} (${params.kelas}) melakukan presensi masuk pukul ${params.jam} WIB (${params.status}) melalui ${params.metode}.${
      params.alasanTerlambat ? ` Alasan: ${params.alasanTerlambat}.` : ''
    }`;
  } else if (params.tipe === 'pulang') {
    title = `Ananda Sudah Pulang: ${params.namaSiswa}`;
    message = `${params.namaSiswa} (${params.kelas}) mencatat presensi pulang pukul ${params.jam} WIB (${params.metode}).`;
  } else if (params.tipe === 'izin') {
    title = `Status Izin/Sakit: ${params.namaSiswa}`;
    message = `Pengajuan untuk ${params.namaSiswa} (${params.kelas}) berstatus ${params.status}${
      params.extraDetail ? ` (${params.extraDetail})` : ''
    }.`;
  } else if (params.tipe === 'alpa') {
    title = `Peringatan Ketidakhadiran: ${params.namaSiswa}`;
    message = `${params.namaSiswa} (${params.kelas}) belum tercatat hadir pada pengecekan ${params.jam} WIB (${params.status}).`;
  }

  const notif: ParentNotification = {
    ID: `PNTF-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    Timestamp: new Date().toISOString(),
    NISN: params.nisn,
    Nama_Siswa: params.namaSiswa,
    Kelas: params.kelas,
    Tipe: params.tipe,
    Status: params.status,
    Jam: params.jam,
    Title: title,
    Message: `${message} — ${schoolName}`,
    Metode: params.metode,
    Read: false,
  };

  appendParentNotification(db, notif);
  saveDb(db);

  // 1) Broadcast to open Parent/Student PWA SSE streams
  const listeners = parentSseClients.get(params.nisn);
  if (listeners && listeners.size > 0) {
    const payload = `event: attendance\ndata: ${JSON.stringify(notif)}\n\n`;
    for (const clientRes of listeners) {
      try {
        clientRes.write(payload);
      } catch {
        // ignore broken SSE socket; close handler cleans up
      }
    }
  }

  // 2) Dispatch true Web Push notifications to registered parent devices
  const subs = (db.PushSubscriptions || []).filter((s) => s.nisn === params.nisn);
  if (subs.length > 0) {
    const pushPayload = JSON.stringify({
      id: notif.ID,
      title: notif.Title,
      body: notif.Message,
      tag: notif.ID,
      url: './',
      tab: 'notifikasi',
      nisn: notif.NISN,
      tipe: notif.Tipe,
      status: notif.Status,
    });
    const results = await Promise.allSettled(
      subs.map((sub) =>
        webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: sub.keys,
          },
          pushPayload
        )
      )
    );

    const deadEndpoints = new Set<string>();
    results.forEach((result, i) => {
      if (result.status === 'rejected') {
        const errObj = result.reason as { statusCode?: number };
        if (errObj?.statusCode === 404 || errObj?.statusCode === 410) {
          deadEndpoints.add(subs[i].endpoint);
        }
      }
    });

    if (deadEndpoints.size > 0) {
      const latestDb = getDb();
      latestDb.PushSubscriptions = (latestDb.PushSubscriptions || []).filter(
        (s) => !deadEndpoints.has(s.endpoint)
      );
      saveDb(latestDb);
    }
  }

  return notif;
}

function sanitizeSettingsForRole<T extends {
  Spreadsheet_URL: string;
  Apps_Script_URL: string;
  Last_Sync_At: string;
  Last_Sync_Status: 'Sukses' | 'Gagal' | 'Belum';
  Last_Sync_Message: string;
  Sheets_Connected?: boolean;
  Pending_Sheets_Sync?: number;
  Spreadsheet_Online?: boolean;
  Last_Connectivity_Check_At?: string;
  Auto_WA_Presensi_Ortu?: boolean;
}>(settings: T, role: UserRole): T {
  const sheetsConnected = Boolean(settings.Apps_Script_URL?.trim());
  const pendingCount = settings.Pending_Sheets_Sync ?? 0;
  const spreadsheetOnline =
    typeof settings.Spreadsheet_Online === 'boolean'
      ? settings.Spreadsheet_Online
      : sheetsConnected;
  const lastConnectivityCheckAt = settings.Last_Connectivity_Check_At || '';
  if (role === 'Admin') {
    return {
      ...settings,
      Auto_WA_Presensi_Ortu: Boolean(settings.Auto_WA_Presensi_Ortu),
      Sheets_Connected: sheetsConnected,
      Pending_Sheets_Sync: pendingCount,
      Spreadsheet_Online: spreadsheetOnline,
      Last_Connectivity_Check_At: lastConnectivityCheckAt,
    };
  }
  return {
    ...settings,
    Spreadsheet_URL: '',
    Apps_Script_URL: '',
    Last_Sync_Message: '',
    Sheets_Connected: sheetsConnected,
    Pending_Sheets_Sync: pendingCount,
    Spreadsheet_Online: spreadsheetOnline,
    Last_Connectivity_Check_At: lastConnectivityCheckAt,
    Auto_WA_Presensi_Ortu: Boolean(settings.Auto_WA_Presensi_Ortu),
    Fonnte_Configured: false,
  };
}

interface SystemSseClient {
  res: express.Response;
  role: UserRole;
}

const systemSseClients = new Set<SystemSseClient>();

function broadcastDbStatus(): void {
  if (systemSseClients.size === 0) return;
  const db = getDb();
  for (const client of systemSseClients) {
    try {
      const payload = sanitizeSettingsForRole(db.Setting_Sekolah, client.role);
      client.res.write(`event: db-status\ndata: ${JSON.stringify(payload)}\n\n`);
    } catch {
      systemSseClients.delete(client);
    }
  }
}

interface QueuedPushJob {
  action: string;
  sheet: string;
  payload: unknown;
  periodKey?: string;
}

const sheetsPushQueue: QueuedPushJob[] = [];
let sheetsPushWorkerRunning = false;
let needsFullReconcileAfterFailure = false;
let sheetsRetryTimer: ReturnType<typeof setTimeout> | null = null;
let sheetsRetryAttempts = 0;

function buildFullSheetsPayload(db: StarDatabase): Record<string, unknown> {
  return {
    Users: db.Users,
    Users_Siswa: db.Users.filter((u) => u.Role === 'Siswa'),
    Users_Ortu: db.Users.filter((u) => u.Role === 'Ortu'),
    Users_Guru: db.Users.filter(
      (u) => u.Role === 'Walas' || u.Role === 'Guru_Mapel' || u.Role === 'WKS' || u.Role === 'Kepsek'
    ),
    Siswa: db.Siswa,
    Guru: db.Guru,
    Kelas: db.Kelas,
    Presensi: db.Presensi,
    Izin: db.Izin,
    Setting_Sekolah: getSettingSekolahForSheetsSync(),
    Pelanggaran: db.Pelanggaran,
    Log_WA: db.WhatsAppLogs,
    Log_Aktivitas: db.ActivityLogs,
  };
}

function clearSheetsRetryTimer(): void {
  if (sheetsRetryTimer) {
    clearTimeout(sheetsRetryTimer);
    sheetsRetryTimer = null;
  }
  sheetsRetryAttempts = 0;
}

function scheduleSheetsRetry(): void {
  if (sheetsRetryTimer) return;
  const delayMs = Math.min(5000 * Math.pow(2, sheetsRetryAttempts), 60_000);
  sheetsRetryAttempts = Math.min(sheetsRetryAttempts + 1, 6);
  sheetsRetryTimer = setTimeout(() => {
    sheetsRetryTimer = null;
    const latest = getDb();
    if (!latest.Setting_Sekolah.Apps_Script_URL) return;
    if (
      sheetsPushQueue.length === 0 &&
      !sheetsPushWorkerRunning &&
      ((latest.Setting_Sekolah.Pending_Sheets_Sync || 0) > 0 || needsFullReconcileAfterFailure)
    ) {
      needsFullReconcileAfterFailure = false;
      trackSheetsPush('syncAll', 'ALL', buildFullSheetsPayload(latest));
    } else if (sheetsPushQueue.length > 0 && !sheetsPushWorkerRunning) {
      void processSheetsPushQueue();
    }
  }, delayMs);
}

async function processSheetsPushQueue(): Promise<void> {
  if (sheetsPushWorkerRunning) return;
  sheetsPushWorkerRunning = true;
  try {
    while (sheetsPushQueue.length > 0) {
      const job = sheetsPushQueue.shift()!;
      const db = getDb();
      const scriptUrl = db.Setting_Sekolah.Apps_Script_URL;
      const sheetUrl = db.Setting_Sekolah.Spreadsheet_URL;
      const activePeriodKey = getPeriodKey(db.Setting_Sekolah.Tahun_Ajaran, db.Setting_Sekolah.Semester);
      const targetPeriodKey = job.periodKey || activePeriodKey;
      if (!scriptUrl) {
        db.Setting_Sekolah.Last_Sync_Status = 'Gagal';
        db.Setting_Sekolah.Spreadsheet_Online = false;
        db.Setting_Sekolah.Last_Sync_Message = 'URL Apps Script belum dikonfigurasi.';
        saveDb(db);
        broadcastDbStatus();
        continue;
      }

      const res = await pushToAppsScript(
        scriptUrl,
        job.action,
        job.sheet,
        job.payload,
        sheetUrl,
        undefined,
        targetPeriodKey
      );
      const latest = getDb();
      const nowIso = new Date().toISOString();
      latest.Setting_Sekolah.Last_Sync_At = nowIso;
      latest.Setting_Sekolah.Last_Connectivity_Check_At = nowIso;

      if (res.synced) {
        clearSheetsRetryTimer();
        latest.Setting_Sekolah.Last_Sync_Status = 'Sukses';
        latest.Setting_Sekolah.Last_Sync_Message = res.message;
        latest.Setting_Sekolah.Spreadsheet_Online = true;
        latest.Setting_Sekolah.Pending_Sheets_Sync = sheetsPushQueue.length;
        if (!latest.Setting_Sekolah.Spreadsheet_URL && res.spreadsheetUrl) {
          latest.Setting_Sekolah.Spreadsheet_URL = res.spreadsheetUrl;
        }
        const isFullAll13Job =
          (job.action === 'syncAll' || job.action === 'ensureAndSyncAll') &&
          job.sheet === 'ALL' &&
          Boolean(
            job.payload &&
              typeof job.payload === 'object' &&
              !Array.isArray(job.payload) &&
              Object.keys(job.payload as Record<string, unknown>).length >= 13
          );
        if (needsFullReconcileAfterFailure && !isFullAll13Job) {
          needsFullReconcileAfterFailure = false;
          // Queue full 13-sheet reconciliation so prior failed pushes are never left behind
          sheetsPushQueue.push({
            action: 'syncAll',
            sheet: 'ALL',
            payload: buildFullSheetsPayload(latest),
            periodKey: getPeriodKey(latest.Setting_Sekolah.Tahun_Ajaran, latest.Setting_Sekolah.Semester),
          });
          latest.Setting_Sekolah.Pending_Sheets_Sync = sheetsPushQueue.length;
        } else if (isFullAll13Job) {
          needsFullReconcileAfterFailure = false;
        }
      } else {
        needsFullReconcileAfterFailure = true;
        latest.Setting_Sekolah.Last_Sync_Status = 'Gagal';
        latest.Setting_Sekolah.Last_Sync_Message = res.message;
        latest.Setting_Sekolah.Spreadsheet_Online = false;
        latest.Setting_Sekolah.Pending_Sheets_Sync = Math.max(
          sheetsPushQueue.length + 1,
          latest.Setting_Sekolah.Pending_Sheets_Sync || 1
        );
        scheduleSheetsRetry();
      }
      saveDb(latest);
      broadcastDbStatus();
    }
  } finally {
    sheetsPushWorkerRunning = false;
    if (sheetsPushQueue.length > 0) {
      void processSheetsPushQueue();
    }
  }
}

function trackSheetsPush(
  action: string,
  sheet: string,
  payload: unknown
): void {
  const currentDb = getDb();
  const scriptUrl = currentDb.Setting_Sekolah.Apps_Script_URL;
  if (!scriptUrl) {
    currentDb.Setting_Sekolah.Pending_Sheets_Sync = (currentDb.Setting_Sekolah.Pending_Sheets_Sync || 0) + 1;
    currentDb.Setting_Sekolah.Last_Sync_Status = 'Gagal';
    currentDb.Setting_Sekolah.Spreadsheet_Online = false;
    saveDb(currentDb);
    broadcastDbStatus();
    return;
  }

  let nextAction = action;
  let nextPayload = payload;

  const currentPeriodKey = getPeriodKey(
    currentDb.Setting_Sekolah.Tahun_Ajaran,
    currentDb.Setting_Sekolah.Semester
  );

  // Merge pending syncAll / ensureAndSyncAll jobs (only within the same academic period)
  if (
    (action === 'syncAll' || action === 'ensureAndSyncAll') &&
    sheet === 'ALL' &&
    payload &&
    typeof payload === 'object' &&
    !Array.isArray(payload)
  ) {
    const mergedPayload: Record<string, unknown> = {};
    for (let i = 0; i < sheetsPushQueue.length; i++) {
      const q = sheetsPushQueue[i];
      if ((q.periodKey || currentPeriodKey) !== currentPeriodKey) continue;
      if (
        (q.action === 'syncAll' || q.action === 'ensureAndSyncAll') &&
        q.sheet === 'ALL' &&
        q.payload &&
        typeof q.payload === 'object' &&
        !Array.isArray(q.payload)
      ) {
        if (q.action === 'ensureAndSyncAll') nextAction = 'ensureAndSyncAll';
        Object.assign(mergedPayload, q.payload as Record<string, unknown>);
      }
    }
    Object.assign(mergedPayload, payload as Record<string, unknown>);
    const coveredSheets = new Set(Object.keys(mergedPayload));
    for (let i = sheetsPushQueue.length - 1; i >= 0; i--) {
      const q = sheetsPushQueue[i];
      if ((q.periodKey || currentPeriodKey) !== currentPeriodKey) continue;
      if (
        ((q.action === 'syncAll' || q.action === 'ensureAndSyncAll') && q.sheet === 'ALL') ||
        coveredSheets.has(q.sheet)
      ) {
        sheetsPushQueue.splice(i, 1);
      }
    }
    nextPayload = mergedPayload;
  }

  sheetsPushQueue.push({ action: nextAction, sheet, payload: nextPayload, periodKey: currentPeriodKey });
  currentDb.Setting_Sekolah.Pending_Sheets_Sync = sheetsPushQueue.length + (sheetsPushWorkerRunning ? 1 : 0);
  saveDb(currentDb);
  broadcastDbStatus();
  void processSheetsPushQueue();
}

let connectivityCheckInFlight = false;

async function performConnectivityCheck(): Promise<{ online: boolean; message: string; checkedAt: string }> {
  if (connectivityCheckInFlight) {
    const cur = getDb().Setting_Sekolah;
    return {
      online: Boolean(cur.Spreadsheet_Online),
      message: cur.Last_Sync_Message || '',
      checkedAt: cur.Last_Connectivity_Check_At || new Date().toISOString(),
    };
  }
  connectivityCheckInFlight = true;
  try {
    const db = getDb();
    const scriptUrl = db.Setting_Sekolah.Apps_Script_URL;
    const sheetUrl = db.Setting_Sekolah.Spreadsheet_URL;
    const checkedAt = new Date().toISOString();
    if (!scriptUrl) {
      db.Setting_Sekolah.Spreadsheet_Online = false;
      db.Setting_Sekolah.Last_Connectivity_Check_At = checkedAt;
      saveDb(db);
      broadcastDbStatus();
      return { online: false, message: 'URL Apps Script belum diatur.', checkedAt };
    }

    const periodKey = getPeriodKey(db.Setting_Sekolah.Tahun_Ajaran, db.Setting_Sekolah.Semester);
    const res = await pingAppsScript(scriptUrl, sheetUrl, 12000, periodKey);
    const latest = getDb();
    latest.Setting_Sekolah.Last_Connectivity_Check_At = checkedAt;
    latest.Setting_Sekolah.Spreadsheet_Online = res.ok;
    if (res.ok && res.version) {
      latest.Setting_Sekolah.App_Script_Version = res.version;
    }
    if (res.ok && res.spreadsheetUrl && !latest.Setting_Sekolah.Spreadsheet_URL) {
      latest.Setting_Sekolah.Spreadsheet_URL = res.spreadsheetUrl;
    }
    if (res.ok && (latest.Setting_Sekolah.Pending_Sheets_Sync || 0) > 0 && sheetsPushQueue.length === 0 && !sheetsPushWorkerRunning) {
      // Auto-reconcile any pending local edits once connectivity comes back online
      clearSheetsRetryTimer();
      needsFullReconcileAfterFailure = false;
      trackSheetsPush('syncAll', 'ALL', buildFullSheetsPayload(latest));
    } else {
      saveDb(latest);
      broadcastDbStatus();
    }
    return {
      online: res.ok,
      message: res.ok ? res.message || 'Spreadsheet Online.' : res.error || 'Spreadsheet Offline.',
      checkedAt,
    };
  } finally {
    connectivityCheckInFlight = false;
  }
}

setActivitySyncHook((entry) => {
  trackSheetsPush('upsert', 'Log_Aktivitas', entry);
});

type ActivityActor = {
  username: string;
  nama: string;
  role: UserRole | 'System';
};

function actorFromReq(req?: AuthenticatedRequest): ActivityActor {
  if (req?.authUser) {
    return {
      username: req.authUser.username || 'system',
      nama: req.authUser.nama || req.authUser.username || 'User',
      role: req.authUser.role || 'System',
    };
  }
  return { username: 'system', nama: 'Sistem STAR', role: 'System' };
}

function recordActivity(
  db: StarDatabase,
  actor: ActivityActor,
  kategori: ActivityCategory,
  aksi: string,
  detail: string,
  syncToSheets = true
): ActivityLog {
  const entry: ActivityLog = {
    ID: `ACT-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    Timestamp: new Date().toISOString(),
    Username: actor.username,
    Nama: actor.nama,
    Role: actor.role,
    Kategori: kategori,
    Aksi: aksi,
    Detail: detail.slice(0, 400),
  };
  appendActivityLog(db, entry);
  saveDb(db);
  if (syncToSheets && db.Setting_Sekolah.Apps_Script_URL) {
    trackSheetsPush('upsert', 'Log_Aktivitas', entry);
  }
  return entry;
}

const BIOMETRIC_CHALLENGE_TTL_MS = 2 * 60 * 1000;
const biometricChallenges = new Map<
  string,
  { challenge: string; username: string; expiresAt: number }
>();

function issueBiometricChallenge(username: string): { challengeId: string; challenge: string } {
  const now = Date.now();
  for (const [k, v] of biometricChallenges.entries()) {
    if (v.expiresAt <= now) biometricChallenges.delete(k);
  }
  const challengeId = crypto.randomUUID();
  const challenge = crypto.randomBytes(32).toString('base64url');
  biometricChallenges.set(challengeId, {
    challenge,
    username,
    expiresAt: now + BIOMETRIC_CHALLENGE_TTL_MS,
  });
  return { challengeId, challenge };
}

function consumeBiometricChallenge(challengeId: string, username: string): boolean {
  const entry = biometricChallenges.get(challengeId);
  if (!entry) return false;
  biometricChallenges.delete(challengeId);
  return entry.expiresAt > Date.now() && entry.username === username;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '10mb' }));

  // Support both root (`/`) and subpath (`/star/`, e.g. http://tarakanita.ddns.net:7410/star/)
  const configuredBase = (process.env.APP_BASE_PATH || '/star').trim().replace(/\/+$/, '');
  const basePrefixes = Array.from(new Set(['/star', configuredBase].filter((p) => p && p !== '/')));
  app.use((req, res, next) => {
    for (const prefix of basePrefixes) {
      if (req.path === prefix && (req.method === 'GET' || req.method === 'HEAD')) {
        const qIdx = req.url.indexOf('?');
        const query = qIdx >= 0 ? req.url.slice(qIdx) : '';
        res.redirect(301, `${prefix}/${query}`);
        return;
      }
      if (req.url === `${prefix}/` || req.url.startsWith(`${prefix}/`) || req.url.startsWith(`${prefix}?`)) {
        req.url = req.url.slice(prefix.length) || '/';
        break;
      }
    }
    next();
  });

  // Register public/auth WebAuthn biometric login & registration routes
  registerWebAuthnRoutes(app);

  // Public Health & API Docs
  app.get('/api/health', (_req, res) => {
    const db = getDb();
    res.json({
      status: 'ok',
      service: 'STAR - School of Tarakanita Attendance Record',
      port: PORT,
      tahunAjaran: db.Setting_Sekolah.Tahun_Ajaran,
      semester: db.Setting_Sekolah.Semester,
      periodKey: getPeriodKey(db.Setting_Sekolah.Tahun_Ajaran, db.Setting_Sekolah.Semester),
      appsScriptConfigured: Boolean(db.Setting_Sekolah.Apps_Script_URL),
      fonnteConfigured: Boolean(getFonnteToken()),
      jwtConfigured: true,
      jwtMode: getJwtSecretMode(),
      adminPasscodeConfigured: hasAdminPasscode(),
      adminPasscodeMode: getAdminPasscodeMode(),
    });
  });

  app.get('/api/docs', (_req, res) => {
    res.json({
      title: 'STAR Attendance REST API (JWT Protected)',
      version: '1.3.0',
      authScheme: 'Authorization: Bearer <JWT_TOKEN>',
      endpoints: [
        { method: 'GET', path: '/api/auth/status', auth: 'Public', desc: 'Cek status inisialisasi admin pertama kali & koneksi database.' },
        { method: 'POST', path: '/api/auth/bootstrap', auth: 'Public (One-Time)', desc: 'Klaim akun Admin sekolah pertama kali.' },
        { method: 'POST', path: '/api/auth/login', auth: 'Public', desc: 'Login dengan Username & Password sekaligus menarik data terbaru dari Google Spreadsheet.' },
        { method: 'GET', path: '/api/auth/me', auth: 'Bearer JWT', desc: 'Mengambil profil pengguna dan data Siswa/Guru terkait.' },
        { method: 'POST', path: '/api/auth/change-password', auth: 'Bearer JWT', desc: 'Reset password mandiri (disarankan pada login awal).' },
        { method: 'GET', path: '/api/system/events', auth: 'Bearer JWT / Cookie', desc: 'Stream SSE real-time untuk pembaruan status sinkronisasi & konektivitas Online/Offline.' },
        { method: 'POST', path: '/api/system/connectivity-check', auth: 'Bearer JWT', desc: 'Cek langsung status Online/Offline koneksi ke Google Spreadsheet.' },
        { method: 'POST', path: '/api/biometric/challenge', auth: 'Bearer JWT', desc: 'Membuat challenge acak satu kali pakai untuk sensor fingerprint WebAuthn.' },
        { method: 'GET', path: '/api/dashboard/summary', auth: 'Bearer JWT', desc: 'Statistik real-time & grafik mingguan sesuai Role (RBAC).' },
        { method: 'GET/POST/PUT/DELETE', path: '/api/siswa', auth: 'Bearer JWT', desc: 'Kelola data siswa, import Excel massal, dan registrasi biometrik fingerprint.' },
        { method: 'PUT/DELETE', path: '/api/siswa/:nisn/fingerprint', auth: 'Bearer JWT (Admin/Siswa)', desc: 'Daftarkan atau hapus ID/template fingerprint siswa ke sheet Siswa.' },
        { method: 'PUT', path: '/api/siswa/my-parent-whatsapp', auth: 'Bearer JWT (Siswa/Ortu)', desc: 'Perbarui No. WhatsApp Orang Tua secara mandiri dan sinkron langsung ke sheet Siswa, Users, Users_Siswa & Users_Ortu.' },
        { method: 'POST', path: '/api/users/bulk-generate-siswa', auth: 'Bearer JWT (Admin)', desc: 'Generate akun Siswa & Orang Tua secara idempoten (skip akun yang sudah ada).' },
        { method: 'POST', path: '/api/users/bulk-generate-guru', auth: 'Bearer JWT (Admin)', desc: 'Generate akun Guru & Walas secara idempoten (skip akun yang sudah ada).' },
        { method: 'GET/POST', path: '/api/presensi', auth: 'Bearer JWT', desc: 'Catat absen masuk/pulang (GPS+QR+Fingerprint), alasan keterlambatan & trigger WhatsApp Fonnte otomatis.' },
        { method: 'PUT', path: '/api/presensi/:id/alasan-terlambat', auth: 'Bearer JWT', desc: 'Input/perbarui alasan keterlambatan siswa dan sinkron ke sheet Presensi & Pelanggaran.' },
        { method: 'POST', path: '/api/presensi/scan-gerbang', auth: 'Bearer JWT (Petugas)', desc: 'Validasi scan barcode atau fingerprint siswa oleh petugas sekolah (Admin/WKS/Walas/Guru).' },
        { method: 'POST', path: '/api/presensi/sync', auth: 'Bearer JWT', desc: 'Sinkronisasi antrean absensi offline ke server & Google Sheets.' },
        { method: 'GET/POST/PATCH', path: '/api/izin', auth: 'Bearer JWT', desc: 'Pengajuan & persetujuan Izin/Sakit berjenjang (Walas/WKS/Kepsek).' },
        { method: 'GET/POST/PATCH', path: '/api/pelanggaran', auth: 'Bearer JWT', desc: 'Catatan pelanggaran keterlambatan/alpa & tindak lanjut.' },
        { method: 'POST', path: '/api/notifications/whatsapp', auth: 'Bearer JWT', desc: 'Proxy aman pengiriman pesan WhatsApp melalui Fonnte API & sinkron sheet Log_WA.' },
        { method: 'GET/DELETE', path: '/api/activity-logs', auth: 'Bearer JWT (Admin/Kepsek/WKS)', desc: 'Riwayat log audit aktivitas & bersihkan seluruh Log Aktivitas (khusus Admin).' },
        { method: 'POST', path: '/api/cron/check-alpa', auth: 'Bearer JWT (Admin/WKS)', desc: 'Pengecekan otomatis jam 08:00 untuk siswa yang belum hadir + kirim WA Alpa.' },
        { method: 'POST', path: '/api/sheets/sync', auth: 'Bearer JWT (Admin/Kepsek/Walas)', desc: 'Sinkronisasi 2-arah penuh dengan Google Apps Script v1.3.0 (13 Sheet terpisah per Tahun Ajaran & Semester).' },
        { method: 'GET/POST', path: '/api/academic-years & /switch & /create', auth: 'Bearer JWT (Admin)', desc: 'Kelola, pindah & buat periode Tahun Ajaran & Semester terpisah dengan akun Admin tetap aktif lintas tahun.' },
        { method: 'GET/POST', path: '/api/backup & /api/restore', auth: 'Bearer JWT (Admin)', desc: 'Cadangkan & pulihkan 13-Sheet database (.json/.xlsx).' },
        { method: 'POST', path: '/api/admin/seed-sample', auth: 'Bearer JWT (Admin)', desc: 'Muat data percobaan Siswa, Guru, Kelas, Presensi, Izin & Pelanggaran tanpa membuat akun login.' },
        { method: 'POST', path: '/api/admin/reset-data', auth: 'Bearer JWT (Admin)', desc: 'Reset seluruh data ke 0/default dan hapus semua akun selain Admin (akun Admin tetap aktif).' },
      ],
    });
  });

  // Auto-pull existing school data & sync JWT_Secret with built-in Google Spreadsheet on startup & login
  let activePullPromise: Promise<boolean> | null = null;
  let lastPullSuccessAt = 0;

  async function syncPullFromGoogleSheets(options?: { timeoutMs?: number; minIntervalMs?: number }): Promise<boolean> {
    const db = getDb();
    if (!db.Setting_Sekolah.Apps_Script_URL) return false;
    // Do not overwrite local unsynced mutations waiting in the queue
    if ((db.Setting_Sekolah.Pending_Sheets_Sync || 0) > 0 || sheetsPushQueue.length > 0 || sheetsPushWorkerRunning) {
      return false;
    }
    const minInterval = options?.minIntervalMs ?? 0;
    if (minInterval > 0 && Date.now() - lastPullSuccessAt < minInterval) {
      return true;
    }
    if (!activePullPromise) {
      activePullPromise = (async () => {
        try {
          const periodKey = getPeriodKey(db.Setting_Sekolah.Tahun_Ajaran, db.Setting_Sekolah.Semester);
          const pulled = await pullFromAppsScript(
            db.Setting_Sekolah.Apps_Script_URL,
            db.Setting_Sekolah.Spreadsheet_URL,
            options?.timeoutMs ?? 15000,
            periodKey
          );
          const nowIso = new Date().toISOString();
          if (pulled.ok && pulled.data) {
            const { importedCounts, sheetHasJwtSecret } = hydrateDatabaseFromSheets(pulled.data);
            const latest = getDb();
            latest.Setting_Sekolah.Spreadsheet_Online = true;
            latest.Setting_Sekolah.Last_Connectivity_Check_At = nowIso;
            latest.Setting_Sekolah.Last_Sync_At = nowIso;
            latest.Setting_Sekolah.Last_Sync_Status = 'Sukses';
            if (Object.keys(importedCounts).length > 0) {
              latest.Setting_Sekolah.Last_Sync_Message = 'Data berhasil ditarik otomatis dari Google Spreadsheet.';
            }
            if (!latest.Setting_Sekolah.Spreadsheet_URL && pulled.spreadsheetUrl) {
              latest.Setting_Sekolah.Spreadsheet_URL = pulled.spreadsheetUrl;
            }
            saveDb(latest);
            broadcastDbStatus();
            lastPullSuccessAt = Date.now();

            if (!sheetHasJwtSecret && latest.Setting_Sekolah.Apps_Script_URL) {
              trackSheetsPush('syncAll', 'ALL', { Setting_Sekolah: getSettingSekolahForSheetsSync() });
            }
            return true;
          } else {
            const latest = getDb();
            latest.Setting_Sekolah.Spreadsheet_Online = false;
            latest.Setting_Sekolah.Last_Connectivity_Check_At = nowIso;
            saveDb(latest);
            broadcastDbStatus();
            return false;
          }
        } catch {
          return false;
        } finally {
          activePullPromise = null;
        }
      })();
    }
    return activePullPromise;
  }

  let bootPullPromise: Promise<boolean> | null = null;
  const triggerBootPullIfNeeded = () => {
    const bootDb = getDb();
    if (bootDb.Setting_Sekolah.Apps_Script_URL && !bootPullPromise) {
      bootPullPromise = syncPullFromGoogleSheets({ timeoutMs: 25000, minIntervalMs: 10000 });
    }
    return bootPullPromise;
  };
  triggerBootPullIfNeeded();

  // Auth Status & First-Run Admin Bootstrap (never leaks Spreadsheet URL publicly)
  app.get('/api/auth/status', async (_req, res) => {
    const dbBefore = getDb();
    const pendingPull = triggerBootPullIfNeeded();
    if (pendingPull && dbBefore.Users.length === 0) {
      await Promise.race([pendingPull, new Promise((resolve) => setTimeout(resolve, 4500))]);
    }
    const db = getDb();
    const hasAdmin = db.Users.some((u) => u.Role === 'Admin');
    res.json({
      needsBootstrap: !hasAdmin,
      hasUsers: db.Users.length > 0,
      schoolName: db.Setting_Sekolah.Nama_Sekolah,
      tahunAjaran: db.Setting_Sekolah.Tahun_Ajaran || '2025/2026',
      semester: db.Setting_Sekolah.Semester || 'Gasal',
      periodKey: getPeriodKey(db.Setting_Sekolah.Tahun_Ajaran, db.Setting_Sekolah.Semester),
      databaseConnected: Boolean(db.Setting_Sekolah.Apps_Script_URL?.trim()),
      logoUrl: db.Setting_Sekolah.Logo_Sekolah_URL,
      bannerUrl: db.Setting_Sekolah.Banner_Sekolah_URL,
    });
  });

  app.post('/api/auth/bootstrap', (req, res) => {
    const db = getDb();
    const hasAdmin = db.Users.some((u) => u.Role === 'Admin');
    if (hasAdmin) {
      res.status(403).json({ error: 'Akun Admin sudah aktif. Silakan login.' });
      return;
    }

    const { username, password, namaLengkap, noHp } = req.body as {
      username?: string;
      password?: string;
      namaLengkap?: string;
      noHp?: string;
    };

    if (!username || !password || username.trim().length < 3 || password.length < 6) {
      res.status(400).json({ error: 'Username minimal 3 karakter dan password minimal 6 karakter.' });
      return;
    }

    const adminUser: SheetUser = {
      Username: username.trim(),
      Password_Hash: hashPassword(password),
      Role: 'Admin',
      NISN_NIP_Terkait: 'ADMIN-TU',
      No_HP: (noHp || '').trim(),
      Nama_Lengkap: (namaLengkap || 'Operator Sekolah (Admin)').trim(),
      Must_Change_Password: false,
    };

    db.Users.push(adminUser);
    saveDb(db);
    trackSheetsPush('upsert', 'Users', adminUser);
    recordActivity(
      db,
      { username: adminUser.Username, nama: adminUser.Nama_Lengkap, role: 'Admin' },
      'Auth',
      'Bootstrap Admin',
      `Klaim akun Admin pertama (${adminUser.Username}).`
    );

    const publicUser = toPublicUser(adminUser);
    const token = signJwt(publicUser);
    setSessionCookie(res, token, req);
    res.status(201).json({ token, user: publicUser });
  });

  app.post('/api/auth/login', async (req, res) => {
    const { username, password } = req.body as { username?: string; password?: string };
    if (!username || !password) {
      res.status(400).json({ error: 'Username dan password wajib diisi.' });
      return;
    }

    // Tarik data terbaru dari Google Spreadsheet setiap kali login (dengan batas tunggu 4.5 detik agar tetap cepat)
    const preDb = getDb();
    if (preDb.Setting_Sekolah.Apps_Script_URL) {
      await Promise.race([
        syncPullFromGoogleSheets({ timeoutMs: 8000, minIntervalMs: 3000 }),
        new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 4500)),
      ]);
    }

    const db = getDb();
    const cleanUsername = username.trim().toLowerCase();

    if (cleanUsername === 'admin' && verifyAdminPasscode(password)) {
      let adminUser = db.Users.find((u) => u.Role === 'Admin');
      let createdNow = false;
      if (!adminUser) {
        adminUser = {
          Username: 'admin',
          Password_Hash: hashPassword(password),
          Role: 'Admin',
          NISN_NIP_Terkait: 'ADMIN-TU',
          No_HP: '',
          Nama_Lengkap: 'Administrator Sekolah',
          Must_Change_Password: false,
        };
        db.Users.push(adminUser);
        saveDb(db);
        createdNow = true;
        if (db.Setting_Sekolah.Apps_Script_URL) {
          trackSheetsPush('upsert', 'Users', adminUser);
        }
      }
      recordActivity(
        db,
        { username: adminUser.Username, nama: adminUser.Nama_Lengkap, role: adminUser.Role },
        'Auth',
        createdNow ? 'Bootstrap & Login Admin Passcode' : 'Login Admin Passcode',
        `Login Admin (${adminUser.Username}) menggunakan Admin Passcode.`
      );
      const pub = toPublicUser(adminUser);
      const token = signJwt(pub);
      setSessionCookie(res, token, req);
      res.json({ token, user: pub });
      return;
    }

    const user = db.Users.find((u) => u.Username.toLowerCase() === cleanUsername);
    if (!user || !verifyPassword(password, user.Password_Hash)) {
      const hasAnyUsers = db.Users.length > 0;
      recordActivity(
        db,
        { username: username.trim().slice(0, 60), nama: username.trim().slice(0, 60), role: 'System' },
        'Auth',
        'Login Gagal',
        `Percobaan login gagal untuk username "${username.trim().slice(0, 60)}".`
      );
      res.status(401).json({
        error: hasAnyUsers
          ? 'Username atau password salah. Periksa kembali atau minta Admin mereset password Anda.'
          : 'Belum ada akun terdaftar. Muat ulang halaman untuk membuat akun Admin pertama.',
      });
      return;
    }

    recordActivity(
      db,
      { username: user.Username, nama: user.Nama_Lengkap, role: user.Role },
      'Auth',
      'Login Berhasil',
      `${user.Nama_Lengkap} (${user.Role}) masuk ke aplikasi.`
    );
    const pub = toPublicUser(user);
    const token = signJwt(pub);
    setSessionCookie(res, token, req);
    res.json({ token, user: pub });
  });

  app.get('/api/auth/restore', (req, res) => {
    const { token } = extractRequestToken(req);
    if (!token) {
      res.status(401).json({ error: 'Sesi tidak ditemukan.' });
      return;
    }
    try {
      const payload = verifyJwt(token);
      const db = getDb();
      const cleanPayloadUser = String(payload.username || '').trim().toLowerCase();
      const user = db.Users.find((u) => u.Username.toLowerCase() === cleanPayloadUser);
      if (!user) {
        clearSessionCookie(res, req);
        res.status(401).json({ error: 'Akun tidak ditemukan.' });
        return;
      }
      const pub = toPublicUser(user);
      const refreshedToken = signJwt(pub);
      setSessionCookie(res, refreshedToken, req);
      res.json({ token: refreshedToken, user: pub });
    } catch {
      clearSessionCookie(res, req);
      res.status(401).json({ error: 'Sesi kedaluwarsa.' });
    }
  });

  app.post('/api/auth/logout', (req, res) => {
    const { token } = extractRequestToken(req);
    if (token) {
      try {
        const payload = verifyJwt(token);
        const db = getDb();
        recordActivity(
          db,
          { username: payload.username, nama: payload.nama, role: payload.role },
          'Auth',
          'Logout',
          `${payload.nama} (${payload.role}) keluar dari sesi aplikasi.`
        );
      } catch {
        // ignore expired token during logout
      }
    }
    clearSessionCookie(res, req);
    res.json({ ok: true });
  });

  // Hidden Login-Screen Database Settings (protected by Admin Passcode / Admin credentials + scoped 15-min setup token)
  const dbUnlockAttempts = new Map<string, { count: number; resetAt: number }>();

  function buildLoginDbSummary(db: StarDatabase) {
    return {
      Nama_Sekolah: db.Setting_Sekolah.Nama_Sekolah,
      Tahun_Ajaran: db.Setting_Sekolah.Tahun_Ajaran || '2025/2026',
      Semester: db.Setting_Sekolah.Semester || 'Gasal',
      periodKey: getPeriodKey(db.Setting_Sekolah.Tahun_Ajaran, db.Setting_Sekolah.Semester),
      Apps_Script_URL: db.Setting_Sekolah.Apps_Script_URL || '',
      Spreadsheet_URL: db.Setting_Sekolah.Spreadsheet_URL || '',
      Auto_Sync_Interval_Min: db.Setting_Sekolah.Auto_Sync_Interval_Min ?? 5,
      Spreadsheet_Online: Boolean(db.Setting_Sekolah.Spreadsheet_Online),
      Last_Connectivity_Check_At: db.Setting_Sekolah.Last_Connectivity_Check_At || '',
      Last_Sync_At: db.Setting_Sekolah.Last_Sync_At || '',
      Last_Sync_Status: db.Setting_Sekolah.Last_Sync_Status || 'Belum',
      Last_Sync_Message: db.Setting_Sekolah.Last_Sync_Message || '',
      Pending_Sheets_Sync: db.Setting_Sekolah.Pending_Sheets_Sync ?? 0,
      Fonnte_Configured: Boolean(getFonnteToken()),
      Admin_Passcode_Mode: getAdminPasscodeMode(),
      counts: {
        Users: db.Users.length,
        Siswa: db.Siswa.length,
        Guru: db.Guru.length,
        Kelas: db.Kelas.length,
        Presensi: db.Presensi.length,
      },
    };
  }

  function authenticateDbSetupReq(req: express.Request, res: express.Response): DbSetupTokenPayload | null {
    const authHeader = req.headers.authorization;
    const token = authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      res.status(401).json({ error: 'Sesi pengaturan database belum dibuka.' });
      return null;
    }
    try {
      return verifyDbSetupToken(token);
    } catch {
      res.status(401).json({ error: 'Sesi pengaturan database kedaluwarsa. Silakan verifikasi ulang.' });
      return null;
    }
  }

  app.post('/api/auth/db-unlock', (_req, res) => {
    const db = getDb();
    const setupToken = signDbSetupToken('system-admin');
    recordActivity(
      db,
      { username: 'system-admin', nama: 'Database Setup', role: 'Admin' },
      'Database',
      'Buka Pengaturan Database (Login)',
      'Membuka panel pengaturan database di layar login.'
    );
    res.json({
      setupToken,
      database: buildLoginDbSummary(db),
    });
  });

  app.put('/api/auth/db-settings', async (req, res) => {
    const setupAuth = authenticateDbSetupReq(req, res);
    if (!setupAuth) return;

    const body = req.body as {
      Apps_Script_URL?: string;
      Spreadsheet_URL?: string;
      Auto_Sync_Interval_Min?: number;
      Fonnte_Token?: string;
      Clear_Fonnte_Token?: boolean;
      resetDefaultUrls?: boolean;
    };

    const db = getDb();
    let nextScriptUrl = db.Setting_Sekolah.Apps_Script_URL || '';
    let nextSheetUrl = db.Setting_Sekolah.Spreadsheet_URL || '';

    if (body.resetDefaultUrls) {
      nextScriptUrl = DEFAULT_APPS_SCRIPT_URL;
      nextSheetUrl = DEFAULT_SPREADSHEET_URL;
    } else {
      if (body.Apps_Script_URL !== undefined) {
        const rawScript = String(body.Apps_Script_URL || '').trim();
        if (!rawScript) {
          nextScriptUrl = '';
        } else {
          const checkScript = await resolveSafeRemoteUrl(rawScript, 'appsScript');
          if (!checkScript.ok || !checkScript.resolvedUrl) {
            res.status(400).json({ error: checkScript.error || 'URL Google Apps Script tidak valid.' });
            return;
          }
          nextScriptUrl = checkScript.resolvedUrl;
        }
      }

      if (body.Spreadsheet_URL !== undefined) {
        const rawSheet = String(body.Spreadsheet_URL || '').trim();
        if (!rawSheet) {
          nextSheetUrl = '';
        } else {
          const checkSheet = await resolveSafeRemoteUrl(rawSheet, 'spreadsheet');
          if (!checkSheet.ok || !checkSheet.resolvedUrl) {
            res.status(400).json({ error: checkSheet.error || 'Link Google Spreadsheet tidak valid.' });
            return;
          }
          nextSheetUrl = checkSheet.resolvedUrl;
        }
      }
    }

    if (body.Clear_Fonnte_Token) {
      setFonnteToken('');
    } else if (typeof body.Fonnte_Token === 'string' && body.Fonnte_Token.trim()) {
      setFonnteToken(body.Fonnte_Token.trim());
    }

    const latest = getDb();
    latest.Setting_Sekolah.Apps_Script_URL = nextScriptUrl;
    latest.Setting_Sekolah.Spreadsheet_URL = nextSheetUrl;
    if (typeof body.Auto_Sync_Interval_Min === 'number' && body.Auto_Sync_Interval_Min >= 0) {
      latest.Setting_Sekolah.Auto_Sync_Interval_Min = Math.min(120, Math.round(body.Auto_Sync_Interval_Min));
    }
    latest.Setting_Sekolah.Fonnte_Configured = Boolean(getFonnteToken());
    if (!nextScriptUrl) {
      latest.Setting_Sekolah.Spreadsheet_Online = false;
      latest.Setting_Sekolah.Last_Sync_Message = 'URL Apps Script dikosongkan.';
    }
    saveDb(latest);
    broadcastDbStatus();

    if (nextScriptUrl) {
      await performConnectivityCheck();
      if (getDb().Setting_Sekolah.Spreadsheet_Online) {
        trackSheetsPush('syncAll', 'ALL', {
          Setting_Sekolah: getSettingSekolahForSheetsSync(),
        });
      }
    }

    const after = getDb();
    recordActivity(
      after,
      { username: setupAuth.username, nama: 'Admin Database Setup', role: 'Admin' },
      'Database',
      body.resetDefaultUrls ? 'Reset URL Database Default' : 'Update Pengaturan Database (Login)',
      body.resetDefaultUrls
        ? 'Mengembalikan URL Google Apps Script & Spreadsheet ke bawaan sekolah dari layar login.'
        : `Memperbarui konfigurasi database dari layar login (Interval Auto-Sync ${after.Setting_Sekolah.Auto_Sync_Interval_Min} menit).`
    );

    res.json({
      message: body.resetDefaultUrls
        ? 'URL Google Apps Script & Spreadsheet dikembalikan ke bawaan sekolah dan tersimpan.'
        : 'Pengaturan database berhasil disimpan ke server.',
      database: buildLoginDbSummary(getDb()),
    });
  });

  app.post('/api/auth/db-test', async (req, res) => {
    const setupAuth = authenticateDbSetupReq(req, res);
    if (!setupAuth) return;

    const body = req.body as { Apps_Script_URL?: string; Spreadsheet_URL?: string };
    const db = getDb();
    const targetScript =
      body.Apps_Script_URL !== undefined ? String(body.Apps_Script_URL || '').trim() : db.Setting_Sekolah.Apps_Script_URL;
    const targetSheet =
      body.Spreadsheet_URL !== undefined ? String(body.Spreadsheet_URL || '').trim() : db.Setting_Sekolah.Spreadsheet_URL;

    if (!targetScript) {
      res.status(400).json({ error: 'URL Google Apps Script belum diisi.' });
      return;
    }

    const periodKey = getPeriodKey(db.Setting_Sekolah.Tahun_Ajaran, db.Setting_Sekolah.Semester);
    const ping = await pingAppsScript(targetScript, targetSheet || undefined, 15000, periodKey);
    const latest = getDb();
    const checkedAt = new Date().toISOString();
    if (targetScript === latest.Setting_Sekolah.Apps_Script_URL) {
      latest.Setting_Sekolah.Last_Connectivity_Check_At = checkedAt;
      latest.Setting_Sekolah.Spreadsheet_Online = ping.ok;
      if (ping.ok && ping.spreadsheetUrl && !latest.Setting_Sekolah.Spreadsheet_URL) {
        latest.Setting_Sekolah.Spreadsheet_URL = ping.spreadsheetUrl;
      }
      saveDb(latest);
      broadcastDbStatus();
    }

    if (!ping.ok) {
      res.status(502).json({
        ok: false,
        error: ping.error || 'Gagal terhubung ke Google Apps Script.',
        database: buildLoginDbSummary(getDb()),
      });
      return;
    }

    res.json({
      ok: true,
      message: ping.message || 'Koneksi ke Google Apps Script & Spreadsheet berhasil (Online).',
      spreadsheetUrl: ping.spreadsheetUrl || targetSheet || '',
      database: buildLoginDbSummary(getDb()),
    });
  });

  app.post('/api/auth/db-sync', async (req, res) => {
    const setupAuth = authenticateDbSetupReq(req, res);
    if (!setupAuth) return;

    const { direction } = req.body as { direction?: 'pull' | 'push' | 'ensureAndPush' };
    const db = getDb();
    if (!db.Setting_Sekolah.Apps_Script_URL) {
      res.status(400).json({ error: 'Simpan URL Google Apps Script terlebih dahulu sebelum sinkronisasi.' });
      return;
    }

    if (direction === 'pull') {
      const periodKey = getPeriodKey(db.Setting_Sekolah.Tahun_Ajaran, db.Setting_Sekolah.Semester);
      const pulled = await pullFromAppsScript(
        db.Setting_Sekolah.Apps_Script_URL,
        db.Setting_Sekolah.Spreadsheet_URL,
        45000,
        periodKey
      );
      const nowIso = new Date().toISOString();
      db.Setting_Sekolah.Last_Sync_At = nowIso;
      db.Setting_Sekolah.Last_Connectivity_Check_At = nowIso;
      if (!pulled.ok || !pulled.data) {
        db.Setting_Sekolah.Last_Sync_Status = 'Gagal';
        db.Setting_Sekolah.Spreadsheet_Online = false;
        db.Setting_Sekolah.Last_Sync_Message = pulled.error || 'Gagal menarik data.';
        saveDb(db);
        broadcastDbStatus();
        res.status(502).json({ error: pulled.error || 'Gagal menarik data dari Google Spreadsheet.' });
        return;
      }
      const { importedCounts } = hydrateDatabaseFromSheets(pulled.data);
      const updatedDb = getDb();
      if (!updatedDb.Setting_Sekolah.Spreadsheet_URL && pulled.spreadsheetUrl) {
        updatedDb.Setting_Sekolah.Spreadsheet_URL = pulled.spreadsheetUrl;
      }
      updatedDb.Setting_Sekolah.Last_Sync_At = nowIso;
      updatedDb.Setting_Sekolah.Last_Connectivity_Check_At = nowIso;
      updatedDb.Setting_Sekolah.Spreadsheet_Online = true;
      updatedDb.Setting_Sekolah.Last_Sync_Status = 'Sukses';
      updatedDb.Setting_Sekolah.Last_Sync_Message = 'Data berhasil ditarik dari Google Spreadsheet.';
      updatedDb.Setting_Sekolah.Pending_Sheets_Sync = 0;
      saveDb(updatedDb);
      broadcastDbStatus();
      recordActivity(
        updatedDb,
        { username: setupAuth.username, nama: 'Admin Database Setup', role: 'Admin' },
        'Database',
        'Tarik Data Spreadsheet (Login)',
        `Menarik data 13-Sheet dari layar login (${Object.entries(importedCounts)
          .map(([k, v]) => `${k}: ${v}`)
          .join(', ')}).`
      );
      res.json({
        message: 'Data 13-Sheet berhasil ditarik dari Google Spreadsheet.',
        importedCounts,
        database: buildLoginDbSummary(getDb()),
      });
      return;
    }

    const pushed = await performFullPush(direction === 'push' ? 'syncAll' : 'ensureAndSyncAll');
    if (!pushed.synced) {
      res.status(502).json({ error: pushed.message || 'Gagal mengirim data ke Google Spreadsheet.' });
      return;
    }
    const afterPush = getDb();
    recordActivity(
      afterPush,
      { username: setupAuth.username, nama: 'Admin Database Setup', role: 'Admin' },
      'Database',
      'Kirim Data Spreadsheet (Login)',
      'Mengirim data 13-Sheet dari server ke Google Spreadsheet via pengaturan login.'
    );
    res.json({
      message: 'Seluruh data berhasil dikirim ke Google Spreadsheet.',
      database: buildLoginDbSummary(getDb()),
    });
  });

  // All routes below require valid Bearer JWT
  app.use('/api', authenticateJWT);

  // Real-time SSE stream for Database sync & 1-minute Online/Offline Spreadsheet connectivity status
  app.get('/api/system/events', (req: AuthenticatedRequest, res) => {
    const role = req.authUser?.role || 'Siswa';
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const db = getDb();
    const initial = sanitizeSettingsForRole(db.Setting_Sekolah, role);
    res.write(`event: db-status\ndata: ${JSON.stringify(initial)}\n\n`);

    const client: SystemSseClient = { res, role };
    systemSseClients.add(client);
    const heartbeat = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        systemSseClients.delete(client);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(heartbeat);
      systemSseClients.delete(client);
    });
  });

  app.post('/api/system/connectivity-check', async (req: AuthenticatedRequest, res) => {
    const check = await performConnectivityCheck();
    const db = getDb();
    res.json({
      ...check,
      settings: sanitizeSettingsForRole(db.Setting_Sekolah, req.authUser?.role || 'Siswa'),
    });
  });

  app.get('/api/auth/me', (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const cleanReqUser = String(req.authUser?.username || '').trim().toLowerCase();
    const user = db.Users.find((u) => u.Username.toLowerCase() === cleanReqUser);
    if (!user) {
      res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
      return;
    }
    const siswa =
      user.Role === 'Siswa' || user.Role === 'Ortu'
        ? db.Siswa.find((s) => s.NISN === user.NISN_NIP_Terkait) || null
        : null;
    const guru =
      user.Role === 'Walas' || user.Role === 'WKS' || user.Role === 'Kepsek' || user.Role === 'Guru_Mapel'
        ? findGuruForAuthUser(db, user.Username, user.NISN_NIP_Terkait, user.Nama_Lengkap)
        : null;

    res.json({
      user: toPublicUser(user),
      siswa,
      guru,
      settings: sanitizeSettingsForRole(db.Setting_Sekolah, user.Role),
    });
  });

  // One-time cryptographic challenge for WebAuthn fingerprint enrollment & verification
  app.post('/api/biometric/challenge', (req: AuthenticatedRequest, res) => {
    const username = req.authUser?.username;
    if (!username) {
      res.status(401).json({ error: 'Sesi pengguna tidak valid.' });
      return;
    }
    res.json(issueBiometricChallenge(username));
  });

  // Self-service password reset for authenticated user (without requiring old password)
  app.post('/api/auth/change-password', (req: AuthenticatedRequest, res) => {
    const { newPassword } = req.body as {
      newPassword?: string;
    };
    if (!newPassword || newPassword.length < 6) {
      res.status(400).json({ error: 'Password baru wajib diisi minimal 6 karakter.' });
      return;
    }
    const db = getDb();
    const cleanReqUser = String(req.authUser?.username || '').trim().toLowerCase();
    const idx = db.Users.findIndex((u) => u.Username.toLowerCase() === cleanReqUser);
    if (idx === -1) {
      res.status(404).json({ error: 'Akun tidak ditemukan.' });
      return;
    }
    db.Users[idx].Password_Hash = hashPassword(newPassword);
    db.Users[idx].Must_Change_Password = newPassword === db.Users[idx].Username;
    saveDb(db);
    pushUsersToSheets(db);
    recordActivity(
      db,
      actorFromReq(req),
      'Auth',
      'Ganti Password Mandiri',
      `Pengguna ${db.Users[idx].Username} mengubah kata sandi akun.`
    );
    res.json({
      message: 'Password akun Anda berhasil direset.',
      user: toPublicUser(db.Users[idx]),
    });
  });

  // Admin: Seed sample school dataset across all pages without creating user accounts
  app.post('/api/admin/seed-sample', requireRoles('Admin'), (req: AuthenticatedRequest, res) => {
    const result = seedSampleSchoolDataset();
    const db = getDb();
    recordActivity(
      db,
      actorFromReq(req),
      'Database',
      'Muat Data Percobaan',
      `Memuat data percobaan: ${result.siswaAdded} siswa, ${result.guruAdded} guru, ${result.presensiAdded} presensi, ${result.izinAdded} izin, ${result.pelanggaranAdded} pelanggaran, ${result.waLogsAdded} log WA.`,
      false
    );
    if (db.Setting_Sekolah.Apps_Script_URL) {
      trackSheetsPush('ensureAndSyncAll', 'ALL', {
        Users: db.Users,
        Users_Siswa: db.Users.filter((u) => u.Role === 'Siswa'),
        Users_Ortu: db.Users.filter((u) => u.Role === 'Ortu'),
        Users_Guru: db.Users.filter(
          (u) => u.Role === 'Walas' || u.Role === 'Guru_Mapel' || u.Role === 'WKS' || u.Role === 'Kepsek'
        ),
        Siswa: db.Siswa,
        Guru: db.Guru,
        Kelas: db.Kelas,
        Presensi: db.Presensi,
        Izin: db.Izin,
        Setting_Sekolah: getSettingSekolahForSheetsSync(),
        Pelanggaran: db.Pelanggaran,
        Log_WA: db.WhatsAppLogs,
        Log_Aktivitas: db.ActivityLogs,
      });
    }
    res.json({
      message:
        'Data percobaan (Siswa, Guru, Kelas, Presensi, Izin, Pelanggaran, Log WA) berhasil dimuat tanpa membuat akun otomatis. Tekan tombol Generate Massal Akun untuk membuat akun login.',
      ...result,
    });
  });

  // Admin: Reset all data back to 0 / default and delete all non-Admin accounts
  app.post('/api/admin/reset-data', requireRoles('Admin'), (req: AuthenticatedRequest, res) => {
    const { confirmReset } = req.body as { confirmReset?: boolean };
    if (confirmReset !== true) {
      res.status(400).json({ error: 'Konfirmasi reset diperlukan.' });
      return;
    }
    const result = resetSchoolDataKeepUsers();
    const db = getDb();
    recordActivity(
      db,
      actorFromReq(req),
      'Database',
      'Reset Data Sekolah',
      `Reset seluruh data ke 0 / Default (${result.deletedUsers} akun non-Admin dihapus, ${result.preservedUsers} akun Admin dipertahankan).`,
      false
    );
    if (db.Setting_Sekolah.Apps_Script_URL) {
      trackSheetsPush('ensureAndSyncAll', 'ALL', {
        Users: db.Users,
        Users_Siswa: [],
        Users_Ortu: [],
        Users_Guru: [],
        Siswa: [],
        Guru: [],
        Kelas: db.Kelas,
        Presensi: [],
        Izin: [],
        Setting_Sekolah: getSettingSekolahForSheetsSync(),
        Pelanggaran: [],
        Log_WA: [],
        Log_Aktivitas: db.ActivityLogs,
      });
    }
    res.json({
      message: `Seluruh data berhasil direset ke 0 / Default dan ${result.deletedUsers} akun non-Admin dihapus. ${result.preservedUsers} akun Admin tetap dipertahankan.`,
      preservedUsers: result.preservedUsers,
      deletedUsers: result.deletedUsers,
      settings: result.settings,
    });
  });

  // Dashboard Summary (Scoped by RBAC)
  app.get('/api/dashboard/summary', (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const role = req.authUser!.role;
    const nisnNip = req.authUser!.nisnNip;
    const today = todayISO();

    let scopedSiswa = db.Siswa;
    let scopedPresensi = db.Presensi;
    let scopedIzin = db.Izin;
    let scopedPelanggaran = db.Pelanggaran;

    if (role === 'Siswa' || role === 'Ortu') {
      scopedSiswa = db.Siswa.filter((s) => s.NISN === nisnNip);
      scopedPresensi = db.Presensi.filter((p) => p.NISN === nisnNip);
      scopedIzin = db.Izin.filter((i) => i.NISN === nisnNip);
      scopedPelanggaran = db.Pelanggaran.filter((p) => p.NISN === nisnNip);
    } else if (role === 'Walas') {
      const kelasWali = getWalasClassForUser(req.authUser!.username, nisnNip);
      scopedSiswa = kelasWali ? db.Siswa.filter((s) => s.Kelas === kelasWali) : [];
      scopedPresensi = kelasWali ? db.Presensi.filter((p) => p.Kelas === kelasWali) : [];
      scopedIzin = kelasWali ? db.Izin.filter((i) => i.Kelas === kelasWali) : [];
      scopedPelanggaran = kelasWali ? db.Pelanggaran.filter((p) => p.Kelas === kelasWali) : [];
    }

    const dailyPresensi = scopedPresensi.filter((p) => !p.Mata_Pelajaran);
    const todayLogs = dailyPresensi.filter((p) => p.Tanggal === today);
    const hadirCount = todayLogs.filter((p) => p.Status === 'Hadir').length;
    const terlambatCount = todayLogs.filter((p) => p.Status === 'Terlambat').length;
    const izinSakitCount = todayLogs.filter((p) => p.Status === 'Izin' || p.Status === 'Sakit').length;
    const alpaCount = todayLogs.filter((p) => p.Status === 'Alpa').length;

    // Weekly chart (last 7 days in WIB)
    const weeklyChart: WeeklyChartDay[] = [];
    const dayNames = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
    for (let i = 6; i >= 0; i--) {
      const iso = wibTodayISO(i);
      const dayIdx = wibWeekdayIndex(iso);
      const dayRecords = dailyPresensi.filter((p) => p.Tanggal === iso);
      weeklyChart.push({
        tanggal: iso,
        label: `${dayNames[dayIdx]} ${iso.slice(8, 10)}`,
        hadir: dayRecords.filter((p) => p.Status === 'Hadir').length,
        terlambat: dayRecords.filter((p) => p.Status === 'Terlambat').length,
        izinSakit: dayRecords.filter((p) => p.Status === 'Izin' || p.Status === 'Sakit').length,
        alpa: dayRecords.filter((p) => p.Status === 'Alpa').length,
      });
    }

    // Problem students (Alpa >= 3x or Terlambat >= 3x)
    const alpaByStudent: Record<string, { nisn: string; nama: string; kelas: string; alpa: number; terlambat: number }> = {};
    for (const s of scopedSiswa) {
      alpaByStudent[s.NISN] = { nisn: s.NISN, nama: s.Nama, kelas: s.Kelas, alpa: 0, terlambat: 0 };
    }
    for (const p of dailyPresensi) {
      if (!alpaByStudent[p.NISN]) continue;
      if (p.Status === 'Alpa') alpaByStudent[p.NISN].alpa += 1;
      if (p.Status === 'Terlambat') alpaByStudent[p.NISN].terlambat += 1;
    }

    const siswaBermasalah = Object.values(alpaByStudent).filter((x) => x.alpa >= 3 || x.terlambat >= 3);

    res.json({
      today,
      totalSiswa: scopedSiswa.length,
      totalGuru: db.Guru.length,
      hadirHariIni: hadirCount,
      terlambatHariIni: terlambatCount,
      izinSakitHariIni: izinSakitCount,
      alpaHariIni: alpaCount,
      pendingIzin: scopedIzin.filter((i) => i.Status_Approve === 'Pending').length,
      totalPelanggaran: scopedPelanggaran.length,
      weeklyChart,
      terlambatLive: todayLogs.filter((p) => p.Status === 'Terlambat'),
      siswaBermasalah,
    });
  });

  // USERS (Admin only)
  app.get('/api/users', requireRoles('Admin'), (_req, res) => {
    const db = getDb();
    res.json(db.Users.map(toPublicUser));
  });

  function pushUsersToSheets(db: ReturnType<typeof getDb>) {
    if (db.Setting_Sekolah.Apps_Script_URL) {
      trackSheetsPush('syncAll', 'ALL', {
        Users: db.Users,
        Users_Siswa: db.Users.filter((u) => u.Role === 'Siswa'),
        Users_Ortu: db.Users.filter((u) => u.Role === 'Ortu'),
        Users_Guru: db.Users.filter(
          (u) => u.Role === 'Walas' || u.Role === 'Guru_Mapel' || u.Role === 'WKS' || u.Role === 'Kepsek'
        ),
      });
    }
  }

  app.post('/api/users', requireRoles('Admin'), (req: AuthenticatedRequest, res) => {
    const { Username, Password, Role, NISN_NIP_Terkait, No_HP, Nama_Lengkap } = req.body as {
      Username?: string;
      Password?: string;
      Role?: UserRole;
      NISN_NIP_Terkait?: string;
      No_HP?: string;
      Nama_Lengkap?: string;
    };
    if (!Username || !Password || !Role || !VALID_ROLES.includes(Role)) {
      res.status(400).json({ error: 'Username, Password, dan Role valid wajib diisi.' });
      return;
    }
    let cleanUsername = Username.trim();
    let cleanRef = (NISN_NIP_Terkait || '').trim();
    if (Role === 'Siswa') {
      if (/^\d+$/.test(cleanUsername)) cleanUsername = formatNisn(cleanUsername) || cleanUsername;
      if (cleanRef && /^\d+$/.test(cleanRef)) cleanRef = formatNisn(cleanRef) || cleanRef;
    } else if (Role === 'Ortu') {
      if (/^ortu_\d+$/i.test(cleanUsername)) {
        cleanUsername = `ortu_${formatNisn(cleanUsername.slice(5)) || cleanUsername.slice(5)}`;
      } else if (/^\d+$/.test(cleanUsername)) {
        cleanUsername = formatNisn(cleanUsername) || cleanUsername;
      }
      if (cleanRef && /^\d+$/.test(cleanRef)) cleanRef = formatNisn(cleanRef) || cleanRef;
    }
    const db = getDb();
    if (db.Users.some((u) => u.Username.toLowerCase() === cleanUsername.toLowerCase())) {
      res.status(409).json({ error: 'Username sudah terdaftar.' });
      return;
    }
    const newUser: SheetUser = {
      Username: cleanUsername,
      Password_Hash: hashPassword(Password),
      Role,
      NISN_NIP_Terkait: cleanRef,
      No_HP: (No_HP || '').trim(),
      Nama_Lengkap: (Nama_Lengkap || cleanUsername).trim(),
      Must_Change_Password: Password === cleanUsername,
    };
    db.Users.push(newUser);
    saveDb(db);
    pushUsersToSheets(db);
    recordActivity(db, actorFromReq(req), 'Master', 'Tambah Akun User', `Membuat akun ${newUser.Username} (${newUser.Role}).`);
    res.status(201).json(toPublicUser(newUser));
  });

  function findExistingSiswaOrOrtuUser(db: ReturnType<typeof getDb>, role: 'Siswa' | 'Ortu', nisn: string, targetUsername: string) {
    const targetUserLower = targetUsername.toLowerCase();
    return db.Users.find((u) => {
      if (u.Username.toLowerCase() === targetUserLower) return true;
      if (u.Role !== role) return false;
      const refRaw = String(u.NISN_NIP_Terkait || '').trim().replace(/^'/, '');
      const refNorm = /^\d+$/.test(refRaw) ? formatNisn(refRaw) || refRaw : refRaw;
      return refNorm === nisn;
    });
  }

  function findExistingGuruUser(db: ReturnType<typeof getDb>, g: SheetGuru, fallbackUsername: string) {
    const cleanNip = String(g.NIP || '').trim();
    const cleanNama = String(g.Nama_Guru || '').trim().toLowerCase();
    const targetUserLower = fallbackUsername.toLowerCase();
    return db.Users.find((u) => {
      if (u.Username.toLowerCase() === targetUserLower) return true;
      if (cleanNip && String(u.NISN_NIP_Terkait || '').trim() === cleanNip) return true;
      if (String(u.NISN_NIP_Terkait || '').trim().toLowerCase() === targetUserLower) return true;
      if (
        cleanNama &&
        ['Kepsek', 'WKS', 'Walas', 'Guru_Mapel'].includes(u.Role) &&
        u.Nama_Lengkap.trim().toLowerCase() === cleanNama
      ) {
        return true;
      }
      return false;
    });
  }

  app.post('/api/users/bulk-generate-all', requireRoles('Admin'), (req: AuthenticatedRequest, res) => {
    const db = getDb();
    let createdCount = 0;
    let skippedCount = 0;
    let siswaMutated = false;

    // 1. Siswa & Ortu (idempoten & menjaga angka 0 di depan NISN 10 digit, misal 0012345678 & ortu_0012345678)
    for (const s of db.Siswa) {
      const nisn = formatNisn(s.NISN) || s.NISN.trim();
      if (!nisn) continue;
      if (s.NISN !== nisn) {
        s.NISN = nisn;
        s.NISN_Ortu_Login = nisn;
        s.QR_Code_Data = `STAR:${nisn}`;
        siswaMutated = true;
      }

      const siswaUsername = nisn;
      if (!findExistingSiswaOrOrtuUser(db, 'Siswa', nisn, siswaUsername)) {
        const uSiswa: SheetUser = {
          Username: siswaUsername,
          Password_Hash: hashPassword(siswaUsername),
          Role: 'Siswa',
          NISN_NIP_Terkait: nisn,
          No_HP: s.No_HP_Ortu || '',
          Nama_Lengkap: s.Nama,
          Must_Change_Password: true,
        };
        db.Users.push(uSiswa);
        createdCount++;
      } else {
        skippedCount++;
      }

      const ortuUsername = `ortu_${nisn}`;
      if (!findExistingSiswaOrOrtuUser(db, 'Ortu', nisn, ortuUsername)) {
        const uOrtu: SheetUser = {
          Username: ortuUsername,
          Password_Hash: hashPassword(ortuUsername),
          Role: 'Ortu',
          NISN_NIP_Terkait: nisn,
          No_HP: s.No_HP_Ortu || '',
          Nama_Lengkap: `Orang Tua / Wali ${s.Nama}`,
          Must_Change_Password: true,
        };
        db.Users.push(uOrtu);
        createdCount++;
      } else {
        skippedCount++;
      }
    }

    // 2. Guru (Walas, Mapel, WKS, Kepsek) — idempoten
    for (const g of db.Guru) {
      const cleanNip = normalizeGuruNip(g.NIP);
      const nip = cleanNip || `guru_${g.Nama_Guru.trim().replace(/\s+/g, '_').toLowerCase()}`;
      if (!findExistingGuruUser(db, g, nip)) {
        const role: UserRole =
          g.Role_Guru === 'Kepsek'
            ? 'Kepsek'
            : g.Role_Guru === 'WKS'
            ? 'WKS'
            : g.Role_Guru === 'Walas'
            ? 'Walas'
            : 'Guru_Mapel';
        const uGuru: SheetUser = {
          Username: nip,
          Password_Hash: hashPassword(nip),
          Role: role,
          NISN_NIP_Terkait: cleanNip || nip,
          No_HP: g.No_HP_Guru || '',
          Nama_Lengkap: g.Nama_Guru,
          Must_Change_Password: true,
        };
        db.Users.push(uGuru);
        createdCount++;
      } else {
        skippedCount++;
      }
    }

    if (createdCount > 0 || siswaMutated) {
      saveDb(db);
      pushUsersToSheets(db);
      if (siswaMutated && db.Setting_Sekolah.Apps_Script_URL) {
        trackSheetsPush('syncAll', 'ALL', { Siswa: db.Siswa });
      }
      recordActivity(db, actorFromReq(req), 'Master', 'Generate Massal Semua Akun', `Berhasil membuat ${createdCount} akun baru (${skippedCount} dilewati).`);
    }

    const message =
      createdCount === 0
        ? `Semua akun sudah terbuat (${skippedCount} akun dilewati, tidak dibuat ulang).`
        : `Berhasil generate ${createdCount} akun baru (password awal = username)${skippedCount > 0 ? `, ${skippedCount} akun yang sudah ada dilewati` : ''} dan disimpan ke Google Spreadsheet.`;

    res.json({
      message,
      createdCount,
      skippedCount,
      totalUsers: db.Users.length,
    });
  });

  app.post('/api/users/bulk-generate-siswa', requireRoles('Admin'), (req: AuthenticatedRequest, res) => {
    const db = getDb();
    let createdCount = 0;
    let skippedCount = 0;
    let siswaMutated = false;

    for (const s of db.Siswa) {
      const nisn = formatNisn(s.NISN) || s.NISN.trim();
      if (!nisn) continue;
      if (s.NISN !== nisn) {
        s.NISN = nisn;
        s.NISN_Ortu_Login = nisn;
        s.QR_Code_Data = `STAR:${nisn}`;
        siswaMutated = true;
      }

      const siswaUsername = nisn;
      if (!findExistingSiswaOrOrtuUser(db, 'Siswa', nisn, siswaUsername)) {
        const uSiswa: SheetUser = {
          Username: siswaUsername,
          Password_Hash: hashPassword(siswaUsername),
          Role: 'Siswa',
          NISN_NIP_Terkait: nisn,
          No_HP: s.No_HP_Ortu || '',
          Nama_Lengkap: s.Nama,
          Must_Change_Password: true,
        };
        db.Users.push(uSiswa);
        createdCount++;
      } else {
        skippedCount++;
      }

      const ortuUsername = `ortu_${nisn}`;
      if (!findExistingSiswaOrOrtuUser(db, 'Ortu', nisn, ortuUsername)) {
        const uOrtu: SheetUser = {
          Username: ortuUsername,
          Password_Hash: hashPassword(ortuUsername),
          Role: 'Ortu',
          NISN_NIP_Terkait: nisn,
          No_HP: s.No_HP_Ortu || '',
          Nama_Lengkap: `Orang Tua / Wali ${s.Nama}`,
          Must_Change_Password: true,
        };
        db.Users.push(uOrtu);
        createdCount++;
      } else {
        skippedCount++;
      }
    }

    if (createdCount > 0 || siswaMutated) {
      saveDb(db);
      pushUsersToSheets(db);
      if (siswaMutated && db.Setting_Sekolah.Apps_Script_URL) {
        trackSheetsPush('syncAll', 'ALL', { Siswa: db.Siswa });
      }
      recordActivity(db, actorFromReq(req), 'Master', 'Generate Akun Siswa & Ortu', `Membuat ${createdCount} akun baru (${skippedCount} dilewati).`);
    }

    const message =
      createdCount === 0
        ? `Semua akun Siswa & Orang Tua sudah terbuat (${skippedCount} akun dilewati, tidak dibuat ulang).`
        : `Berhasil generate ${createdCount} akun baru Siswa & Orang Tua (password awal = username)${skippedCount > 0 ? `, ${skippedCount} akun yang sudah ada dilewati` : ''} dan disimpan ke Google Spreadsheet (Sheet Users_Siswa & Users_Ortu).`;

    res.json({
      message,
      createdCount,
      skippedCount,
      totalUsers: db.Users.length,
    });
  });

  app.post('/api/users/bulk-generate-guru', requireRoles('Admin'), (req: AuthenticatedRequest, res) => {
    const db = getDb();
    let createdCount = 0;
    let skippedCount = 0;

    for (const g of db.Guru) {
      const cleanNip = normalizeGuruNip(g.NIP);
      const nip = cleanNip || `guru_${g.Nama_Guru.trim().replace(/\s+/g, '_').toLowerCase()}`;
      if (!findExistingGuruUser(db, g, nip)) {
        const role: UserRole =
          g.Role_Guru === 'Kepsek'
            ? 'Kepsek'
            : g.Role_Guru === 'WKS'
            ? 'WKS'
            : g.Role_Guru === 'Walas'
            ? 'Walas'
            : 'Guru_Mapel';
        const uGuru: SheetUser = {
          Username: nip,
          Password_Hash: hashPassword(nip),
          Role: role,
          NISN_NIP_Terkait: cleanNip || nip,
          No_HP: g.No_HP_Guru || '',
          Nama_Lengkap: g.Nama_Guru,
          Must_Change_Password: true,
        };
        db.Users.push(uGuru);
        createdCount++;
      } else {
        skippedCount++;
      }
    }

    if (createdCount > 0) {
      saveDb(db);
      pushUsersToSheets(db);
      recordActivity(db, actorFromReq(req), 'Master', 'Generate Akun Guru & Walas', `Membuat ${createdCount} akun baru (${skippedCount} dilewati).`);
    }

    const message =
      createdCount === 0
        ? `Semua akun Guru & Walas sudah terbuat (${skippedCount} akun dilewati, tidak dibuat ulang).`
        : `Berhasil generate ${createdCount} akun baru Guru & Walas (password awal = username)${skippedCount > 0 ? `, ${skippedCount} akun yang sudah ada dilewati` : ''} dan disimpan ke Google Spreadsheet (Sheet Users_Guru).`;

    res.json({
      message,
      createdCount,
      skippedCount,
      totalUsers: db.Users.length,
    });
  });

  app.put('/api/users/:username', requireRoles('Admin'), (req: AuthenticatedRequest, res) => {
    const targetUsername = req.params.username;
    const { Role, NISN_NIP_Terkait, No_HP, Nama_Lengkap, NewPassword } = req.body as {
      Role?: UserRole;
      NISN_NIP_Terkait?: string;
      No_HP?: string;
      Nama_Lengkap?: string;
      NewPassword?: string;
    };
    const db = getDb();
    const idx = db.Users.findIndex((u) => u.Username.toLowerCase() === targetUsername.toLowerCase());
    if (idx === -1) {
      res.status(404).json({ error: 'User tidak ditemukan.' });
      return;
    }
    if (Role && !VALID_ROLES.includes(Role)) {
      res.status(400).json({ error: 'Role tidak valid.' });
      return;
    }
    if (NewPassword && NewPassword.length > 0) {
      if (NewPassword.length < 6) {
        res.status(400).json({ error: 'Password baru minimal 6 karakter.' });
        return;
      }
      db.Users[idx].Password_Hash = hashPassword(NewPassword);
      db.Users[idx].Must_Change_Password = NewPassword === db.Users[idx].Username;
    }
    if (Role) db.Users[idx].Role = Role;
    if (NISN_NIP_Terkait !== undefined) db.Users[idx].NISN_NIP_Terkait = NISN_NIP_Terkait.trim();
    if (No_HP !== undefined) db.Users[idx].No_HP = No_HP.trim();
    if (Nama_Lengkap !== undefined && Nama_Lengkap.trim()) {
      db.Users[idx].Nama_Lengkap = Nama_Lengkap.trim();
    }
    saveDb(db);
    pushUsersToSheets(db);
    recordActivity(db, actorFromReq(req), 'Master', 'Edit Akun User', `Memperbarui akun ${db.Users[idx].Username} (${db.Users[idx].Role}).`);
    res.json(toPublicUser(db.Users[idx]));
  });

  app.put('/api/users/:username/reset-password', requireRoles('Admin'), (req: AuthenticatedRequest, res) => {
    const targetUsername = req.params.username;
    const { newPassword } = req.body as { newPassword?: string };
    if (!newPassword || newPassword.length < 6) {
      res.status(400).json({ error: 'Password baru minimal 6 karakter.' });
      return;
    }
    const db = getDb();
    const idx = db.Users.findIndex((u) => u.Username.toLowerCase() === targetUsername.toLowerCase());
    if (idx === -1) {
      res.status(404).json({ error: 'User tidak ditemukan.' });
      return;
    }
    db.Users[idx].Password_Hash = hashPassword(newPassword);
    db.Users[idx].Must_Change_Password = newPassword === db.Users[idx].Username;
    saveDb(db);
    pushUsersToSheets(db);
    recordActivity(db, actorFromReq(req), 'Auth', 'Reset Password User', `Admin mereset kata sandi akun ${db.Users[idx].Username}.`);
    res.json({ message: `Password untuk ${db.Users[idx].Username} berhasil direset.` });
  });

  app.post('/api/users/:username/impersonate', requireRoles('Admin'), (req: AuthenticatedRequest, res) => {
    const targetUsername = decodeURIComponent(req.params.username || '').trim();
    if (!targetUsername) {
      res.status(400).json({ error: 'Username target wajib diisi.' });
      return;
    }
    const db = getDb();
    const targetUser = db.Users.find((u) => u.Username.toLowerCase() === targetUsername.toLowerCase());
    if (!targetUser) {
      res.status(404).json({ error: 'Akun target tidak ditemukan.' });
      return;
    }
    const pub = toPublicUser(targetUser);
    const token = signJwt(pub);
    setSessionCookie(res, token, req);
    recordActivity(
      db,
      actorFromReq(req),
      'Auth',
      'Login sebagai Akun (Admin)',
      `Admin (${req.authUser?.username}) masuk ke akun ${pub.Username} (${pub.Role}).`
    );
    res.json({ token, user: pub });
  });

  app.delete('/api/users/:username', requireRoles('Admin'), (req: AuthenticatedRequest, res) => {
    const target = req.params.username;
    if (target.toLowerCase() === req.authUser?.username.toLowerCase()) {
      res.status(400).json({ error: 'Tidak dapat menghapus akun Anda sendiri yang sedang aktif.' });
      return;
    }
    const db = getDb();
    const targetUser = db.Users.find((u) => u.Username.toLowerCase() === target.toLowerCase());
    if (!targetUser) {
      res.status(404).json({ error: 'User tidak ditemukan.' });
      return;
    }
    if (targetUser.Role === 'Admin') {
      removeSharedAdminByUsername(targetUser.Username);
    }
    db.Users = db.Users.filter((u) => u.Username.toLowerCase() !== target.toLowerCase());
    saveDb(db);
    pushUsersToSheets(db);
    recordActivity(db, actorFromReq(req), 'Master', 'Hapus Akun User', `Menghapus akun ${target}.`);
    res.json({ message: 'User berhasil dihapus.' });
  });

  app.put('/api/users/bulk-update', requireRoles('Admin'), (req: AuthenticatedRequest, res) => {
    const { usernames, updates } = req.body as {
      usernames?: string[];
      updates?: { Role?: UserRole; newPassword?: string };
    };
    if (!Array.isArray(usernames) || usernames.length === 0 || !updates) {
      res.status(400).json({ error: 'Pilih minimal satu akun pengguna dan tentukan perubahannya.' });
      return;
    }
    const db = getDb();
    const targetSet = new Set(usernames.map((u) => String(u).trim().toLowerCase()));
    let updatedCount = 0;
    for (let i = 0; i < db.Users.length; i++) {
      if (!targetSet.has(db.Users[i].Username.toLowerCase())) continue;
      if (updates.Role && VALID_ROLES.includes(updates.Role)) {
        db.Users[i].Role = updates.Role;
      }
      if (updates.newPassword && updates.newPassword.length >= 6) {
        db.Users[i].Password_Hash = hashPassword(updates.newPassword);
      }
      updatedCount++;
    }
    saveDb(db);
    pushUsersToSheets(db);
    recordActivity(db, actorFromReq(req), 'Master', 'Bulk Update User', `Memperbarui ${updatedCount} akun secara massal.`);
    res.json({ updated: updatedCount, message: `${updatedCount} akun berhasil diperbarui secara massal.` });
  });

  app.post('/api/users/bulk-delete', requireRoles('Admin'), (req: AuthenticatedRequest, res) => {
    const { usernames } = req.body as { usernames?: string[] };
    if (!Array.isArray(usernames) || usernames.length === 0) {
      res.status(400).json({ error: 'Pilih minimal satu akun pengguna untuk dihapus.' });
      return;
    }
    const currentAdmin = (req.authUser?.username || '').toLowerCase();
    const targetSet = new Set(usernames.map((u) => String(u).trim().toLowerCase()).filter((u) => u !== currentAdmin));
    const db = getDb();
    const removedAdmins = db.Users.filter((u) => targetSet.has(u.Username.toLowerCase()) && u.Role === 'Admin');
    for (const adm of removedAdmins) {
      removeSharedAdminByUsername(adm.Username);
    }
    const before = db.Users.length;
    db.Users = db.Users.filter((u) => !targetSet.has(u.Username.toLowerCase()));
    const deleted = before - db.Users.length;
    saveDb(db);
    pushUsersToSheets(db);
    recordActivity(db, actorFromReq(req), 'Master', 'Bulk Delete User', `Menghapus ${deleted} akun pengguna secara massal.`);
    res.json({ deleted, message: `${deleted} akun pengguna berhasil dihapus.` });
  });

  // SISWA
  app.get('/api/siswa', (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const role = req.authUser!.role;
    const nisnNip = req.authUser!.nisnNip;

    if (role === 'Siswa' || role === 'Ortu') {
      res.json(db.Siswa.filter((s) => s.NISN === nisnNip));
      return;
    }
    if (role === 'Walas') {
      const kelasWali = getWalasClassForUser(req.authUser!.username, nisnNip);
      res.json(kelasWali ? db.Siswa.filter((s) => s.Kelas === kelasWali) : []);
      return;
    }
    res.json(db.Siswa);
  });

  app.get(
    '/api/siswa/fingerprint-directory',
    requireRoles('WKS', 'Walas', 'Guru_Mapel', 'Admin'),
    (_req: AuthenticatedRequest, res) => {
      const db = getDb();
      const enrolled = db.Siswa.filter((s) => Boolean(s.Fingerprint_ID || s.Fingerprint_Template_JSON)).map((s) => ({
        NISN: s.NISN,
        Nama: s.Nama,
        Kelas: s.Kelas,
        Fingerprint_ID: s.Fingerprint_ID,
        Fingerprint_Template_JSON: s.Fingerprint_Template_JSON,
      }));
      res.json(enrolled);
    }
  );

  app.post('/api/siswa', requireRoles('Admin'), (req: AuthenticatedRequest, res) => {
    const payload = req.body as Partial<SheetSiswa>;
    const nisn = formatNisn(payload.NISN);
    if (!nisn || nisn.length !== 10 || !payload.Nama || !payload.Kelas) {
      res.status(400).json({ error: 'NISN wajib 10 digit, serta Nama dan Kelas wajib diisi.' });
      return;
    }
    const db = getDb();
    const idx = db.Siswa.findIndex((s) => s.NISN === nisn);
    const record: SheetSiswa = {
      NISN: nisn,
      Nama: String(payload.Nama).trim(),
      Kelas: String(payload.Kelas).trim(),
      No_HP_Ortu: String(payload.No_HP_Ortu || '').trim(),
      NISN_Ortu_Login: String(payload.NISN_Ortu_Login || nisn).trim(),
      Fingerprint_ID: String(payload.Fingerprint_ID || '').trim(),
      Fingerprint_Template_JSON: String(payload.Fingerprint_Template_JSON || ''),
      QR_Code_Data: String(payload.QR_Code_Data || `STAR:${nisn}`),
    };
    const prevKelasSnap = JSON.stringify(db.Kelas);
    if (idx >= 0) {
      db.Siswa[idx] = { ...db.Siswa[idx], ...record };
    } else {
      db.Siswa.push(record);
    }
    syncDerivedKelas(db);
    const kelasChanged = JSON.stringify(db.Kelas) !== prevKelasSnap;
    saveDb(db);
    trackSheetsPush('upsert', 'Siswa', record);
    if (kelasChanged) {
      trackSheetsPush('bulkUpsert', 'Kelas', db.Kelas);
    }
    recordActivity(db, actorFromReq(req), 'Master', idx >= 0 ? 'Update Siswa' : 'Tambah Siswa', `${record.Nama} (${record.NISN}, ${record.Kelas}).`);
    res.status(idx >= 0 ? 200 : 201).json(record);
  });

  app.post('/api/siswa/bulk', requireRoles('Admin'), (req: AuthenticatedRequest, res) => {
    const { rows } = req.body as { rows?: Array<Partial<SheetSiswa>> };
    if (!Array.isArray(rows) || rows.length === 0) {
      res.status(400).json({ error: 'Data siswa Excel kosong.' });
      return;
    }
    const db = getDb();
    const prevKelasSnap = JSON.stringify(db.Kelas);
    let added = 0;
    let updated = 0;
    for (const row of rows) {
      if (!row.NISN || !row.Nama || !row.Kelas) continue;
      const nisn = formatNisn(row.NISN);
      if (!nisn || nisn.length !== 10) continue;
      const existingIdx = db.Siswa.findIndex((s) => s.NISN === nisn);
      const item: SheetSiswa = {
        NISN: nisn,
        Nama: String(row.Nama).trim(),
        Kelas: String(row.Kelas).trim(),
        No_HP_Ortu: String(row.No_HP_Ortu || '').trim(),
        NISN_Ortu_Login: String(row.NISN_Ortu_Login || nisn).trim(),
        Fingerprint_ID: existingIdx >= 0 ? db.Siswa[existingIdx].Fingerprint_ID : '',
        Fingerprint_Template_JSON: existingIdx >= 0 ? db.Siswa[existingIdx].Fingerprint_Template_JSON : '',
        QR_Code_Data: `STAR:${nisn}`,
      };
      if (existingIdx >= 0) {
        db.Siswa[existingIdx] = item;
        updated += 1;
      } else {
        db.Siswa.push(item);
        added += 1;
      }
    }
    syncDerivedKelas(db);
    const kelasChanged = JSON.stringify(db.Kelas) !== prevKelasSnap;
    saveDb(db);
    trackSheetsPush('syncAll', 'ALL', kelasChanged ? { Siswa: db.Siswa, Kelas: db.Kelas } : { Siswa: db.Siswa });
    recordActivity(db, actorFromReq(req), 'Master', 'Import Excel Siswa', `${added} siswa baru, ${updated} diperbarui.`);
    res.json({ added, updated, total: db.Siswa.length });
  });

  app.put('/api/siswa/bulk-update', requireRoles('Admin'), (req: AuthenticatedRequest, res) => {
    const { nisnList, updates } = req.body as {
      nisnList?: string[];
      updates?: { Kelas?: string; No_HP_Ortu?: string };
    };
    if (!Array.isArray(nisnList) || nisnList.length === 0 || !updates) {
      res.status(400).json({ error: 'Pilih minimal satu siswa dan tentukan data yang diubah.' });
      return;
    }
    const targetSet = new Set(nisnList.map((n) => String(n).trim()));
    const db = getDb();
    const prevKelasSnap = JSON.stringify(db.Kelas);
    let updatedCount = 0;
    const touched: SheetSiswa[] = [];
    for (let i = 0; i < db.Siswa.length; i++) {
      if (!targetSet.has(db.Siswa[i].NISN)) continue;
      if (updates.Kelas && updates.Kelas.trim()) db.Siswa[i].Kelas = updates.Kelas.trim();
      if (updates.No_HP_Ortu !== undefined && updates.No_HP_Ortu.trim()) {
        db.Siswa[i].No_HP_Ortu = updates.No_HP_Ortu.trim();
      }
      updatedCount += 1;
      touched.push(db.Siswa[i]);
    }
    syncDerivedKelas(db);
    const kelasChanged = JSON.stringify(db.Kelas) !== prevKelasSnap;
    saveDb(db);
    if (touched.length > 0) {
      trackSheetsPush('bulkUpsert', 'Siswa', touched);
      if (kelasChanged) {
        trackSheetsPush('bulkUpsert', 'Kelas', db.Kelas);
      }
      recordActivity(db, actorFromReq(req), 'Master', 'Bulk Update Siswa', `Memperbarui ${updatedCount} siswa secara massal.`);
    }
    res.json({ updated: updatedCount });
  });

  app.post('/api/siswa/bulk-delete', requireRoles('Admin'), (req: AuthenticatedRequest, res) => {
    const { nisnList } = req.body as { nisnList?: string[] };
    if (!Array.isArray(nisnList) || nisnList.length === 0) {
      res.status(400).json({ error: 'Pilih siswa yang akan dihapus.' });
      return;
    }
    const targetSet = new Set(nisnList.map((n) => String(n).trim()));
    const db = getDb();
    const before = db.Siswa.length;
    db.Siswa = db.Siswa.filter((s) => !targetSet.has(s.NISN.trim()));
    const deleted = before - db.Siswa.length;
    syncDerivedKelas(db);
    saveDb(db);
    trackSheetsPush('syncAll', 'ALL', { Siswa: db.Siswa, Kelas: db.Kelas });
    recordActivity(db, actorFromReq(req), 'Master', 'Bulk Delete Siswa', `Menghapus ${deleted} data siswa secara massal.`);
    res.json({ deleted });
  });

  app.put('/api/siswa/:nisn/fingerprint', requireRoles('Admin', 'Siswa'), (req: AuthenticatedRequest, res) => {
    const nisn = decodeURIComponent(req.params.nisn || '').trim();
    if (req.authUser!.role === 'Siswa' && req.authUser!.nisnNip !== nisn) {
      res.status(403).json({ error: 'Siswa hanya dapat memperbarui data fingerprint miliknya sendiri.' });
      return;
    }
    const { fingerprintId, templateJson, challengeId } = req.body as {
      fingerprintId?: string;
      templateJson?: string;
      challengeId?: string;
    };
    const cleanFpId = String(fingerprintId || '').trim();
    if (!cleanFpId || !templateJson) {
      res.status(400).json({ error: 'Fingerprint_ID dan Fingerprint_Template_JSON wajib diisi.' });
      return;
    }
    if (challengeId && !consumeBiometricChallenge(challengeId, req.authUser!.username)) {
      res.status(400).json({ error: 'Challenge biometrik sudah kedaluwarsa atau tidak valid. Silakan ulangi pemindaian.' });
      return;
    }
    const db = getDb();
    const idx = db.Siswa.findIndex((s) => s.NISN === nisn);
    if (idx === -1) {
      res.status(404).json({ error: 'Siswa tidak ditemukan.' });
      return;
    }
    const conflict = db.Siswa.find((s) => s.NISN !== nisn && s.Fingerprint_ID && s.Fingerprint_ID === cleanFpId);
    if (conflict) {
      res.status(409).json({
        error: `ID Fingerprint sudah terdaftar untuk siswa ${conflict.Nama} (${conflict.NISN}).`,
      });
      return;
    }
    db.Siswa[idx].Fingerprint_ID = cleanFpId;
    db.Siswa[idx].Fingerprint_Template_JSON = String(templateJson);
    saveDb(db);
    trackSheetsPush('upsert', 'Siswa', db.Siswa[idx]);
    let fingerInfo = '';
    try {
      const meta = JSON.parse(String(templateJson)) as { fingerLabel?: string; mode?: string };
      if (meta.fingerLabel) fingerInfo = ` (${meta.fingerLabel} · ${meta.mode || 'sensor'})`;
    } catch {
      // ignore metadata parse error
    }
    recordActivity(
      db,
      actorFromReq(req),
      'Master',
      'Enroll Biometrik Fingerprint',
      `Menyimpan registrasi fingerprint siswa ${db.Siswa[idx].Nama} (${nisn})${fingerInfo}.`
    );
    res.json(db.Siswa[idx]);
  });

  app.delete('/api/siswa/:nisn/fingerprint', requireRoles('Admin'), (req: AuthenticatedRequest, res) => {
    const nisn = decodeURIComponent(req.params.nisn || '').trim();
    const db = getDb();
    const idx = db.Siswa.findIndex((s) => s.NISN === nisn);
    if (idx === -1) {
      res.status(404).json({ error: 'Siswa tidak ditemukan.' });
      return;
    }
    db.Siswa[idx].Fingerprint_ID = '';
    db.Siswa[idx].Fingerprint_Template_JSON = '';
    saveDb(db);
    trackSheetsPush('upsert', 'Siswa', db.Siswa[idx]);
    recordActivity(
      db,
      actorFromReq(req),
      'Master',
      'Reset Biometrik Fingerprint',
      `Menghapus registrasi fingerprint siswa ${db.Siswa[idx].Nama} (${nisn}).`
    );
    res.json(db.Siswa[idx]);
  });

  app.put('/api/siswa/my-parent-whatsapp', requireRoles('Siswa', 'Ortu'), (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const targetNisn = String(req.authUser?.nisnNip || '').trim();
    if (!targetNisn) {
      res.status(400).json({ error: 'Akun ini belum tertaut ke NISN siswa.' });
      return;
    }

    const body = req.body as { No_HP_Ortu?: string; noHpOrtu?: string };
    const rawInput = String(body.No_HP_Ortu ?? body.noHpOrtu ?? '').trim();
    const stripped = rawInput.replace(/[\s\-().]/g, '');
    let normalized = stripped.startsWith('+') ? stripped.slice(1) : stripped;
    if (/^0\d+$/.test(normalized)) {
      normalized = `62${normalized.slice(1)}`;
    }
    if (!/^\d{9,16}$/.test(normalized)) {
      res.status(400).json({
        error: 'Nomor WhatsApp orang tua harus berupa 9–16 digit angka valid (contoh: 081234567890 atau 6281234567890).',
      });
      return;
    }

    const idx = db.Siswa.findIndex((s) => s.NISN === targetNisn);
    if (idx === -1) {
      res.status(404).json({ error: 'Data siswa yang tertaut dengan akun ini tidak ditemukan.' });
      return;
    }

    const previousNo = db.Siswa[idx].No_HP_Ortu || '-';
    db.Siswa[idx] = {
      ...db.Siswa[idx],
      No_HP_Ortu: normalized,
    };

    let usersUpdated = false;
    for (const u of db.Users) {
      if ((u.Role === 'Siswa' || u.Role === 'Ortu') && u.NISN_NIP_Terkait === targetNisn) {
        u.No_HP = normalized;
        usersUpdated = true;
      }
    }

    saveDb(db);
    if (db.Setting_Sekolah.Apps_Script_URL) {
      trackSheetsPush('syncAll', 'ALL', {
        Siswa: db.Siswa,
        ...(usersUpdated
          ? {
              Users: db.Users,
              Users_Siswa: db.Users.filter((u) => u.Role === 'Siswa'),
              Users_Ortu: db.Users.filter((u) => u.Role === 'Ortu'),
            }
          : {}),
      });
    }

    recordActivity(
      db,
      actorFromReq(req),
      'Master',
      'Ubah No. WhatsApp Orang Tua',
      `Mengubah No. WhatsApp orang tua untuk ${db.Siswa[idx].Nama} (${targetNisn}): ${previousNo} -> ${normalized}.`
    );

    res.json({
      message: 'Nomor WhatsApp orang tua berhasil diperbarui & disinkronkan ke database.',
      noHpOrtu: normalized,
      siswa: db.Siswa[idx],
    });
  });

  app.put('/api/siswa/:nisn', requireRoles('Admin'), (req: AuthenticatedRequest, res) => {
    const origNisn = decodeURIComponent(req.params.nisn || '').trim();
    const db = getDb();
    const idx = db.Siswa.findIndex((s) => s.NISN === origNisn);
    if (idx === -1) {
      res.status(404).json({ error: 'Data siswa tidak ditemukan.' });
      return;
    }
    const payload = req.body as Partial<SheetSiswa>;
    const nextNisn = payload.NISN ? formatNisn(payload.NISN) : origNisn;
    if (!nextNisn || nextNisn.length !== 10 || !String(payload.Nama || '').trim() || !String(payload.Kelas || '').trim()) {
      res.status(400).json({ error: 'NISN wajib 10 digit, serta Nama dan Kelas wajib diisi.' });
      return;
    }
    if (nextNisn !== origNisn && db.Siswa.some((s) => s.NISN === nextNisn)) {
      res.status(409).json({ error: `NISN ${nextNisn} sudah terdaftar pada siswa lain.` });
      return;
    }

    const existing = db.Siswa[idx];
    const updated: SheetSiswa = {
      ...existing,
      NISN: nextNisn,
      Nama: String(payload.Nama).trim(),
      Kelas: String(payload.Kelas).trim(),
      No_HP_Ortu: payload.No_HP_Ortu !== undefined ? String(payload.No_HP_Ortu).trim() : existing.No_HP_Ortu,
      NISN_Ortu_Login:
        payload.NISN_Ortu_Login !== undefined && String(payload.NISN_Ortu_Login).trim()
          ? String(payload.NISN_Ortu_Login).trim()
          : nextNisn,
      QR_Code_Data: nextNisn !== origNisn ? `STAR:${nextNisn}` : existing.QR_Code_Data || `STAR:${nextNisn}`,
    };
    db.Siswa[idx] = updated;

    // Sinkronkan relasi NISN/Nama/Kelas jika berubah
    for (const p of db.Presensi) {
      if (p.NISN === origNisn) {
        p.NISN = nextNisn;
        p.Nama = updated.Nama;
        p.Kelas = updated.Kelas;
      }
    }
    for (const iz of db.Izin) {
      if (iz.NISN === origNisn && iz.Tipe_Pemohon !== 'Guru') {
        iz.NISN = nextNisn;
        iz.Nama = updated.Nama;
        iz.Kelas = updated.Kelas;
      }
    }
    for (const pl of db.Pelanggaran) {
      if (pl.NISN === origNisn) {
        pl.NISN = nextNisn;
        pl.Nama = updated.Nama;
        pl.Kelas = updated.Kelas;
      }
    }
    for (const u of db.Users) {
      if ((u.Role === 'Siswa' || u.Role === 'Ortu') && u.NISN_NIP_Terkait === origNisn) {
        u.NISN_NIP_Terkait = nextNisn;
        u.No_HP = updated.No_HP_Ortu || u.No_HP;
        if (u.Role === 'Siswa') u.Nama_Lengkap = updated.Nama;
      }
    }

    const prevKelasSnap = JSON.stringify(db.Kelas);
    syncDerivedKelas(db);
    saveDb(db);
    if (db.Setting_Sekolah.Apps_Script_URL) {
      trackSheetsPush('syncAll', 'ALL', {
        Users: db.Users,
        Users_Siswa: db.Users.filter((u) => u.Role === 'Siswa'),
        Users_Ortu: db.Users.filter((u) => u.Role === 'Ortu'),
        Users_Guru: db.Users.filter(
          (u) => u.Role === 'Walas' || u.Role === 'Guru_Mapel' || u.Role === 'WKS' || u.Role === 'Kepsek'
        ),
        Siswa: db.Siswa,
        Presensi: db.Presensi,
        Izin: db.Izin,
        Pelanggaran: db.Pelanggaran,
        ...(JSON.stringify(db.Kelas) !== prevKelasSnap ? { Kelas: db.Kelas } : {}),
      });
    }
    recordActivity(db, actorFromReq(req), 'Master', 'Edit Siswa', `Memperbarui data siswa ${updated.Nama} (${origNisn} -> ${nextNisn}, ${updated.Kelas}).`);
    res.json(updated);
  });

  app.delete('/api/siswa/:nisn', requireRoles('Admin'), (req: AuthenticatedRequest, res) => {
    const nisn = decodeURIComponent(req.params.nisn || '').trim();
    const db = getDb();
    const removed = db.Siswa.find((s) => s.NISN === nisn);
    const before = db.Siswa.length;
    db.Siswa = db.Siswa.filter((s) => s.NISN !== nisn);
    if (db.Siswa.length === before) {
      res.status(404).json({ error: 'Siswa tidak ditemukan.' });
      return;
    }
    saveDb(db);
    if (db.Setting_Sekolah.Apps_Script_URL) {
      trackSheetsPush('syncAll', 'ALL', { Siswa: db.Siswa });
    }
    recordActivity(db, actorFromReq(req), 'Master', 'Hapus Siswa', `Menghapus siswa ${removed?.Nama || nisn} (${nisn}).`);
    res.json({ message: 'Data siswa dihapus.' });
  });

  function normalizeGuruRole(raw: unknown): GuruRole {
    const cleaned = String(raw || '').trim().toLowerCase().replace(/[\s_-]+/g, ' ');
    if (cleaned === 'walas' || cleaned === 'wali kelas' || cleaned === 'guru wali' || cleaned === 'wk') {
      return 'Walas';
    }
    if (cleaned === 'wks' || cleaned.includes('wakil kepala') || cleaned.includes('wakasek') || cleaned.includes('kesiswaan')) {
      return 'WKS';
    }
    if (cleaned === 'kepsek' || cleaned.includes('kepala sekolah')) {
      return 'Kepsek';
    }
    return 'Mapel';
  }

  function matchesGuruIdentifier(g: SheetGuru, rawId: string): boolean {
    const id = String(rawId || '').trim();
    if (!id) return false;
    if (id.startsWith('NAMA::')) {
      const targetName = id.slice(6).trim().toLowerCase();
      return !normalizeGuruNip(g.NIP) && g.Nama_Guru.trim().toLowerCase() === targetName;
    }
    return normalizeGuruNip(g.NIP) === id;
  }

  // GURU
  app.get('/api/guru', requireRoles('Admin', 'Kepsek', 'WKS', 'Walas', 'Guru_Mapel'), (_req, res) => {
    res.json(getDb().Guru);
  });

  app.get('/api/guru/signatures', (_req, res) => {
    const db = getDb();
    res.json(
      db.Guru.map((g) => ({
        NIP: g.NIP,
        Nama_Guru: g.Nama_Guru,
        Role_Guru: g.Role_Guru,
        Kelas_Wali: g.Kelas_Wali,
        TTD_Mode: g.TTD_Mode === 'image' && g.TTD_Image_URL ? 'image' : 'barcode',
        TTD_Image_URL: g.TTD_Image_URL || '',
      }))
    );
  });

  app.put('/api/guru/my-signature', requireRoles('Kepsek', 'WKS', 'Walas', 'Guru_Mapel'), (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const cleanReqUser = String(req.authUser?.username || '').trim().toLowerCase();
    const authAccount = db.Users.find((u) => u.Username.toLowerCase() === cleanReqUser);
    if (!authAccount) {
      res.status(404).json({ error: 'Akun tidak ditemukan.' });
      return;
    }
    const body = req.body as { TTD_Mode?: SignatureMode; TTD_Image_URL?: string };
    const imgCheck = sanitizeSignatureImageUrl(body.TTD_Image_URL);
    if (!imgCheck.ok) {
      res.status(400).json({ error: imgCheck.error });
      return;
    }

    const matchedGuru = findGuruForAuthUser(
      db,
      authAccount.Username,
      authAccount.NISN_NIP_Terkait,
      authAccount.Nama_Lengkap
    );

    let updatedGuru: SheetGuru | null = null;
    if (matchedGuru) {
      const idx = db.Guru.indexOf(matchedGuru);
      const nextImg = body.TTD_Image_URL !== undefined ? imgCheck.value : matchedGuru.TTD_Image_URL || '';
      const nextMode = sanitizeSignatureMode(body.TTD_Mode ?? matchedGuru.TTD_Mode, Boolean(nextImg));
      updatedGuru = {
        ...matchedGuru,
        TTD_Mode: nextMode,
        TTD_Image_URL: nextImg,
      };
      if (idx >= 0) db.Guru[idx] = updatedGuru;
    }

    let settingsChanged = false;
    if (authAccount.Role === 'Kepsek' || updatedGuru?.Role_Guru === 'Kepsek') {
      const nextImg = body.TTD_Image_URL !== undefined ? imgCheck.value : db.Setting_Sekolah.TTD_Kepsek_Image_URL || '';
      const nextMode = sanitizeSignatureMode(body.TTD_Mode ?? db.Setting_Sekolah.TTD_Kepsek_Mode, Boolean(nextImg));
      db.Setting_Sekolah.TTD_Kepsek_Mode = nextMode;
      db.Setting_Sekolah.TTD_Kepsek_Image_URL = nextImg;
      settingsChanged = true;
    }
    if (authAccount.Role === 'WKS' || updatedGuru?.Role_Guru === 'WKS') {
      const nextImg = body.TTD_Image_URL !== undefined ? imgCheck.value : db.Setting_Sekolah.TTD_WKS_Image_URL || '';
      const nextMode = sanitizeSignatureMode(body.TTD_Mode ?? db.Setting_Sekolah.TTD_WKS_Mode, Boolean(nextImg));
      db.Setting_Sekolah.TTD_WKS_Mode = nextMode;
      db.Setting_Sekolah.TTD_WKS_Image_URL = nextImg;
      settingsChanged = true;
    }

    if (!updatedGuru && !settingsChanged) {
      res.status(404).json({ error: 'Data guru belum tertaut ke akun ini. Minta Admin menautkan NIP/Nama Anda pada Data Guru.' });
      return;
    }

    if (updatedGuru) {
      const pejabatChanged = syncDerivedPejabatFromGuru(db, {
        preferredKepsek: updatedGuru.Role_Guru === 'Kepsek' ? updatedGuru : undefined,
        preferredWks: updatedGuru.Role_Guru === 'WKS' ? updatedGuru : undefined,
      });
      if (pejabatChanged) settingsChanged = true;
    }

    saveDb(db);
    if (db.Setting_Sekolah.Apps_Script_URL) {
      trackSheetsPush('syncAll', 'ALL', {
        ...(updatedGuru ? { Guru: db.Guru } : {}),
        ...(settingsChanged ? { Setting_Sekolah: getSettingSekolahForSheetsSync() } : {}),
      });
    }
    recordActivity(
      db,
      actorFromReq(req),
      'Pengaturan',
      'Update Tanda Tangan Digital',
      `${authAccount.Nama_Lengkap} (${authAccount.Role}) memperbarui TTD laporan (${body.TTD_Mode === 'image' ? 'Gambar TTD' : 'Barcode QR'}).`
    );
    res.json({
      guru: updatedGuru,
      settings: sanitizeSettingsForRole(db.Setting_Sekolah, authAccount.Role),
    });
  });

  app.post('/api/guru', requireRoles('Admin'), (req: AuthenticatedRequest, res) => {
    const payload = req.body as Partial<SheetGuru>;
    if (!payload.Nama_Guru || !payload.Role_Guru) {
      res.status(400).json({ error: 'Nama_Guru dan Role_Guru wajib diisi.' });
      return;
    }
    const imgCheck = sanitizeSignatureImageUrl(payload.TTD_Image_URL);
    if (!imgCheck.ok) {
      res.status(400).json({ error: imgCheck.error });
      return;
    }
    const db = getDb();
    const nip = normalizeGuruNip(payload.NIP);
    const namaGuru = String(payload.Nama_Guru).trim();
    const idx = nip
      ? db.Guru.findIndex((g) => normalizeGuruNip(g.NIP) === nip)
      : db.Guru.findIndex((g) => !normalizeGuruNip(g.NIP) && g.Nama_Guru.trim().toLowerCase() === namaGuru.toLowerCase());
    const prevKelasSnap = JSON.stringify(db.Kelas);
    const prevGuru = idx >= 0 ? db.Guru[idx] : null;
    const nextTtdImage = payload.TTD_Image_URL !== undefined ? imgCheck.value : prevGuru?.TTD_Image_URL || '';
    const nextTtdMode = sanitizeSignatureMode(payload.TTD_Mode ?? prevGuru?.TTD_Mode, Boolean(nextTtdImage));
    const record: SheetGuru = {
      NIP: nip,
      Nama_Guru: namaGuru,
      Role_Guru: normalizeGuruRole(payload.Role_Guru),
      Kelas_Wali: String(payload.Kelas_Wali || '').trim(),
      Mata_Pelajaran: String(payload.Mata_Pelajaran || '').trim(),
      No_HP_Guru: String(payload.No_HP_Guru || '').trim(),
      TTD_Mode: nextTtdMode,
      TTD_Image_URL: nextTtdImage,
    };
    if (idx >= 0) db.Guru[idx] = record;
    else db.Guru.push(record);
    if (prevGuru) {
      const prevRef = prevGuru.NIP.trim() || prevGuru.Nama_Guru.trim();
      const nextRef = record.NIP || record.Nama_Guru;
      for (const k of db.Kelas) {
        if (k.Wali_Kelas_NIP === prevRef) {
          k.Wali_Kelas_NIP = record.Kelas_Wali.toLowerCase() === k.Nama_Kelas.toLowerCase() ? nextRef : '';
        }
        if (record.Kelas_Wali && k.Nama_Kelas.toLowerCase() === record.Kelas_Wali.toLowerCase()) {
          k.Wali_Kelas_NIP = nextRef;
        }
      }
    }
    syncDerivedKelas(db);
    const kelasChanged = JSON.stringify(db.Kelas) !== prevKelasSnap;
    const pejabatChanged = syncDerivedPejabatFromGuru(db, {
      preferredKepsek: record.Role_Guru === 'Kepsek' ? record : undefined,
      preferredWks: record.Role_Guru === 'WKS' ? record : undefined,
    });
    saveDb(db);
    if (nip && !pejabatChanged && !kelasChanged) {
      trackSheetsPush('upsert', 'Guru', record);
    } else {
      trackSheetsPush('syncAll', 'ALL', {
        Guru: db.Guru,
        ...(kelasChanged ? { Kelas: db.Kelas } : {}),
        ...(pejabatChanged ? { Setting_Sekolah: getSettingSekolahForSheetsSync() } : {}),
      });
    }
    recordActivity(db, actorFromReq(req), 'Master', idx >= 0 ? 'Update Guru' : 'Tambah Guru', `${record.Nama_Guru} (${record.Role_Guru}).`);
    res.status(idx >= 0 ? 200 : 201).json(record);
  });

  app.post('/api/guru/bulk', requireRoles('Admin'), (req: AuthenticatedRequest, res) => {
    const { rows } = req.body as { rows?: Array<Partial<SheetGuru>> };
    if (!Array.isArray(rows) || rows.length === 0) {
      res.status(400).json({ error: 'Data guru Excel kosong.' });
      return;
    }
    const db = getDb();
    const prevKelasSnap = JSON.stringify(db.Kelas);
    let added = 0;
    let updated = 0;
    let skipped = 0;
    let preferredKepsek: SheetGuru | null = null;
    let preferredWks: SheetGuru | null = null;
    for (const row of rows) {
      const namaGuru = String(row.Nama_Guru || '').trim();
      if (!namaGuru) {
        skipped += 1;
        continue;
      }
      const nip = normalizeGuruNip(row.NIP);
      const roleGuru = normalizeGuruRole(row.Role_Guru);
      const item: SheetGuru = {
        NIP: nip,
        Nama_Guru: namaGuru,
        Role_Guru: roleGuru,
        Kelas_Wali: String(row.Kelas_Wali || '').trim(),
        Mata_Pelajaran: String(row.Mata_Pelajaran || '').trim(),
        No_HP_Guru: String(row.No_HP_Guru || '').trim(),
      };
      if (item.Role_Guru === 'Kepsek') preferredKepsek = item;
      if (item.Role_Guru === 'WKS') preferredWks = item;
      const existingIdx = nip
        ? db.Guru.findIndex((g) => normalizeGuruNip(g.NIP) === nip)
        : db.Guru.findIndex((g) => !normalizeGuruNip(g.NIP) && g.Nama_Guru.trim().toLowerCase() === namaGuru.toLowerCase());
      if (existingIdx >= 0) {
        db.Guru[existingIdx] = item;
        updated += 1;
      } else {
        db.Guru.push(item);
        added += 1;
      }
    }
    if (added === 0 && updated === 0) {
      res.status(400).json({
        error: 'Tidak ada baris guru valid yang dapat diimpor. Pastikan header kolom menggunakan Nama_Guru (atau Nama) dan terisi.',
      });
      return;
    }
    syncDerivedKelas(db);
    const kelasChanged = JSON.stringify(db.Kelas) !== prevKelasSnap;
    const pejabatChanged = syncDerivedPejabatFromGuru(db, { preferredKepsek, preferredWks });
    saveDb(db);
    trackSheetsPush('syncAll', 'ALL', {
      Guru: db.Guru,
      ...(kelasChanged ? { Kelas: db.Kelas } : {}),
      ...(pejabatChanged ? { Setting_Sekolah: getSettingSekolahForSheetsSync() } : {}),
    });
    recordActivity(db, actorFromReq(req), 'Master', 'Import Excel Guru', `${added} guru baru, ${updated} diperbarui${skipped > 0 ? `, ${skipped} dilewati` : ''}.`);
    res.json({ added, updated, skipped, total: db.Guru.length });
  });

  app.put('/api/guru/bulk-update', requireRoles('Admin'), (req: AuthenticatedRequest, res) => {
    const { nipList, updates } = req.body as {
      nipList?: string[];
      updates?: { Role_Guru?: GuruRole; Kelas_Wali?: string; Mata_Pelajaran?: string; No_HP_Guru?: string };
    };
    if (!Array.isArray(nipList) || nipList.length === 0 || !updates) {
      res.status(400).json({ error: 'Pilih minimal satu guru dan tentukan perubahan.' });
      return;
    }
    const validRoles = new Set<GuruRole>(['Walas', 'WKS', 'Kepsek', 'Mapel']);
    const identifiers = nipList.map((n) => String(n).trim()).filter(Boolean);
    const db = getDb();
    const prevKelasSnap = JSON.stringify(db.Kelas);
    let updatedCount = 0;
    let preferredKepsek: SheetGuru | null = null;
    let preferredWks: SheetGuru | null = null;
    let removedKepsek: SheetGuru | null = null;
    let removedWks: SheetGuru | null = null;
    for (let i = 0; i < db.Guru.length; i++) {
      if (!identifiers.some((id) => matchesGuruIdentifier(db.Guru[i], id))) continue;
      const prevRole = db.Guru[i].Role_Guru;
      const snapshot = { ...db.Guru[i] };
      if (updates.Role_Guru && validRoles.has(updates.Role_Guru)) {
        db.Guru[i].Role_Guru = updates.Role_Guru;
      }
      if (updates.Kelas_Wali !== undefined && updates.Kelas_Wali.trim()) {
        db.Guru[i].Kelas_Wali = updates.Kelas_Wali.trim();
        const walasRef = db.Guru[i].NIP || db.Guru[i].Nama_Guru;
        for (const k of db.Kelas) {
          if (k.Wali_Kelas_NIP === walasRef && k.Nama_Kelas.toLowerCase() !== db.Guru[i].Kelas_Wali.toLowerCase()) {
            k.Wali_Kelas_NIP = '';
          }
          if (k.Nama_Kelas.toLowerCase() === db.Guru[i].Kelas_Wali.toLowerCase()) {
            k.Wali_Kelas_NIP = walasRef;
          }
        }
      }
      if (updates.Mata_Pelajaran !== undefined && updates.Mata_Pelajaran.trim()) {
        db.Guru[i].Mata_Pelajaran = updates.Mata_Pelajaran.trim();
      }
      if (updates.No_HP_Guru !== undefined && updates.No_HP_Guru.trim()) {
        db.Guru[i].No_HP_Guru = updates.No_HP_Guru.trim();
      }
      if (db.Guru[i].Role_Guru === 'Kepsek') preferredKepsek = db.Guru[i];
      else if (prevRole === 'Kepsek') removedKepsek = snapshot;
      if (db.Guru[i].Role_Guru === 'WKS') preferredWks = db.Guru[i];
      else if (prevRole === 'WKS') removedWks = snapshot;
      updatedCount += 1;
    }
    syncDerivedKelas(db);
    const kelasChanged = JSON.stringify(db.Kelas) !== prevKelasSnap;
    const pejabatChanged = syncDerivedPejabatFromGuru(db, {
      preferredKepsek,
      preferredWks,
      removedKepsek,
      removedWks,
    });
    saveDb(db);
    if (updatedCount > 0) {
      trackSheetsPush('syncAll', 'ALL', {
        Guru: db.Guru,
        ...(kelasChanged ? { Kelas: db.Kelas } : {}),
        ...(pejabatChanged ? { Setting_Sekolah: getSettingSekolahForSheetsSync() } : {}),
      });
      recordActivity(db, actorFromReq(req), 'Master', 'Bulk Update Guru', `Memperbarui ${updatedCount} data guru secara massal.`);
    }
    res.json({ updated: updatedCount });
  });

  app.post('/api/guru/bulk-delete', requireRoles('Admin'), (req: AuthenticatedRequest, res) => {
    const { nipList } = req.body as { nipList?: string[] };
    if (!Array.isArray(nipList) || nipList.length === 0) {
      res.status(400).json({ error: 'Pilih guru yang akan dihapus.' });
      return;
    }
    const identifiers = nipList.map((n) => String(n).trim()).filter(Boolean);
    const db = getDb();
    const before = db.Guru.length;
    const toRemove = db.Guru.filter((g) => identifiers.some((id) => matchesGuruIdentifier(g, id)));
    const removedKepsek = toRemove.find((g) => g.Role_Guru === 'Kepsek') || null;
    const removedWks = toRemove.find((g) => g.Role_Guru === 'WKS') || null;
    const removedRefs = new Set(
      toRemove.flatMap((g) => [normalizeGuruNip(g.NIP), g.NIP.trim(), g.Nama_Guru.trim()]).filter(Boolean)
    );
    let kelasChanged = false;
    for (const k of db.Kelas) {
      if (k.Wali_Kelas_NIP && removedRefs.has(k.Wali_Kelas_NIP.trim())) {
        k.Wali_Kelas_NIP = '';
        kelasChanged = true;
      }
    }
    db.Guru = db.Guru.filter((g) => !identifiers.some((id) => matchesGuruIdentifier(g, id)));
    const deleted = before - db.Guru.length;
    const pejabatChanged = syncDerivedPejabatFromGuru(db, { removedKepsek, removedWks });
    saveDb(db);
    trackSheetsPush('syncAll', 'ALL', {
      Guru: db.Guru,
      ...(kelasChanged ? { Kelas: db.Kelas } : {}),
      ...(pejabatChanged ? { Setting_Sekolah: getSettingSekolahForSheetsSync() } : {}),
    });
    recordActivity(db, actorFromReq(req), 'Master', 'Bulk Delete Guru', `Menghapus ${deleted} data guru secara massal.`);
    res.json({ deleted });
  });

  app.put('/api/guru/:nip/signature', requireRoles('Admin'), (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const rawId = decodeURIComponent(req.params.nip || '');
    const idx = db.Guru.findIndex((g) => matchesGuruIdentifier(g, rawId));
    if (idx === -1) {
      res.status(404).json({ error: 'Data guru tidak ditemukan.' });
      return;
    }
    const body = req.body as { TTD_Mode?: SignatureMode; TTD_Image_URL?: string };
    const imgCheck = sanitizeSignatureImageUrl(body.TTD_Image_URL);
    if (!imgCheck.ok) {
      res.status(400).json({ error: imgCheck.error });
      return;
    }
    const prev = db.Guru[idx];
    const nextImg = body.TTD_Image_URL !== undefined ? imgCheck.value : prev.TTD_Image_URL || '';
    const nextMode = sanitizeSignatureMode(body.TTD_Mode ?? prev.TTD_Mode, Boolean(nextImg));
    const updated: SheetGuru = {
      ...prev,
      TTD_Mode: nextMode,
      TTD_Image_URL: nextImg,
    };
    db.Guru[idx] = updated;
    const pejabatChanged = syncDerivedPejabatFromGuru(db, {
      preferredKepsek: updated.Role_Guru === 'Kepsek' ? updated : undefined,
      preferredWks: updated.Role_Guru === 'WKS' ? updated : undefined,
    });
    saveDb(db);
    if (db.Setting_Sekolah.Apps_Script_URL) {
      trackSheetsPush('syncAll', 'ALL', {
        Guru: db.Guru,
        ...(pejabatChanged ? { Setting_Sekolah: getSettingSekolahForSheetsSync() } : {}),
      });
    }
    recordActivity(
      db,
      actorFromReq(req),
      'Master',
      'Update TTD Guru',
      `Memperbarui TTD ${updated.Nama_Guru} (${nextMode === 'image' ? 'Gambar TTD' : 'Barcode QR'}).`
    );
    res.json(updated);
  });

  app.put('/api/guru/:nip', requireRoles('Admin'), (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const rawId = decodeURIComponent(req.params.nip || '');
    const idx = db.Guru.findIndex((g) => matchesGuruIdentifier(g, rawId));
    if (idx === -1) {
      res.status(404).json({ error: 'Data guru tidak ditemukan.' });
      return;
    }
    const payload = req.body as Partial<SheetGuru>;
    const imgCheck = sanitizeSignatureImageUrl(payload.TTD_Image_URL);
    if (!imgCheck.ok) {
      res.status(400).json({ error: imgCheck.error });
      return;
    }
    const namaGuru = String(payload.Nama_Guru || '').trim();
    const roleGuru = payload.Role_Guru;
    const validRoles = new Set<GuruRole>(['Walas', 'WKS', 'Kepsek', 'Mapel']);
    if (!namaGuru || !roleGuru || !validRoles.has(roleGuru)) {
      res.status(400).json({ error: 'Nama Guru dan Role Guru valid wajib diisi.' });
      return;
    }
    const prev = db.Guru[idx];
    const nextNip = normalizeGuruNip(payload.NIP ?? prev.NIP);
    const dupIdx = nextNip
      ? db.Guru.findIndex((g, i) => i !== idx && normalizeGuruNip(g.NIP) === nextNip)
      : db.Guru.findIndex((g, i) => i !== idx && !normalizeGuruNip(g.NIP) && g.Nama_Guru.trim().toLowerCase() === namaGuru.toLowerCase());
    if (dupIdx >= 0) {
      res.status(409).json({ error: 'NIP atau Nama Guru tanpa NIP sudah terdaftar pada baris lain.' });
      return;
    }

    const nextImg = payload.TTD_Image_URL !== undefined ? imgCheck.value : prev.TTD_Image_URL || '';
    const nextMode = sanitizeSignatureMode(payload.TTD_Mode ?? prev.TTD_Mode, Boolean(nextImg));
    const updated: SheetGuru = {
      NIP: nextNip,
      Nama_Guru: namaGuru,
      Role_Guru: roleGuru,
      Kelas_Wali: String(payload.Kelas_Wali ?? '').trim(),
      Mata_Pelajaran: String(payload.Mata_Pelajaran ?? '').trim(),
      No_HP_Guru: String(payload.No_HP_Guru ?? '').trim(),
      TTD_Mode: nextMode,
      TTD_Image_URL: nextImg,
    };
    db.Guru[idx] = updated;

    // Sinkronkan referensi wali kelas jika NIP/Nama berubah
    const prevRef = prev.NIP.trim() || prev.Nama_Guru.trim();
    const nextRef = updated.NIP || updated.Nama_Guru;
    for (const k of db.Kelas) {
      if (k.Wali_Kelas_NIP === prevRef) {
        k.Wali_Kelas_NIP = updated.Kelas_Wali.toLowerCase() === k.Nama_Kelas.toLowerCase() ? nextRef : '';
      }
      if (updated.Kelas_Wali && k.Nama_Kelas.toLowerCase() === updated.Kelas_Wali.toLowerCase()) {
        k.Wali_Kelas_NIP = nextRef;
      }
    }
    syncDerivedKelas(db);
    const pejabatChanged = syncDerivedPejabatFromGuru(db, {
      preferredKepsek: updated.Role_Guru === 'Kepsek' ? updated : undefined,
      preferredWks: updated.Role_Guru === 'WKS' ? updated : undefined,
      removedKepsek: prev.Role_Guru === 'Kepsek' && updated.Role_Guru !== 'Kepsek' ? prev : undefined,
      removedWks: prev.Role_Guru === 'WKS' && updated.Role_Guru !== 'WKS' ? prev : undefined,
    });
    saveDb(db);
    if (db.Setting_Sekolah.Apps_Script_URL) {
      trackSheetsPush(
        'syncAll',
        'ALL',
        pejabatChanged
          ? { Guru: db.Guru, Kelas: db.Kelas, Setting_Sekolah: getSettingSekolahForSheetsSync() }
          : { Guru: db.Guru, Kelas: db.Kelas }
      );
    }
    recordActivity(db, actorFromReq(req), 'Master', 'Edit Guru', `Memperbarui data guru ${updated.Nama_Guru} (${updated.Role_Guru}).`);
    res.json(updated);
  });

  app.delete('/api/guru/:nip', requireRoles('Admin'), (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const before = db.Guru.length;
    const rawId = decodeURIComponent(req.params.nip || '');
    const removed = db.Guru.find((g) => matchesGuruIdentifier(g, rawId));
    db.Guru = db.Guru.filter((g) => !matchesGuruIdentifier(g, rawId));
    if (db.Guru.length === before) {
      res.status(404).json({ error: 'Guru tidak ditemukan.' });
      return;
    }
    const pejabatChanged = syncDerivedPejabatFromGuru(db, {
      removedKepsek: removed?.Role_Guru === 'Kepsek' ? removed : undefined,
      removedWks: removed?.Role_Guru === 'WKS' ? removed : undefined,
    });
    let kelasChanged = false;
    if (removed) {
      const removedRefs = new Set([normalizeGuruNip(removed.NIP), removed.NIP.trim(), removed.Nama_Guru.trim()].filter(Boolean));
      for (const k of db.Kelas) {
        if (k.Wali_Kelas_NIP && removedRefs.has(k.Wali_Kelas_NIP.trim())) {
          k.Wali_Kelas_NIP = '';
          kelasChanged = true;
        }
      }
    }
    saveDb(db);
    trackSheetsPush('syncAll', 'ALL', {
      Guru: db.Guru,
      ...(kelasChanged ? { Kelas: db.Kelas } : {}),
      ...(pejabatChanged ? { Setting_Sekolah: getSettingSekolahForSheetsSync() } : {}),
    });
    recordActivity(db, actorFromReq(req), 'Master', 'Hapus Guru', `Menghapus data guru ${removed?.Nama_Guru || rawId}.`);
    res.json({ message: 'Data guru dihapus.' });
  });

  // KELAS
  app.get('/api/kelas', (_req, res) => {
    const db = getDb();
    syncDerivedKelas(db);
    res.json(db.Kelas);
  });

  app.post('/api/kelas', requireRoles('Admin'), (req: AuthenticatedRequest, res) => {
    const payload = req.body as Partial<SheetKelas>;
    if (!payload.Nama_Kelas) {
      res.status(400).json({ error: 'Nama_Kelas wajib diisi.' });
      return;
    }
    const db = getDb();
    const prevGuruSnap = JSON.stringify(db.Guru);
    const namaKelas = String(payload.Nama_Kelas).trim();
    const waliNip = String(payload.Wali_Kelas_NIP || '').trim();
    const record: SheetKelas = {
      Nama_Kelas: namaKelas,
      Tingkat: String(payload.Tingkat || 'X').trim(),
      Wali_Kelas_NIP: waliNip,
      Kapasitas: Number(payload.Kapasitas) > 0 ? Number(payload.Kapasitas) : 36,
    };
    const idx = db.Kelas.findIndex((k) => k.Nama_Kelas.toLowerCase() === namaKelas.toLowerCase());
    if (idx >= 0) db.Kelas[idx] = record;
    else db.Kelas.push(record);

    for (const g of db.Guru) {
      if (waliNip && (g.NIP === waliNip || (!g.NIP.trim() && g.Nama_Guru === waliNip))) {
        g.Kelas_Wali = namaKelas;
      } else if (g.Kelas_Wali.toLowerCase() === namaKelas.toLowerCase()) {
        g.Kelas_Wali = '';
      }
    }
    const guruChanged = JSON.stringify(db.Guru) !== prevGuruSnap;

    saveDb(db);
    trackSheetsPush('upsert', 'Kelas', record);
    if (guruChanged) {
      trackSheetsPush('syncAll', 'ALL', { Guru: db.Guru });
    }
    recordActivity(db, actorFromReq(req), 'Master', idx >= 0 ? 'Update Kelas' : 'Tambah Kelas', `Kelas ${record.Nama_Kelas} (Tingkat ${record.Tingkat}).`);
    res.status(idx >= 0 ? 200 : 201).json(record);
  });

  app.post('/api/kelas/bulk', requireRoles('Admin'), (req: AuthenticatedRequest, res) => {
    const { rows } = req.body as { rows?: Array<Partial<SheetKelas>> };
    if (!Array.isArray(rows) || rows.length === 0) {
      res.status(400).json({ error: 'Data kelas Excel kosong.' });
      return;
    }
    const db = getDb();
    const prevGuruSnap = JSON.stringify(db.Guru);
    let added = 0;
    let updated = 0;
    for (const row of rows) {
      if (!row.Nama_Kelas) continue;
      const namaKelas = String(row.Nama_Kelas).trim();
      const waliNip = String(row.Wali_Kelas_NIP || '').trim();
      const item: SheetKelas = {
        Nama_Kelas: namaKelas,
        Tingkat: String(row.Tingkat || 'X').trim(),
        Wali_Kelas_NIP: waliNip,
        Kapasitas: Number(row.Kapasitas) > 0 ? Number(row.Kapasitas) : 36,
      };
      const idx = db.Kelas.findIndex((k) => k.Nama_Kelas.toLowerCase() === namaKelas.toLowerCase());
      if (idx >= 0) {
        db.Kelas[idx] = item;
        updated += 1;
      } else {
        db.Kelas.push(item);
        added += 1;
      }
      if (waliNip) {
        for (const g of db.Guru) {
          if (g.NIP === waliNip || (!g.NIP.trim() && g.Nama_Guru === waliNip)) {
            g.Kelas_Wali = namaKelas;
          } else if (g.Kelas_Wali.toLowerCase() === namaKelas.toLowerCase()) {
            g.Kelas_Wali = '';
          }
        }
      }
    }
    const guruChanged = JSON.stringify(db.Guru) !== prevGuruSnap;
    saveDb(db);
    trackSheetsPush('syncAll', 'ALL', guruChanged ? { Kelas: db.Kelas, Guru: db.Guru } : { Kelas: db.Kelas });
    recordActivity(db, actorFromReq(req), 'Master', 'Import Excel Kelas', `${added} kelas baru, ${updated} diperbarui.`);
    res.json({ added, updated, total: db.Kelas.length });
  });

  app.put('/api/kelas/bulk-update', requireRoles('Admin'), (req: AuthenticatedRequest, res) => {
    const { namaList, updates } = req.body as {
      namaList?: string[];
      updates?: { Tingkat?: string; Wali_Kelas_NIP?: string; Kapasitas?: number };
    };
    if (!Array.isArray(namaList) || namaList.length === 0 || !updates) {
      res.status(400).json({ error: 'Pilih minimal satu kelas dan tentukan data yang diubah.' });
      return;
    }
    const targetSet = new Set(namaList.map((n) => String(n).trim().toLowerCase()));
    const db = getDb();
    const prevGuruSnap = JSON.stringify(db.Guru);
    let updatedCount = 0;
    const touched: SheetKelas[] = [];
    for (let i = 0; i < db.Kelas.length; i++) {
      if (!targetSet.has(db.Kelas[i].Nama_Kelas.toLowerCase())) continue;
      if (updates.Tingkat && updates.Tingkat.trim()) db.Kelas[i].Tingkat = updates.Tingkat.trim();
      if (updates.Wali_Kelas_NIP !== undefined && updates.Wali_Kelas_NIP.trim()) {
        const waliNip = updates.Wali_Kelas_NIP.trim();
        db.Kelas[i].Wali_Kelas_NIP = waliNip;
        for (const g of db.Guru) {
          if (g.NIP === waliNip || (!g.NIP.trim() && g.Nama_Guru === waliNip)) {
            g.Kelas_Wali = db.Kelas[i].Nama_Kelas;
          } else if (g.Kelas_Wali.toLowerCase() === db.Kelas[i].Nama_Kelas.toLowerCase()) {
            g.Kelas_Wali = '';
          }
        }
      }
      if (typeof updates.Kapasitas === 'number' && updates.Kapasitas > 0) {
        db.Kelas[i].Kapasitas = updates.Kapasitas;
      }
      updatedCount += 1;
      touched.push(db.Kelas[i]);
    }
    const guruChanged = JSON.stringify(db.Guru) !== prevGuruSnap;
    saveDb(db);
    if (touched.length > 0) {
      trackSheetsPush('bulkUpsert', 'Kelas', touched);
      if (guruChanged) {
        trackSheetsPush('syncAll', 'ALL', { Guru: db.Guru });
      }
      recordActivity(db, actorFromReq(req), 'Master', 'Bulk Update Kelas', `Memperbarui ${updatedCount} kelas secara massal.`);
    }
    res.json({ updated: updatedCount });
  });

  app.post('/api/kelas/bulk-delete', requireRoles('Admin'), (req: AuthenticatedRequest, res) => {
    const { namaList } = req.body as { namaList?: string[] };
    if (!Array.isArray(namaList) || namaList.length === 0) {
      res.status(400).json({ error: 'Pilih kelas yang akan dihapus.' });
      return;
    }
    const targetSet = new Set(namaList.map((n) => String(n).trim().toLowerCase()));
    const db = getDb();
    const before = db.Kelas.length;
    db.Kelas = db.Kelas.filter((k) => !targetSet.has(k.Nama_Kelas.toLowerCase()));
    const deleted = before - db.Kelas.length;
    let guruChanged = false;
    for (const g of db.Guru) {
      if (g.Kelas_Wali && targetSet.has(g.Kelas_Wali.trim().toLowerCase())) {
        g.Kelas_Wali = '';
        guruChanged = true;
      }
    }
    saveDb(db);
    trackSheetsPush('syncAll', 'ALL', guruChanged ? { Kelas: db.Kelas, Guru: db.Guru } : { Kelas: db.Kelas });
    recordActivity(db, actorFromReq(req), 'Master', 'Bulk Delete Kelas', `Menghapus ${deleted} kelas secara massal.`);
    res.json({ deleted });
  });

  app.put('/api/kelas/:namaKelas', requireRoles('Admin'), (req: AuthenticatedRequest, res) => {
    const origName = decodeURIComponent(req.params.namaKelas || '').trim();
    const db = getDb();
    const idx = db.Kelas.findIndex((k) => k.Nama_Kelas.toLowerCase() === origName.toLowerCase());
    if (idx === -1) {
      res.status(404).json({ error: 'Data kelas tidak ditemukan.' });
      return;
    }
    const payload = req.body as Partial<SheetKelas>;
    const nextName = String(payload.Nama_Kelas || '').trim();
    if (!nextName) {
      res.status(400).json({ error: 'Nama_Kelas wajib diisi.' });
      return;
    }
    if (
      nextName.toLowerCase() !== origName.toLowerCase() &&
      db.Kelas.some((k) => k.Nama_Kelas.toLowerCase() === nextName.toLowerCase())
    ) {
      res.status(409).json({ error: `Kelas ${nextName} sudah terdaftar.` });
      return;
    }

    const waliNip = String(payload.Wali_Kelas_NIP ?? '').trim();
    const updated: SheetKelas = {
      Nama_Kelas: nextName,
      Tingkat: String(payload.Tingkat || db.Kelas[idx].Tingkat || 'X').trim(),
      Wali_Kelas_NIP: waliNip,
      Kapasitas: Number(payload.Kapasitas) > 0 ? Number(payload.Kapasitas) : 36,
    };
    db.Kelas[idx] = updated;

    // Jika Nama_Kelas berubah, perbarui seluruh siswa, presensi, izin, pelanggaran terkait
    if (nextName !== origName) {
      const origLower = origName.toLowerCase();
      for (const s of db.Siswa) {
        if (s.Kelas.trim().toLowerCase() === origLower) s.Kelas = nextName;
      }
      for (const p of db.Presensi) {
        if (p.Kelas.trim().toLowerCase() === origLower) p.Kelas = nextName;
      }
      for (const iz of db.Izin) {
        if (iz.Kelas.trim().toLowerCase() === origLower) iz.Kelas = nextName;
      }
      for (const pl of db.Pelanggaran) {
        if (pl.Kelas.trim().toLowerCase() === origLower) pl.Kelas = nextName;
      }
      for (const g of db.Guru) {
        if (g.Kelas_Wali.trim().toLowerCase() === origLower) g.Kelas_Wali = nextName;
      }
    }

    for (const g of db.Guru) {
      if (waliNip && (g.NIP === waliNip || (!g.NIP.trim() && g.Nama_Guru === waliNip))) {
        g.Kelas_Wali = nextName;
      } else if (g.Kelas_Wali.toLowerCase() === nextName.toLowerCase()) {
        g.Kelas_Wali = '';
      }
    }

    saveDb(db);
    if (db.Setting_Sekolah.Apps_Script_URL) {
      trackSheetsPush('syncAll', 'ALL', {
        Kelas: db.Kelas,
        Guru: db.Guru,
        Siswa: db.Siswa,
        Presensi: db.Presensi,
        Izin: db.Izin,
        Pelanggaran: db.Pelanggaran,
      });
    }
    recordActivity(db, actorFromReq(req), 'Master', 'Edit Kelas', `Memperbarui kelas ${origName} -> ${nextName}.`);
    res.json(updated);
  });

  app.delete('/api/kelas/:namaKelas', requireRoles('Admin'), (req: AuthenticatedRequest, res) => {
    const target = decodeURIComponent(req.params.namaKelas).toLowerCase();
    const db = getDb();
    const removed = db.Kelas.find((k) => k.Nama_Kelas.toLowerCase() === target);
    const before = db.Kelas.length;
    db.Kelas = db.Kelas.filter((k) => k.Nama_Kelas.toLowerCase() !== target);
    if (db.Kelas.length === before) {
      res.status(404).json({ error: 'Kelas tidak ditemukan.' });
      return;
    }
    let guruChanged = false;
    for (const g of db.Guru) {
      if (g.Kelas_Wali && g.Kelas_Wali.trim().toLowerCase() === target) {
        g.Kelas_Wali = '';
        guruChanged = true;
      }
    }
    saveDb(db);
    if (db.Setting_Sekolah.Apps_Script_URL) {
      trackSheetsPush('syncAll', 'ALL', guruChanged ? { Kelas: db.Kelas, Guru: db.Guru } : { Kelas: db.Kelas });
    }
    recordActivity(db, actorFromReq(req), 'Master', 'Hapus Kelas', `Menghapus kelas ${removed?.Nama_Kelas || req.params.namaKelas}.`);
    res.json({ message: 'Data kelas dihapus.' });
  });

  // PRESENSI
  app.get('/api/presensi', (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const role = req.authUser!.role;
    const nisnNip = req.authUser!.nisnNip;
    const { tanggal, bulan, kelas } = req.query as {
      tanggal?: string;
      bulan?: string;
      kelas?: string;
    };

    let rows = db.Presensi;
    if (role === 'Siswa' || role === 'Ortu') {
      rows = rows.filter((r) => r.NISN === nisnNip);
    } else if (role === 'Walas') {
      const kelasWali = getWalasClassForUser(req.authUser!.username, nisnNip);
      rows = kelasWali ? rows.filter((r) => r.Kelas === kelasWali) : [];
    }

    if (tanggal) rows = rows.filter((r) => r.Tanggal === tanggal);
    if (bulan) rows = rows.filter((r) => r.Tanggal.startsWith(bulan));
    if (kelas && kelas !== 'ALL') rows = rows.filter((r) => r.Kelas === kelas);

    res.json(rows.slice().sort((a, b) => b.Tanggal.localeCompare(a.Tanggal)));
  });

  app.post(
    '/api/presensi',
    requireRoles('Siswa', 'WKS', 'Walas', 'Guru_Mapel', 'Admin', 'Kepsek'),
    async (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const role = req.authUser!.role;
    const body = req.body as {
      type?: 'masuk' | 'pulang' | 'manual' | 'mapel';
      NISN?: string;
      Latitude?: number;
      Longitude?: number;
      Foto_Bukti_URL?: string;
      Status?: AttendanceStatus;
      Metode?: string;
      Mata_Pelajaran?: string;
      Tanggal?: string;
      Jam?: string;
      Alasan_Terlambat?: string;
      challengeId?: string;
    };

    if (body.challengeId && !consumeBiometricChallenge(body.challengeId, req.authUser!.username)) {
      res.status(400).json({ error: 'Challenge verifikasi fingerprint sudah kedaluwarsa. Ulangi pemindaian.' });
      return;
    }

    const rawNisnOrQr = role === 'Siswa' ? req.authUser!.nisnNip : (body.NISN || '').trim();
    const qrParts = rawNisnOrQr.split('|');
    const cleanQrBase = (qrParts[0] || '').trim().replace(/^STAR:/i, '').trim();
    const normalizedQrNisn = formatNisn(cleanQrBase);
    const siswa =
      db.Siswa.find(
        (s) =>
          s.NISN === cleanQrBase ||
          (normalizedQrNisn && s.NISN === normalizedQrNisn) ||
          s.QR_Code_Data === qrParts[0]?.trim() ||
          s.QR_Code_Data === rawNisnOrQr
      ) || null;
    if (!siswa) {
      res.status(404).json({ error: 'NISN atau QR Barcode siswa tidak terdaftar pada Sheet Siswa.' });
      return;
    }

    const tanggal = body.Tanggal || todayISO();
    const jamSekarang = body.Jam || nowTimeHHMM();
    const setting = db.Setting_Sekolah;

    // Server-side Geofencing verification for Student self check-in/out
    let jarakMeter = 0;
    if (role === 'Siswa') {
      if (typeof body.Latitude !== 'number' || typeof body.Longitude !== 'number') {
        res.status(400).json({ error: 'Koordinat GPS wajib dikirim.' });
        return;
      }
      jarakMeter = calcHaversineMeters(
        body.Latitude,
        body.Longitude,
        setting.Latitude_Sekolah,
        setting.Longitude_Sekolah
      );
      if (jarakMeter > setting.Radius_Meter) {
        res.status(400).json({
          error: `Kamu di luar sekolah, jarak kamu ${jarakMeter}m (batas ${setting.Radius_Meter}m).`,
          jarakMeter,
        });
        return;
      }
    }

    // Check-out (Absen Pulang)
    if (body.type === 'pulang') {
      if (role === 'Siswa' && jamSekarang < setting.Jam_Pulang_Min) {
        res.status(400).json({
          error: `Absen pulang baru aktif mulai pukul ${setting.Jam_Pulang_Min}.`,
        });
        return;
      }
      const existingIdx = db.Presensi.findIndex((p) => p.Tanggal === tanggal && p.NISN === siswa.NISN && !p.Mata_Pelajaran);
      if (existingIdx === -1) {
        res.status(400).json({ error: 'Anda belum melakukan Absen Masuk hari ini.' });
        return;
      }
      db.Presensi[existingIdx].Jam_Pulang = jamSekarang;
      if (body.Foto_Bukti_URL) db.Presensi[existingIdx].Foto_Bukti_URL = body.Foto_Bukti_URL;
      saveDb(db);
      trackSheetsPush('upsert', 'Presensi', db.Presensi[existingIdx]);
      recordActivity(
        db,
        actorFromReq(req),
        'Presensi',
        'Absen Pulang',
        `${siswa.Nama} (${siswa.NISN}) absen pulang pukul ${jamSekarang}.`
      );
      void emitParentNotification(db, {
        nisn: siswa.NISN,
        namaSiswa: siswa.Nama,
        kelas: siswa.Kelas,
        tipe: 'pulang',
        status: 'Pulang',
        jam: jamSekarang,
        metode: body.Metode || db.Presensi[existingIdx].Metode || 'Presensi Pulang',
      });
      res.json({ presensi: db.Presensi[existingIdx], message: 'Absen Pulang berhasil dicatat.' });
      return;
    }

    // Check-in / Manual / Mapel
    let status: AttendanceStatus = body.Status || 'Hadir';
    if (role === 'Siswa' || body.type === 'masuk') {
      status = jamSekarang > setting.Jam_Batas_Terlambat ? 'Terlambat' : 'Hadir';
    }

    const existingIdx = db.Presensi.findIndex(
      (p) =>
        p.Tanggal === tanggal &&
        p.NISN === siswa.NISN &&
        (body.Mata_Pelajaran ? p.Mata_Pelajaran === body.Mata_Pelajaran : !p.Mata_Pelajaran)
    );

    const alasanTerlambat =
      status === 'Terlambat' ? (body.Alasan_Terlambat || '').trim().slice(0, 300) || undefined : undefined;

    const record: SheetPresensi = {
      ID: existingIdx >= 0 ? db.Presensi[existingIdx].ID : `PRS-${tanggal}-${siswa.NISN}-${Date.now()}`,
      Tanggal: tanggal,
      NISN: siswa.NISN,
      Nama: siswa.Nama,
      Kelas: siswa.Kelas,
      Jam_Masuk: status === 'Izin' || status === 'Sakit' || status === 'Alpa' ? '-' : jamSekarang,
      Jam_Pulang: existingIdx >= 0 ? db.Presensi[existingIdx].Jam_Pulang : '',
      Status: status,
      Foto_Bukti_URL: body.Foto_Bukti_URL || '',
      Latitude: typeof body.Latitude === 'number' ? body.Latitude : setting.Latitude_Sekolah,
      Longitude: typeof body.Longitude === 'number' ? body.Longitude : setting.Longitude_Sekolah,
      Jarak_Meter: jarakMeter,
      Metode: body.Metode || (role === 'Siswa' ? 'GPS+QR+Fingerprint' : role === 'Guru_Mapel' ? 'Scan QR Mapel' : 'Manual Walas'),
      Mata_Pelajaran: body.Mata_Pelajaran,
      Dicatat_Oleh: `${req.authUser?.username || 'system'} (${req.authUser?.role || 'User'} - ${req.authUser?.nama || ''})`,
      Alasan_Terlambat: alasanTerlambat,
    };

    if (existingIdx >= 0) {
      db.Presensi[existingIdx] = record;
    } else {
      db.Presensi.push(record);
    }

    // Log violation automatically if Terlambat or Alpa
    let newPelanggaran: SheetPelanggaran | null = null;
    if (status === 'Terlambat' || status === 'Alpa') {
      newPelanggaran = {
        ID: `PLG-${Date.now()}`,
        Tanggal: tanggal,
        NISN: siswa.NISN,
        Nama: siswa.Nama,
        Kelas: siswa.Kelas,
        Jenis_Pelanggaran: status,
        Keterangan:
          status === 'Terlambat'
            ? `Masuk pukul ${jamSekarang} (melewati batas ${setting.Jam_Batas_Terlambat}).${
                alasanTerlambat ? ` Alasan: ${alasanTerlambat}.` : ''
              }`
            : 'Tidak hadir tanpa keterangan.',
        Tindak_Lanjut: 'Notifikasi Orang Tua',
      };
      db.Pelanggaran.push(newPelanggaran);
    }

    saveDb(db);
    trackSheetsPush('upsert', 'Presensi', record);
    if (newPelanggaran) {
      trackSheetsPush('upsert', 'Pelanggaran', newPelanggaran);
    }
    recordActivity(
      db,
      actorFromReq(req),
      'Presensi',
      `Presensi ${status}`,
      `${siswa.Nama} (${siswa.NISN}) · ${status} · ${record.Metode}${
        alasanTerlambat ? ` · Alasan: ${alasanTerlambat}` : ''
      }.`
    );

    // Always push notification to parent mobile PWA app
    void emitParentNotification(db, {
      nisn: siswa.NISN,
      namaSiswa: siswa.Nama,
      kelas: siswa.Kelas,
      tipe: status === 'Alpa' ? 'alpa' : status === 'Izin' || status === 'Sakit' ? 'izin' : 'masuk',
      status,
      jam: record.Jam_Masuk && record.Jam_Masuk !== '-' ? record.Jam_Masuk : jamSekarang,
      metode: record.Metode,
      alasanTerlambat,
    });

    // Optional automatic Fonnte WhatsApp notification to parent on check-in
    let waLog = null;
    if (setting.Auto_WA_Presensi_Ortu === true && (status === 'Hadir' || status === 'Terlambat') && siswa.No_HP_Ortu) {
      const pesan = formatPresensiMessage({
        namaSiswa: siswa.Nama,
        tanggal,
        jamMasuk: record.Jam_Masuk,
        status,
        jarakMeter,
        alasanTerlambat,
      });
      waLog = await dispatchFonnteWhatsApp({
        token: getFonnteToken(),
        targetHp: siswa.No_HP_Ortu,
        namaPenerima: `Orang Tua ${siswa.Nama}`,
        jenis: `Presensi ${status}`,
        message: pesan,
      });
      db.WhatsAppLogs.unshift(waLog);
      saveDb(db);
      trackSheetsPush('upsert', 'Log_WA', waLog);
    }

    res.status(201).json({
      presensi: record,
      waLog,
      message: `Absensi Berhasil - Selamat Datang, ${siswa.Nama}`,
    });
  });

  // Petugas Sekolah (WKS, Walas, Guru_Mapel, Admin) Scan Barcode / Fingerprint Siswa di Area Sekolah
  app.post(
    '/api/presensi/scan-gerbang',
    requireRoles('WKS', 'Walas', 'Guru_Mapel', 'Admin'),
    async (req: AuthenticatedRequest, res) => {
      const db = getDb();
      const body = req.body as {
        barcodeOrNisn?: string;
        fingerprintId?: string;
        challengeId?: string;
        mode?: 'masuk' | 'pulang';
        scanMethod?: 'barcode' | 'fingerprint' | 'face';
        officerLat?: number;
        officerLng?: number;
        fotoBuktiUrl?: string;
        alasanTerlambat?: string;
      };
      const rawInput = (body.barcodeOrNisn || '').trim();
      const rawFpId = (body.fingerprintId || '').trim();
      const mode = body.mode === 'pulang' ? 'pulang' : 'masuk';
      const scanMethod: 'barcode' | 'fingerprint' =
        body.scanMethod === 'fingerprint' || body.scanMethod === 'face' ? 'fingerprint' : 'barcode';

      if (body.challengeId && !consumeBiometricChallenge(body.challengeId, req.authUser!.username)) {
        res.status(400).json({ error: 'Challenge verifikasi fingerprint sudah kedaluwarsa. Ulangi pemindaian.' });
        return;
      }

      if (!rawInput && !rawFpId) {
        res.status(400).json({ error: 'Kode Barcode, NISN, atau Fingerprint ID siswa wajib dikirim.' });
        return;
      }

      // Parse optional GPS coordinates encoded inside student QR payload: STAR:<NISN>|<lat>,<lng>|<ts>
      const payloadParts = rawInput.split('|');
      const baseBarcode = (payloadParts[0] || '').trim();
      let barcodeLat: number | null = null;
      let barcodeLng: number | null = null;
      if (payloadParts[1]) {
        const coordParts = payloadParts[1].split(',');
        const parsedLat = Number(coordParts[0]);
        const parsedLng = Number(coordParts[1]);
        if (
          Number.isFinite(parsedLat) &&
          Number.isFinite(parsedLng) &&
          Math.abs(parsedLat) <= 90 &&
          Math.abs(parsedLng) <= 180
        ) {
          barcodeLat = parsedLat;
          barcodeLng = parsedLng;
        }
      }

      const cleanNisn = baseBarcode.replace(/^STAR:/i, '').trim();
      const normalizedNisn = formatNisn(cleanNisn);
      const rawFpLower = rawFpId.toLowerCase();
      const rawInputLower = rawInput.toLowerCase();
      const siswa = rawFpId
        ? db.Siswa.find(
            (s) =>
              s.Fingerprint_ID &&
              (s.Fingerprint_ID.trim() === rawFpId || s.Fingerprint_ID.trim().toLowerCase() === rawFpLower)
          )
        : db.Siswa.find(
            (s) =>
              s.NISN === cleanNisn ||
              (normalizedNisn && s.NISN === normalizedNisn) ||
              s.NISN.toLowerCase() === baseBarcode.toLowerCase() ||
              s.QR_Code_Data === baseBarcode ||
              s.QR_Code_Data === rawInput ||
              (s.Fingerprint_ID &&
                (s.Fingerprint_ID.trim() === rawInput || s.Fingerprint_ID.trim().toLowerCase() === rawInputLower))
          );

      if (!siswa) {
        res.status(404).json({
          error: rawFpId
            ? 'Sidik jari siswa tidak ditemukan atau belum terdaftar di database sekolah.'
            : `Siswa dengan Barcode/NISN "${rawInput}" tidak ditemukan dalam database sekolah.`,
        });
        return;
      }

      const tanggal = todayISO();
      const jamSekarang = nowTimeHHMM();
      const setting = db.Setting_Sekolah;
      const petugasNama = req.authUser!.nama || req.authUser!.username;
      const petugasRole = req.authUser!.role;

      // Resolve recorded location: 1) embedded in student's barcode, 2) officer GPS, 3) school coordinates fallback
      let recordedLat = setting.Latitude_Sekolah;
      let recordedLng = setting.Longitude_Sekolah;
      let locationSource = 'Area Sekolah';

      if (barcodeLat !== null && barcodeLng !== null) {
        recordedLat = barcodeLat;
        recordedLng = barcodeLng;
        locationSource = 'GPS Barcode Siswa';
      } else if (
        typeof body.officerLat === 'number' &&
        Number.isFinite(body.officerLat) &&
        typeof body.officerLng === 'number' &&
        Number.isFinite(body.officerLng)
      ) {
        recordedLat = body.officerLat;
        recordedLng = body.officerLng;
        locationSource = 'GPS Petugas';
      }

      const jarakMeter = calcHaversineMeters(
        recordedLat,
        recordedLng,
        setting.Latitude_Sekolah,
        setting.Longitude_Sekolah
      );

      // Check existing record today
      const existingIdx = db.Presensi.findIndex(
        (p) => p.Tanggal === tanggal && p.NISN === siswa.NISN && !p.Mata_Pelajaran
      );

      // Handle PULANG Mode
      if (mode === 'pulang') {
        if (existingIdx === -1 || !db.Presensi[existingIdx].Jam_Masuk || db.Presensi[existingIdx].Jam_Masuk === '-') {
          res.status(400).json({
            error: `Siswa ${siswa.Nama} belum tercatat melakukan presensi masuk hari ini.`,
          });
          return;
        }

        if (db.Presensi[existingIdx].Jam_Pulang && db.Presensi[existingIdx].Jam_Pulang !== '-') {
          const existing = db.Presensi[existingIdx];
          res.status(200).json({
            presensi: existing,
            siswa,
            alreadyRecorded: true,
            locationSource,
            message: `Siswa ${siswa.Nama} (${siswa.Kelas}) sudah mencatat presensi pulang pukul ${existing.Jam_Pulang} WIB.`,
          });
          return;
        }

        const pulangVia = scanMethod === 'fingerprint' ? 'Fingerprint' : 'Barcode';
        db.Presensi[existingIdx].Jam_Pulang = jamSekarang;
        db.Presensi[existingIdx].Metode = `${db.Presensi[existingIdx].Metode || 'Area Sekolah'} | Pulang (${pulangVia}): ${petugasNama} (${petugasRole}) · ${locationSource} (${jarakMeter}m)`;
        saveDb(db);
        trackSheetsPush('upsert', 'Presensi', db.Presensi[existingIdx]);
        recordActivity(
          db,
          actorFromReq(req),
          'Presensi',
          'Scan Pulang Area Sekolah',
          `${siswa.Nama} (${siswa.NISN}) pulang pukul ${jamSekarang} via ${pulangVia} (${locationSource}, ${jarakMeter}m).`
        );

        // Always push notification to parent mobile PWA app
        void emitParentNotification(db, {
          nisn: siswa.NISN,
          namaSiswa: siswa.Nama,
          kelas: siswa.Kelas,
          tipe: 'pulang',
          status: 'Pulang',
          jam: jamSekarang,
          metode: `Scan ${pulangVia} (${locationSource}, ${jarakMeter}m)`,
        });

        let waLog = null;
        if (setting.Auto_WA_Presensi_Ortu === true && siswa.No_HP_Ortu) {
          const pesan = [
            `*STAR ATTENDANCE - PRESENSI PULANG AREA SEKOLAH*`,
            `Yth. Bapak/Ibu Orang Tua/Wali dari:`,
            `• Nama Siswa: *${siswa.Nama}*`,
            `• NISN: *${siswa.NISN}*`,
            `• Kelas: *${siswa.Kelas}*`,
            `• Tanggal: *${tanggal}*`,
            `• Waktu Pulang: *${jamSekarang} WIB*`,
            `• Status: *✅ SELESAI BELAJAR & KELUAR AREA SEKOLAH*`,
            `• Metode & Lokasi: *Scan ${pulangVia} (${locationSource}, ${jarakMeter}m)*`,
            `• Petugas Sekolah: *${petugasNama} (${petugasRole})*`,
            ``,
            `Pemberitahuan: Ananda telah menyelesaikan kegiatan belajar dan meninggalkan area sekolah.`,
            ``,
            `_STAR - ${setting.Nama_Sekolah}_`,
          ].join('\n');

          waLog = await dispatchFonnteWhatsApp({
            token: getFonnteToken(),
            targetHp: siswa.No_HP_Ortu,
            namaPenerima: `Orang Tua ${siswa.Nama}`,
            jenis: 'Scan Area Sekolah Pulang',
            message: pesan,
          });
          db.WhatsAppLogs.unshift(waLog);
          saveDb(db);
          trackSheetsPush('upsert', 'Log_WA', waLog);
        }

        res.status(200).json({
          presensi: db.Presensi[existingIdx],
          siswa,
          petugas: { nama: petugasNama, role: petugasRole },
          locationSource,
          jarakMeter,
          waLog,
          alreadyRecorded: false,
          message: `Presensi Pulang ${siswa.Nama} (${siswa.Kelas}) berhasil dicatat pukul ${jamSekarang} WIB oleh petugas ${petugasNama} (${petugasRole}).`,
        });
        return;
      }

      // Handle MASUK Mode: Check if already checked-in today
      if (
        existingIdx >= 0 &&
        db.Presensi[existingIdx].Jam_Masuk &&
        db.Presensi[existingIdx].Jam_Masuk !== '-'
      ) {
        const existing = db.Presensi[existingIdx];
        res.status(200).json({
          presensi: existing,
          siswa,
          alreadyRecorded: true,
          locationSource,
          message: `Siswa ${siswa.Nama} (${siswa.Kelas}) sudah melakukan presensi masuk hari ini pada pukul ${existing.Jam_Masuk} (Status: ${existing.Status}).`,
        });
        return;
      }

      const status: AttendanceStatus =
        jamSekarang > setting.Jam_Batas_Terlambat ? 'Terlambat' : 'Hadir';

      const scanVia = scanMethod === 'fingerprint' ? 'Scan Fingerprint Petugas' : 'Scan Barcode Petugas';
      const metode = `${scanVia} (${petugasRole}: ${petugasNama}) · ${locationSource}`;
      const alasanTerlambat =
        status === 'Terlambat' ? (body.alasanTerlambat || '').trim().slice(0, 300) || undefined : undefined;

      const record: SheetPresensi = {
        ID: existingIdx >= 0 ? db.Presensi[existingIdx].ID : `PRS-${tanggal}-${siswa.NISN}-${Date.now()}`,
        Tanggal: tanggal,
        NISN: siswa.NISN,
        Nama: siswa.Nama,
        Kelas: siswa.Kelas,
        Jam_Masuk: jamSekarang,
        Jam_Pulang: existingIdx >= 0 ? db.Presensi[existingIdx].Jam_Pulang : '',
        Status: status,
        Foto_Bukti_URL: body.fotoBuktiUrl || '',
        Latitude: recordedLat,
        Longitude: recordedLng,
        Jarak_Meter: jarakMeter,
        Metode: metode,
        Alasan_Terlambat: alasanTerlambat,
      };

      if (existingIdx >= 0) {
        db.Presensi[existingIdx] = record;
      } else {
        db.Presensi.push(record);
      }

      // Log violation automatically if Terlambat
      let newPelanggaran: SheetPelanggaran | null = null;
      if (status === 'Terlambat') {
        newPelanggaran = {
          ID: `PLG-${Date.now()}`,
          Tanggal: tanggal,
          NISN: siswa.NISN,
          Nama: siswa.Nama,
          Kelas: siswa.Kelas,
          Jenis_Pelanggaran: 'Terlambat',
          Keterangan: `Presensi area sekolah pukul ${jamSekarang} (melewati batas ${setting.Jam_Batas_Terlambat}). Dicatat oleh petugas ${petugasNama} (${petugasRole}) via ${scanVia}.${
            alasanTerlambat ? ` Alasan: ${alasanTerlambat}.` : ''
          }`,
          Tindak_Lanjut: 'Notifikasi Otomatis Orang Tua',
        };
        db.Pelanggaran.push(newPelanggaran);
      }

      saveDb(db);
      trackSheetsPush('upsert', 'Presensi', record);
      if (newPelanggaran) {
        trackSheetsPush('upsert', 'Pelanggaran', newPelanggaran);
      }
      recordActivity(
        db,
        actorFromReq(req),
        'Presensi',
        `Scan Masuk (${status})`,
        `${siswa.Nama} (${siswa.NISN}) via ${scanVia} (${locationSource}, ${jarakMeter}m)${
          alasanTerlambat ? ` · Alasan: ${alasanTerlambat}` : ''
        }.`
      );

      // Always push notification to parent mobile PWA app
      void emitParentNotification(db, {
        nisn: siswa.NISN,
        namaSiswa: siswa.Nama,
        kelas: siswa.Kelas,
        tipe: 'masuk',
        status,
        jam: jamSekarang,
        metode: `${scanVia} (${locationSource}, ${jarakMeter}m)`,
        alasanTerlambat,
      });

      // Optional automatic Fonnte WhatsApp notification to parent
      let waLog = null;
      if (setting.Auto_WA_Presensi_Ortu === true && siswa.No_HP_Ortu) {
        const pesan = [
          `*STAR ATTENDANCE - PRESENSI AREA SEKOLAH*`,
          `Yth. Bapak/Ibu Orang Tua/Wali dari:`,
          `• Nama Siswa: *${siswa.Nama}*`,
          `• NISN: *${siswa.NISN}*`,
          `• Kelas: *${siswa.Kelas}*`,
          `• Tanggal: *${tanggal}*`,
          `• Waktu Masuk: *${jamSekarang} WIB*`,
          `• Status: *${status === 'Terlambat' ? '⚠️ TERLAMBAT' : '✅ HADIR TEPAT WAKTU'}*`,
          `• Metode & Lokasi: *${scanVia} (${locationSource}, ${jarakMeter}m)*`,
          `• Petugas Sekolah: *${petugasNama} (${petugasRole})*`,
          ...(alasanTerlambat ? [`• Alasan Keterlambatan: *${alasanTerlambat}*`] : []),
          ``,
          status === 'Terlambat'
            ? `Catatan: Ananda tiba melewati batas jam masuk (${setting.Jam_Batas_Terlambat} WIB). Mohon perhatian & bimbingannya agar hadir lebih awal.`
            : `Terima kasih atas kedisiplinan Ananda hadir tepat waktu di area sekolah.`,
          ``,
          `_STAR - ${setting.Nama_Sekolah}_`,
        ].join('\n');

        waLog = await dispatchFonnteWhatsApp({
          token: getFonnteToken(),
          targetHp: siswa.No_HP_Ortu,
          namaPenerima: `Orang Tua ${siswa.Nama}`,
          jenis: `Scan Area Sekolah ${status}`,
          message: pesan,
        });
        db.WhatsAppLogs.unshift(waLog);
        saveDb(db);
        trackSheetsPush('upsert', 'Log_WA', waLog);
      }

      res.status(201).json({
        presensi: record,
        siswa,
        petugas: { nama: petugasNama, role: petugasRole },
        locationSource,
        jarakMeter,
        waLog,
        alreadyRecorded: false,
        message: `Presensi ${siswa.Nama} (${siswa.Kelas}) berhasil dicatat: ${status} pada pukul ${jamSekarang} WIB.`,
      });
    }
  );

  // Student check-in status polling for gate attendance
  app.get('/api/presensi/today-by-nisn/:nisn', (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const nisn = req.params.nisn;
    const tanggal = todayISO();
    const record = db.Presensi.find((p) => p.Tanggal === tanggal && p.NISN === nisn && !p.Mata_Pelajaran) || null;
    res.json({ presensi: record });
  });

  // Edit Kehadiran (Admin, WKS, Kepsek, dan Walas terbatas kelas perwaliannya)
  app.put(
    '/api/presensi/:id',
    requireRoles('Admin', 'WKS', 'Kepsek', 'Walas'),
    (req: AuthenticatedRequest, res) => {
      const db = getDb();
      const idx = db.Presensi.findIndex((p) => p.ID === req.params.id);
      if (idx === -1) {
        res.status(404).json({ error: 'Catatan presensi tidak ditemukan.' });
        return;
      }

      const existing = db.Presensi[idx];
      const role = req.authUser!.role;
      if (role === 'Walas') {
        const kelasWali = getWalasClassForUser(req.authUser!.username, req.authUser!.nisnNip);
        if (!kelasWali || existing.Kelas !== kelasWali) {
          res.status(403).json({
            error: 'Wali Kelas hanya berhak mengubah data kehadiran siswa di kelas perwaliannya.',
          });
          return;
        }
      }

      const body = req.body as {
        Status?: AttendanceStatus;
        Jam_Masuk?: string;
        Jam_Pulang?: string;
        Metode?: string;
        Mata_Pelajaran?: string;
        Alasan_Terlambat?: string;
      };

      const validStatuses: AttendanceStatus[] = ['Hadir', 'Terlambat', 'Izin', 'Sakit', 'Alpa'];
      if (body.Status !== undefined && !validStatuses.includes(body.Status)) {
        res.status(400).json({ error: 'Status kehadiran tidak valid.' });
        return;
      }

      const timePattern = /^(\d{2}:\d{2}|-)?$/;
      if (body.Jam_Masuk !== undefined && !timePattern.test(body.Jam_Masuk.trim())) {
        res.status(400).json({ error: 'Format Jam Masuk harus HH:MM atau -.' });
        return;
      }
      if (body.Jam_Pulang !== undefined && !timePattern.test(body.Jam_Pulang.trim())) {
        res.status(400).json({ error: 'Format Jam Pulang harus HH:MM atau -.' });
        return;
      }

      const updatedStatus = body.Status ?? existing.Status;
      const defaultJamMasuk =
        updatedStatus === 'Izin' || updatedStatus === 'Sakit' || updatedStatus === 'Alpa'
          ? '-'
          : existing.Jam_Masuk === '-' || !existing.Jam_Masuk
            ? nowTimeHHMM()
            : existing.Jam_Masuk;

      const nextAlasanTerlambat =
        updatedStatus !== 'Terlambat'
          ? undefined
          : body.Alasan_Terlambat !== undefined
            ? body.Alasan_Terlambat.trim().slice(0, 300) || undefined
            : existing.Alasan_Terlambat;

      const updated: SheetPresensi = {
        ...existing,
        Status: updatedStatus,
        Jam_Masuk: body.Jam_Masuk !== undefined ? body.Jam_Masuk.trim() || '-' : defaultJamMasuk,
        Jam_Pulang: body.Jam_Pulang !== undefined ? body.Jam_Pulang.trim() : existing.Jam_Pulang,
        Metode:
          body.Metode !== undefined
            ? body.Metode.trim() || existing.Metode
            : existing.Metode.includes('(Edit')
              ? existing.Metode
              : `${existing.Metode} (Edit ${role})`,
        Mata_Pelajaran:
          body.Mata_Pelajaran !== undefined
            ? body.Mata_Pelajaran.trim() || undefined
            : existing.Mata_Pelajaran,
        Alasan_Terlambat: nextAlasanTerlambat,
      };

      db.Presensi[idx] = updated;
      let updatedPelanggaran: SheetPelanggaran | null = null;
      let pelanggaranDeleted = false;

      if (!updated.Mata_Pelajaran) {
        if (updatedStatus === 'Terlambat' || updatedStatus === 'Alpa') {
          const otherType = updatedStatus === 'Terlambat' ? 'Alpa' : 'Terlambat';
          const beforePlgLen = db.Pelanggaran.length;
          db.Pelanggaran = db.Pelanggaran.filter(
            (plg) => !(plg.Tanggal === updated.Tanggal && plg.NISN === updated.NISN && plg.Jenis_Pelanggaran === otherType)
          );
          if (db.Pelanggaran.length !== beforePlgLen) {
            pelanggaranDeleted = true;
          }

          const plgIdx = db.Pelanggaran.findIndex(
            (plg) => plg.Tanggal === updated.Tanggal && plg.NISN === updated.NISN && plg.Jenis_Pelanggaran === updatedStatus
          );
          if (plgIdx >= 0) {
            if (updatedStatus === 'Terlambat' && nextAlasanTerlambat) {
              const baseKet = db.Pelanggaran[plgIdx].Keterangan.replace(/\s*Alasan:\s*.*$/i, '').trim();
              db.Pelanggaran[plgIdx].Keterangan = `${baseKet} Alasan: ${nextAlasanTerlambat}.`.trim();
            }
            updatedPelanggaran = db.Pelanggaran[plgIdx];
          } else {
            const newPlg: SheetPelanggaran = {
              ID: `PLG-${Date.now()}-${updated.NISN}`,
              Tanggal: updated.Tanggal,
              NISN: updated.NISN,
              Nama: updated.Nama,
              Kelas: updated.Kelas,
              Jenis_Pelanggaran: updatedStatus,
              Keterangan:
                updatedStatus === 'Terlambat'
                  ? `Status kehadiran diubah ke Terlambat oleh ${role}.${nextAlasanTerlambat ? ` Alasan: ${nextAlasanTerlambat}.` : ''}`
                  : `Status kehadiran diubah ke Alpa oleh ${role}.`,
              Tindak_Lanjut: 'Notifikasi Orang Tua',
            };
            db.Pelanggaran.unshift(newPlg);
            updatedPelanggaran = newPlg;
          }
        } else if (existing.Status === 'Terlambat' || existing.Status === 'Alpa') {
          const beforePlgLen = db.Pelanggaran.length;
          db.Pelanggaran = db.Pelanggaran.filter(
            (plg) =>
              !(
                plg.Tanggal === updated.Tanggal &&
                plg.NISN === updated.NISN &&
                (plg.Jenis_Pelanggaran === 'Terlambat' || plg.Jenis_Pelanggaran === 'Alpa')
              )
          );
          if (db.Pelanggaran.length !== beforePlgLen) {
            pelanggaranDeleted = true;
          }
        }
      }

      saveDb(db);
      trackSheetsPush('upsert', 'Presensi', updated);
      if (pelanggaranDeleted) {
        trackSheetsPush('syncAll', 'ALL', { Pelanggaran: db.Pelanggaran });
      } else if (updatedPelanggaran) {
        trackSheetsPush('upsert', 'Pelanggaran', updatedPelanggaran);
      }
      recordActivity(
        db,
        actorFromReq(req),
        'Presensi',
        'Edit Kehadiran',
        `${updated.Nama} (${updated.Tanggal}): ${existing.Status} -> ${updated.Status}${
          nextAlasanTerlambat ? ` · Alasan: ${nextAlasanTerlambat}` : ''
        }.`
      );

      res.json({
        presensi: updated,
        message: `Kehadiran ${updated.Nama} (${updated.Tanggal}) berhasil diperbarui ke ${updated.Status}.`,
      });
    }
  );

  // Input / Update Alasan Keterlambatan Siswa (Siswa ybs, Petugas, Walas, Kepsek, WKS, Admin)
  app.put(
    '/api/presensi/:id/alasan-terlambat',
    requireRoles('Siswa', 'Admin', 'WKS', 'Kepsek', 'Walas', 'Guru_Mapel'),
    (req: AuthenticatedRequest, res) => {
      const db = getDb();
      const idx = db.Presensi.findIndex((p) => p.ID === req.params.id);
      if (idx === -1) {
        res.status(404).json({ error: 'Catatan presensi tidak ditemukan.' });
        return;
      }

      const existing = db.Presensi[idx];
      const role = req.authUser!.role;

      if (role === 'Siswa' && existing.NISN !== req.authUser!.nisnNip) {
        res.status(403).json({ error: 'Anda hanya dapat mengisi alasan keterlambatan untuk akun Anda sendiri.' });
        return;
      }
      if (role === 'Walas') {
        const kelasWali = getWalasClassForUser(req.authUser!.username, req.authUser!.nisnNip);
        if (!kelasWali || existing.Kelas !== kelasWali) {
          res.status(403).json({ error: 'Wali Kelas hanya dapat memperbarui siswa di kelas perwaliannya.' });
          return;
        }
      }

      if (existing.Status !== 'Terlambat') {
        res.status(400).json({ error: 'Alasan keterlambatan hanya berlaku untuk presensi berstatus Terlambat.' });
        return;
      }

      const body = req.body as { alasanTerlambat?: string; Alasan_Terlambat?: string };
      const rawReason = (body.alasanTerlambat ?? body.Alasan_Terlambat ?? '').trim();
      if (!rawReason) {
        res.status(400).json({ error: 'Alasan keterlambatan tidak boleh kosong.' });
        return;
      }

      const alasan = rawReason.slice(0, 300);
      const updated: SheetPresensi = {
        ...existing,
        Alasan_Terlambat: alasan,
      };
      db.Presensi[idx] = updated;

      const plgIdx = db.Pelanggaran.findIndex(
        (plg) => plg.Tanggal === existing.Tanggal && plg.NISN === existing.NISN && plg.Jenis_Pelanggaran === 'Terlambat'
      );
      let updatedPelanggaran: SheetPelanggaran | null = null;
      if (plgIdx >= 0) {
        const baseKet = db.Pelanggaran[plgIdx].Keterangan.replace(/\s*Alasan:\s*.*$/i, '').trim();
        db.Pelanggaran[plgIdx].Keterangan = `${baseKet} Alasan: ${alasan}.`.trim();
        updatedPelanggaran = db.Pelanggaran[plgIdx];
      }

      saveDb(db);
      trackSheetsPush('upsert', 'Presensi', updated);
      if (updatedPelanggaran) {
        trackSheetsPush('upsert', 'Pelanggaran', updatedPelanggaran);
      }
      recordActivity(
        db,
        actorFromReq(req),
        'Presensi',
        'Alasan Keterlambatan',
        `${updated.Nama} (${updated.Tanggal}): "${alasan}".`
      );

      res.json({
        presensi: updated,
        message: `Alasan keterlambatan untuk ${updated.Nama} berhasil disimpan.`,
      });
    }
  );

  // Offline Queue Batch Sync
  app.post('/api/presensi/sync', requireRoles('Siswa', 'Admin'), async (req: AuthenticatedRequest, res) => {
    const { items } = req.body as {
      items?: Array<{
        localId: string;
        type: 'masuk' | 'pulang';
        Tanggal: string;
        Jam: string;
        NISN: string;
        Latitude: number;
        Longitude: number;
        Jarak_Meter: number;
        Foto_Bukti_URL: string;
        Metode: string;
      }>;
    };
    if (!Array.isArray(items) || items.length === 0) {
      res.json({ synced: 0 });
      return;
    }

    const db = getDb();
    const setting = db.Setting_Sekolah;
    let synced = 0;
    const syncedRecords: SheetPresensi[] = [];
    const newPelanggaranRecords: SheetPelanggaran[] = [];

    for (const item of items) {
      const targetNisn = req.authUser!.role === 'Siswa' ? req.authUser!.nisnNip : item.NISN;
      const siswa = db.Siswa.find((s) => s.NISN === targetNisn);
      if (!siswa) continue;
      const jarak = calcHaversineMeters(
        item.Latitude,
        item.Longitude,
        setting.Latitude_Sekolah,
        setting.Longitude_Sekolah
      );
      if (jarak > setting.Radius_Meter) continue;

      const status: AttendanceStatus = item.Jam > setting.Jam_Batas_Terlambat ? 'Terlambat' : 'Hadir';
      const existingIdx = db.Presensi.findIndex((p) => p.Tanggal === item.Tanggal && p.NISN === siswa.NISN && !p.Mata_Pelajaran);
      const record: SheetPresensi = {
        ID: existingIdx >= 0 ? db.Presensi[existingIdx].ID : `PRS-${item.Tanggal}-${siswa.NISN}`,
        Tanggal: item.Tanggal,
        NISN: siswa.NISN,
        Nama: siswa.Nama,
        Kelas: siswa.Kelas,
        Jam_Masuk: item.type === 'masuk' ? item.Jam : existingIdx >= 0 ? db.Presensi[existingIdx].Jam_Masuk : item.Jam,
        Jam_Pulang: item.type === 'pulang' ? item.Jam : existingIdx >= 0 ? db.Presensi[existingIdx].Jam_Pulang : '',
        Status: existingIdx >= 0 ? db.Presensi[existingIdx].Status : status,
        Foto_Bukti_URL: item.Foto_Bukti_URL || '',
        Latitude: item.Latitude,
        Longitude: item.Longitude,
        Jarak_Meter: jarak,
        Metode: `${item.Metode} (Offline Sync)`,
      };
      if (existingIdx >= 0) db.Presensi[existingIdx] = record;
      else db.Presensi.push(record);
      synced += 1;
      syncedRecords.push(record);

      if (
        record.Status === 'Terlambat' &&
        !db.Pelanggaran.some(
          (plg) => plg.Tanggal === item.Tanggal && plg.NISN === siswa.NISN && plg.Jenis_Pelanggaran === 'Terlambat'
        )
      ) {
        const plg: SheetPelanggaran = {
          ID: `PLG-${Date.now()}-${siswa.NISN}`,
          Tanggal: item.Tanggal,
          NISN: siswa.NISN,
          Nama: siswa.Nama,
          Kelas: siswa.Kelas,
          Jenis_Pelanggaran: 'Terlambat',
          Keterangan: `Masuk pukul ${record.Jam_Masuk} (Offline Sync, melewati batas ${setting.Jam_Batas_Terlambat}).`,
          Tindak_Lanjut: 'Notifikasi Orang Tua',
        };
        db.Pelanggaran.push(plg);
        newPelanggaranRecords.push(plg);
      }
    }

    saveDb(db);
    if (syncedRecords.length > 0) {
      for (const rec of syncedRecords) {
        void emitParentNotification(db, {
          nisn: rec.NISN,
          namaSiswa: rec.Nama,
          kelas: rec.Kelas,
          tipe: rec.Jam_Pulang && rec.Jam_Pulang !== '-' ? 'pulang' : 'masuk',
          status: rec.Status,
          jam: rec.Jam_Pulang && rec.Jam_Pulang !== '-' ? rec.Jam_Pulang : rec.Jam_Masuk,
          metode: rec.Metode,
        });
      }
      trackSheetsPush('bulkUpsert', 'Presensi', syncedRecords);
      if (newPelanggaranRecords.length > 0) {
        trackSheetsPush('bulkUpsert', 'Pelanggaran', newPelanggaranRecords);
      }
      recordActivity(
        db,
        actorFromReq(req),
        'Presensi',
        'Sinkronisasi Offline Presensi',
        `${synced} catatan presensi offline disinkronkan ke database.`
      );
    }
    res.json({ synced });
  });

  // IZIN / SAKIT
  app.get('/api/izin', (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const role = req.authUser!.role;
    const nisnNip = req.authUser!.nisnNip;
    let rows = db.Izin;
    if (role === 'Siswa' || role === 'Ortu') {
      rows = rows.filter((r) => r.NISN === nisnNip);
    } else if (role === 'Walas') {
      const kelasWali = getWalasClassForUser(req.authUser!.username, nisnNip);
      rows = rows.filter(
        (r) =>
          (r.Kelas === kelasWali && r.Tipe_Pemohon !== 'Guru') ||
          (r.Tipe_Pemohon === 'Guru' && r.NISN === nisnNip)
      );
    } else if (role === 'Guru_Mapel') {
      rows = rows.filter((r) => r.Tipe_Pemohon === 'Guru' && r.NISN === nisnNip);
    } else if (role === 'WKS') {
      rows = rows.filter(
        (r) => r.Tipe_Pemohon !== 'Guru' || (r.Tipe_Pemohon === 'Guru' && r.NISN === nisnNip)
      );
    }
    res.json(rows.slice().sort((a, b) => b.Tanggal.localeCompare(a.Tanggal)));
  });

  app.post('/api/izin', requireRoles('Siswa', 'Ortu', 'Walas', 'Guru_Mapel', 'WKS', 'Admin'), (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const role = req.authUser!.role;
    const body = req.body as Partial<SheetIzin>;
    const isGuru = role === 'Walas' || role === 'Guru_Mapel' || role === 'WKS';
    const nisnNip = (role === 'Siswa' || role === 'Ortu') ? req.authUser!.nisnNip : body.NISN || req.authUser!.nisnNip;

    let nama = req.authUser!.nama;
    let kelas = body.Kelas || '';
    if (!isGuru) {
      const siswa = db.Siswa.find((s) => s.NISN === nisnNip);
      if (siswa) {
        nama = siswa.Nama;
        kelas = siswa.Kelas;
      }
    }

    const rawAlasan = String(body.Alasan || '').trim();
    const formattedAlasan = role === 'Ortu' && !rawAlasan.includes('[Diajukan Orang Tua]')
      ? `[Diajukan Orang Tua] ${rawAlasan}`
      : rawAlasan;

    const record: SheetIzin = {
      ID: `IZN-${Date.now()}`,
      Tanggal: body.Tanggal || todayISO(),
      NISN: nisnNip,
      Nama: nama,
      Kelas: kelas || 'Guru/Staf',
      Jenis: body.Jenis === 'Sakit' ? 'Sakit' : 'Izin',
      Alasan: formattedAlasan,
      Bukti_Foto_URL: String(body.Bukti_Foto_URL || ''),
      Status_Approve: 'Pending',
      Diapprove_Oleh: '',
      Durasi_Hari: Math.max(1, Math.min(Number(body.Durasi_Hari) || 1, 14)),
      Tipe_Pemohon: isGuru ? 'Guru' : 'Siswa',
    };

    if (!record.Alasan) {
      res.status(400).json({ error: 'Alasan izin/sakit wajib diisi.' });
      return;
    }

    db.Izin.unshift(record);
    saveDb(db);
    trackSheetsPush('upsert', 'Izin', record);
    recordActivity(
      db,
      actorFromReq(req),
      'Izin',
      `Ajukan ${record.Jenis}`,
      `${record.Nama} (${record.Kelas}) · ${record.Tanggal} · ${record.Durasi_Hari} hari${role === 'Ortu' ? ' (oleh Orang Tua)' : ''}.`
    );
    res.status(201).json(record);
  });

  app.patch('/api/izin/:id', requireRoles('Walas', 'WKS', 'Kepsek', 'Admin'), (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const idx = db.Izin.findIndex((i) => i.ID === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Pengajuan izin tidak ditemukan.' });
      return;
    }
    const item = db.Izin[idx];
    const role = req.authUser!.role;

    if (role === 'Walas') {
      const kelasWali = getWalasClassForUser(req.authUser!.username, req.authUser!.nisnNip);
      if (item.Kelas !== kelasWali || item.Tipe_Pemohon === 'Guru') {
        res.status(403).json({ error: 'Wali kelas hanya dapat memproses izin siswa di kelasnya.' });
        return;
      }
    }

    const { statusApprove } = req.body as { statusApprove?: 'Disetujui' | 'Ditolak' };
    if (statusApprove !== 'Disetujui' && statusApprove !== 'Ditolak') {
      res.status(400).json({ error: 'Status persetujuan harus Disetujui atau Ditolak.' });
      return;
    }

    item.Status_Approve = statusApprove;
    item.Diapprove_Oleh = `${req.authUser!.nama} (${role})`;

    const syncedPresensiList: SheetPresensi[] = [];
    if (statusApprove === 'Disetujui' && item.Tipe_Pemohon !== 'Guru') {
      const totalDays = Math.max(1, Math.min(item.Durasi_Hari || 1, 14));
      const parts = String(item.Tanggal || todayISO()).slice(0, 10).split('-').map(Number);
      const baseUtc =
        parts.length === 3 && parts.every(Number.isFinite)
          ? Date.UTC(parts[0], parts[1] - 1, parts[2])
          : Date.now();
      let dayOffset = 0;
      let daysCounted = 0;

      while (daysCounted < totalDays && dayOffset < 30) {
        const cur = new Date(baseUtc + dayOffset * 86_400_000);
        dayOffset++;
        // Skip Sunday
        if (cur.getUTCDay() === 0) continue;

        const curIso = `${cur.getUTCFullYear()}-${String(cur.getUTCMonth() + 1).padStart(2, '0')}-${String(
          cur.getUTCDate()
        ).padStart(2, '0')}`;
        const existingPresensi = db.Presensi.findIndex(
          (p) => p.Tanggal === curIso && p.NISN === item.NISN && !p.Mata_Pelajaran
        );

        const presRecord: SheetPresensi = {
          ID: existingPresensi >= 0 ? db.Presensi[existingPresensi].ID : `PRS-${curIso}-${item.NISN}`,
          Tanggal: curIso,
          NISN: item.NISN,
          Nama: item.Nama,
          Kelas: item.Kelas,
          Jam_Masuk: '-',
          Jam_Pulang: '-',
          Status: item.Jenis,
          Foto_Bukti_URL: item.Bukti_Foto_URL,
          Latitude: db.Setting_Sekolah.Latitude_Sekolah,
          Longitude: db.Setting_Sekolah.Longitude_Sekolah,
          Jarak_Meter: 0,
          Metode: `Approval ${role}`,
        };

        if (existingPresensi >= 0) {
          db.Presensi[existingPresensi] = presRecord;
        } else {
          db.Presensi.push(presRecord);
        }
        syncedPresensiList.push(presRecord);
        daysCounted++;
      }
    }

    saveDb(db);

    // Sync updated Izin and batch Presensi to Google Spreadsheet via queue
    trackSheetsPush('upsert', 'Izin', item);
    if (syncedPresensiList.length > 0) {
      trackSheetsPush('bulkUpsert', 'Presensi', syncedPresensiList);
    }

    // Push app notification + optional Fonnte WA when student leave is processed
    if (item.Tipe_Pemohon !== 'Guru') {
      void emitParentNotification(db, {
        nisn: item.NISN,
        namaSiswa: item.Nama,
        kelas: item.Kelas,
        tipe: 'izin',
        status: `${item.Jenis} ${statusApprove}`,
        jam: nowTimeHHMM(),
        metode: `Verifikasi ${role}`,
        extraDetail: `${item.Durasi_Hari} hari mulai ${item.Tanggal}`,
      });
      const siswa = db.Siswa.find((s) => s.NISN === item.NISN);
      const fonnteToken = getFonnteToken();
      if (db.Setting_Sekolah.Auto_WA_Presensi_Ortu === true && fonnteToken && siswa?.No_HP_Ortu) {
        const message = [
          'STAR - Notifikasi Status Izin/Sakit Siswa',
          `Halo Bapak/Ibu Orang Tua dari ${item.Nama} (${item.Kelas}),`,
          `Pengajuan ${item.Jenis} untuk ananda (${item.Durasi_Hari} hari, mulai ${item.Tanggal}) telah *${statusApprove.toUpperCase()}* oleh ${item.Diapprove_Oleh}.`,
          statusApprove === 'Disetujui'
            ? 'Catatan presensi harian ananda telah otomatis diperbarui di sistem STAR & Google Sheets.'
            : 'Mohon hubungi pihak sekolah/Wali Kelas jika terdapat pertanyaan atau berkas susulan.',
          'Kedisiplinan yang Terdata dengan Presisi.',
          'Terima kasih - STAR Tarakanita',
        ].join('\n');

        void dispatchFonnteWhatsApp({
          token: fonnteToken,
          targetHp: siswa.No_HP_Ortu,
          namaPenerima: `Orang Tua ${item.Nama}`,
          jenis: `Izin_${statusApprove}`,
          message,
        }).then((waLog) => {
          const latest = getDb();
          latest.WhatsAppLogs.unshift(waLog);
          saveDb(latest);
          if (latest.Setting_Sekolah.Apps_Script_URL) {
            trackSheetsPush('upsert', 'Log_WA', waLog);
          }
        }).catch(() => {});
      }
    }

    recordActivity(
      db,
      actorFromReq(req),
      'Izin',
      `Persetujuan Izin (${statusApprove})`,
      `${item.Nama} (${item.Jenis}, ${item.Tanggal}) -> ${statusApprove} oleh ${item.Diapprove_Oleh}.`
    );
    res.json(item);
  });

  // PELANGGARAN
  app.get('/api/pelanggaran', requireRoles('Admin', 'Kepsek', 'WKS', 'Walas'), (req: AuthenticatedRequest, res) => {
    const db = getDb();
    let rows = db.Pelanggaran;
    if (req.authUser!.role === 'Walas') {
      const kelasWali = getWalasClassForUser(req.authUser!.username, req.authUser!.nisnNip);
      rows = rows.filter((p) => p.Kelas === kelasWali);
    }
    res.json(rows.slice().sort((a, b) => b.Tanggal.localeCompare(a.Tanggal)));
  });

  app.post('/api/pelanggaran', requireRoles('Admin', 'WKS', 'Kepsek'), (req: AuthenticatedRequest, res) => {
    const body = req.body as Partial<SheetPelanggaran>;
    if (!body.NISN || !body.Jenis_Pelanggaran) {
      res.status(400).json({ error: 'NISN dan Jenis_Pelanggaran wajib diisi.' });
      return;
    }
    const db = getDb();
    const siswa = db.Siswa.find((s) => s.NISN === body.NISN);
    const record: SheetPelanggaran = {
      ID: `PLG-${Date.now()}`,
      Tanggal: body.Tanggal || todayISO(),
      NISN: body.NISN,
      Nama: siswa?.Nama || body.Nama || '',
      Kelas: siswa?.Kelas || body.Kelas || '',
      Jenis_Pelanggaran: body.Jenis_Pelanggaran,
      Keterangan: body.Keterangan || '',
      Tindak_Lanjut: body.Tindak_Lanjut || 'Pembinaan',
    };
    db.Pelanggaran.unshift(record);
    saveDb(db);
    trackSheetsPush('upsert', 'Pelanggaran', record);
    recordActivity(
      db,
      actorFromReq(req),
      'Pelanggaran',
      `Catat Pelanggaran (${record.Jenis_Pelanggaran})`,
      `${record.Nama} (${record.NISN}) · ${record.Tindak_Lanjut}.`
    );
    res.status(201).json(record);
  });

  app.patch('/api/pelanggaran/:id', requireRoles('Admin', 'WKS', 'Kepsek'), (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const idx = db.Pelanggaran.findIndex((p) => p.ID === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Data pelanggaran tidak ditemukan.' });
      return;
    }
    const { Tindak_Lanjut, Keterangan } = req.body as { Tindak_Lanjut?: string; Keterangan?: string };
    if (Tindak_Lanjut !== undefined) db.Pelanggaran[idx].Tindak_Lanjut = Tindak_Lanjut;
    if (Keterangan !== undefined) db.Pelanggaran[idx].Keterangan = Keterangan;
    saveDb(db);
    trackSheetsPush('upsert', 'Pelanggaran', db.Pelanggaran[idx]);
    recordActivity(
      db,
      actorFromReq(req),
      'Pelanggaran',
      'Update Pelanggaran',
      `${db.Pelanggaran[idx].Nama} (${db.Pelanggaran[idx].Jenis_Pelanggaran}) -> ${db.Pelanggaran[idx].Tindak_Lanjut}.`
    );
    res.json(db.Pelanggaran[idx]);
  });

  // SETTINGS & ROLE PERMISSIONS (Spreadsheet & Apps Script URLs restricted to Admin only)
  app.get('/api/settings', (req: AuthenticatedRequest, res) => {
    const role = req.authUser?.role || 'Siswa';
    res.json(sanitizeSettingsForRole(getDb().Setting_Sekolah, role));
  });

  app.put('/api/settings', requireRoles('Admin'), async (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const body = req.body as Partial<typeof db.Setting_Sekolah> & {
      Fonnte_Token?: string;
      Clear_Fonnte_Token?: boolean;
      Admin_Passcode?: string;
      Clear_Admin_Passcode?: boolean;
      Reset_Admin_Passcode_Default?: boolean;
      Jwt_Secret?: string;
      Reset_Jwt_Default?: boolean;
    };

    if (body.Clear_Fonnte_Token) {
      setFonnteToken('');
    } else if (typeof body.Fonnte_Token === 'string' && body.Fonnte_Token.trim() !== '') {
      setFonnteToken(body.Fonnte_Token.trim());
    }

    if (body.Reset_Admin_Passcode_Default) {
      resetAdminPasscodeDefault();
    } else if (body.Clear_Admin_Passcode) {
      setAdminPasscode('');
    } else if (typeof body.Admin_Passcode === 'string' && body.Admin_Passcode.trim() !== '') {
      if (body.Admin_Passcode.trim().length < 6) {
        res.status(400).json({ error: 'Admin Passcode minimal 6 karakter.' });
        return;
      }
      setAdminPasscode(body.Admin_Passcode.trim());
    }

    if (body.Reset_Jwt_Default) {
      setJwtSecret('');
    } else if (typeof body.Jwt_Secret === 'string' && body.Jwt_Secret.trim() !== '') {
      if (body.Jwt_Secret.trim().length < 16) {
        res.status(400).json({ error: 'JWT Secret kustom minimal 16 karakter.' });
        return;
      }
      setJwtSecret(body.Jwt_Secret.trim());
    }

    const kepsekImgCheck = sanitizeSignatureImageUrl(body.TTD_Kepsek_Image_URL);
    if (!kepsekImgCheck.ok) {
      res.status(400).json({ error: `TTD Kepala Sekolah: ${kepsekImgCheck.error}` });
      return;
    }
    const wksImgCheck = sanitizeSignatureImageUrl(body.TTD_WKS_Image_URL);
    if (!wksImgCheck.ok) {
      res.status(400).json({ error: `TTD WKS: ${wksImgCheck.error}` });
      return;
    }

    const nextKepsekImg =
      body.TTD_Kepsek_Image_URL !== undefined
        ? kepsekImgCheck.value
        : db.Setting_Sekolah.TTD_Kepsek_Image_URL || '';
    const nextKepsekMode = sanitizeSignatureMode(
      body.TTD_Kepsek_Mode ?? db.Setting_Sekolah.TTD_Kepsek_Mode,
      Boolean(nextKepsekImg)
    );
    const nextWksImg =
      body.TTD_WKS_Image_URL !== undefined
        ? wksImgCheck.value
        : db.Setting_Sekolah.TTD_WKS_Image_URL || '';
    const nextWksMode = sanitizeSignatureMode(
      body.TTD_WKS_Mode ?? db.Setting_Sekolah.TTD_WKS_Mode,
      Boolean(nextWksImg)
    );

    let nextSpreadsheetUrl = db.Setting_Sekolah.Spreadsheet_URL || '';
    if (body.Spreadsheet_URL !== undefined) {
      const rawSheet = String(body.Spreadsheet_URL || '').trim();
      if (!rawSheet) {
        nextSpreadsheetUrl = '';
      } else {
        const checkSheet = await resolveSafeRemoteUrl(rawSheet, 'spreadsheet');
        if (!checkSheet.ok || !checkSheet.resolvedUrl) {
          res.status(400).json({ error: checkSheet.error || 'Link Google Spreadsheet tidak valid.' });
          return;
        }
        nextSpreadsheetUrl = checkSheet.resolvedUrl;
      }
    }

    let nextAppsScriptUrl = db.Setting_Sekolah.Apps_Script_URL || '';
    if (body.Apps_Script_URL !== undefined) {
      const rawScript = String(body.Apps_Script_URL || '').trim();
      if (!rawScript) {
        nextAppsScriptUrl = '';
      } else {
        const checkScript = await resolveSafeRemoteUrl(rawScript, 'appsScript');
        if (!checkScript.ok || !checkScript.resolvedUrl) {
          res.status(400).json({ error: checkScript.error || 'URL Google Apps Script tidak valid.' });
          return;
        }
        nextAppsScriptUrl = checkScript.resolvedUrl;
      }
    }

    db.Setting_Sekolah = {
      ...db.Setting_Sekolah,
      Nama_Sekolah: body.Nama_Sekolah ?? db.Setting_Sekolah.Nama_Sekolah,
      Tahun_Ajaran:
        typeof body.Tahun_Ajaran === 'string' && body.Tahun_Ajaran.trim()
          ? body.Tahun_Ajaran.trim()
          : db.Setting_Sekolah.Tahun_Ajaran,
      Semester:
        body.Semester === 'Gasal' || body.Semester === 'Genap'
          ? body.Semester
          : db.Setting_Sekolah.Semester,
      Spreadsheet_URL: nextSpreadsheetUrl,
      Apps_Script_URL: nextAppsScriptUrl,
      Latitude_Sekolah:
        typeof body.Latitude_Sekolah === 'number'
          ? body.Latitude_Sekolah
          : db.Setting_Sekolah.Latitude_Sekolah,
      Longitude_Sekolah:
        typeof body.Longitude_Sekolah === 'number'
          ? body.Longitude_Sekolah
          : db.Setting_Sekolah.Longitude_Sekolah,
      Radius_Meter:
        typeof body.Radius_Meter === 'number' && body.Radius_Meter >= 20
          ? body.Radius_Meter
          : db.Setting_Sekolah.Radius_Meter,
      Jam_Batas_Terlambat: body.Jam_Batas_Terlambat ?? db.Setting_Sekolah.Jam_Batas_Terlambat,
      Jam_Pulang_Min: body.Jam_Pulang_Min ?? db.Setting_Sekolah.Jam_Pulang_Min,
      Logo_Sekolah_URL:
        body.Logo_Sekolah_URL !== undefined ? body.Logo_Sekolah_URL.trim() : db.Setting_Sekolah.Logo_Sekolah_URL,
      Banner_Sekolah_URL:
        body.Banner_Sekolah_URL !== undefined ? body.Banner_Sekolah_URL.trim() : db.Setting_Sekolah.Banner_Sekolah_URL,
      Nama_Kepsek: body.Nama_Kepsek ?? db.Setting_Sekolah.Nama_Kepsek,
      NIP_Kepsek: body.NIP_Kepsek ?? db.Setting_Sekolah.NIP_Kepsek,
      TTD_Kepsek_Mode: nextKepsekMode,
      TTD_Kepsek_Image_URL: nextKepsekImg,
      Nama_WKS: body.Nama_WKS ?? db.Setting_Sekolah.Nama_WKS,
      NIP_WKS: body.NIP_WKS ?? db.Setting_Sekolah.NIP_WKS,
      TTD_WKS_Mode: nextWksMode,
      TTD_WKS_Image_URL: nextWksImg,
      TTD_Barcode_Aktif:
        typeof body.TTD_Barcode_Aktif === 'boolean'
          ? body.TTD_Barcode_Aktif
          : db.Setting_Sekolah.TTD_Barcode_Aktif,
      Alamat_Sekolah: body.Alamat_Sekolah ?? db.Setting_Sekolah.Alamat_Sekolah,
      Auto_Sync_Interval_Min:
        typeof body.Auto_Sync_Interval_Min === 'number' && body.Auto_Sync_Interval_Min >= 0
          ? body.Auto_Sync_Interval_Min
          : db.Setting_Sekolah.Auto_Sync_Interval_Min,
      Auto_WA_Presensi_Ortu:
        typeof body.Auto_WA_Presensi_Ortu === 'boolean'
          ? body.Auto_WA_Presensi_Ortu
          : Boolean(db.Setting_Sekolah.Auto_WA_Presensi_Ortu),
      Fonnte_Configured: Boolean(getFonnteToken()),
      Admin_Passcode_Configured: hasAdminPasscode(),
      Admin_Passcode_Mode: getAdminPasscodeMode(),
      Jwt_Configured: true,
      Jwt_Mode: getJwtSecretMode(),
    };

    // Sinkronkan TTD Kepsek & WKS kembali ke record Guru terkait bila ada
    let guruSyncedFromSettings = false;
    const kepsekIdx = db.Guru.findIndex((g) => g.Role_Guru === 'Kepsek');
    if (kepsekIdx >= 0) {
      db.Guru[kepsekIdx].TTD_Mode = nextKepsekMode;
      db.Guru[kepsekIdx].TTD_Image_URL = nextKepsekImg;
      guruSyncedFromSettings = true;
    }
    const wksIdx = db.Guru.findIndex((g) => g.Role_Guru === 'WKS');
    if (wksIdx >= 0) {
      db.Guru[wksIdx].TTD_Mode = nextWksMode;
      db.Guru[wksIdx].TTD_Image_URL = nextWksImg;
      guruSyncedFromSettings = true;
    }

    saveDb(db);
    broadcastDbStatus();
    if (db.Setting_Sekolah.Apps_Script_URL) {
      trackSheetsPush('syncAll', 'ALL', {
        Setting_Sekolah: getSettingSekolahForSheetsSync(),
        ...(guruSyncedFromSettings ? { Guru: db.Guru } : {}),
      });
    }
    recordActivity(
      db,
      actorFromReq(req),
      'Pengaturan',
      'Update Pengaturan Sekolah',
      `Memperbarui pengaturan ${db.Setting_Sekolah.Nama_Sekolah} (TP ${db.Setting_Sekolah.Tahun_Ajaran} Semester ${db.Setting_Sekolah.Semester}).`
    );
    res.json(sanitizeSettingsForRole(getDb().Setting_Sekolah, 'Admin'));
  });

  // ACADEMIC YEARS & SEMESTERS (Separated local DB + separated Google Sheets per academic year & semester)
  app.get('/api/academic-years', (_req, res) => {
    const list = listAvailableAcademicYears();
    const current = getDb();
    res.json({
      active: {
        tahunAjaran: current.Setting_Sekolah.Tahun_Ajaran,
        semester: current.Setting_Sekolah.Semester,
        periodKey: getPeriodKey(current.Setting_Sekolah.Tahun_Ajaran, current.Setting_Sekolah.Semester),
      },
      list,
    });
  });

  app.post('/api/academic-years/switch', requireRoles('Admin'), (req: AuthenticatedRequest, res) => {
    const { tahunAjaran, semester } = req.body as { tahunAjaran?: string; semester?: 'Gasal' | 'Genap' };
    if (!tahunAjaran || !semester || (semester !== 'Gasal' && semester !== 'Genap')) {
      res.status(400).json({ error: 'Tahun ajaran dan semester (Gasal/Genap) wajib diisi dengan benar.' });
      return;
    }
    clearSheetsRetryTimer();
    needsFullReconcileAfterFailure = false;
    lastPullSuccessAt = 0;
    const db = switchAcademicYearAndSemester(tahunAjaran.trim(), semester);
    const periodKey = getPeriodKey(db.Setting_Sekolah.Tahun_Ajaran, db.Setting_Sekolah.Semester);
    broadcastDbStatus();
    recordActivity(
      db,
      actorFromReq(req),
      'Pengaturan',
      'Switch Tahun Ajaran',
      `Berpindah ke Tahun Ajaran ${tahunAjaran} Semester ${semester} (Sheet: *_${periodKey}, Admin tetap aktif).`
    );
    res.json({
      ok: true,
      message: `Berhasil berpindah ke Tahun Ajaran ${tahunAjaran} Semester ${semester}. Akun Admin tetap aktif dan sheet Google Spreadsheet dipisahkan (*_${periodKey}).`,
      active: {
        tahunAjaran: db.Setting_Sekolah.Tahun_Ajaran,
        semester: db.Setting_Sekolah.Semester,
        periodKey,
      },
      settings: sanitizeSettingsForRole(db.Setting_Sekolah, req.authUser?.role || 'Admin'),
    });
  });

  app.post('/api/academic-years/create', requireRoles('Admin'), (req: AuthenticatedRequest, res) => {
    const { tahunAjaran, semester, cloneFromCurrent } = req.body as {
      tahunAjaran?: string;
      semester?: 'Gasal' | 'Genap';
      cloneFromCurrent?: boolean;
    };
    if (!tahunAjaran || !semester || (semester !== 'Gasal' && semester !== 'Genap')) {
      res.status(400).json({ error: 'Tahun ajaran baru dan semester (Gasal/Genap) wajib diisi.' });
      return;
    }
    clearSheetsRetryTimer();
    needsFullReconcileAfterFailure = false;
    lastPullSuccessAt = 0;
    const db = createAcademicYearAndSemester(tahunAjaran.trim(), semester, cloneFromCurrent !== false);
    const periodKey = getPeriodKey(db.Setting_Sekolah.Tahun_Ajaran, db.Setting_Sekolah.Semester);
    broadcastDbStatus();
    if (db.Setting_Sekolah.Apps_Script_URL) {
      trackSheetsPush('ensureAndSyncAll', 'ALL', buildFullSheetsPayload(db));
    }
    recordActivity(
      db,
      actorFromReq(req),
      'Pengaturan',
      'Buat Tahun Ajaran Baru',
      `Membuat dan mengaktifkan database & 13 sheet terpisah Tahun Ajaran ${tahunAjaran} Semester ${semester} (*_${periodKey}). Akun Admin tetap dipertahankan.`
    );
    res.json({
      ok: true,
      message: `Tahun Ajaran ${tahunAjaran} Semester ${semester} berhasil dibuat dengan sheet terpisah (*_${periodKey}) dan akun Admin tetap aktif.`,
      active: {
        tahunAjaran: db.Setting_Sekolah.Tahun_Ajaran,
        semester: db.Setting_Sekolah.Semester,
        periodKey,
      },
      list: listAvailableAcademicYears(),
      settings: sanitizeSettingsForRole(db.Setting_Sekolah, req.authUser?.role || 'Admin'),
    });
  });

  app.get('/api/role-permissions', (_req, res) => {
    res.json(getDb().Setting_Sekolah.Role_Permissions);
  });

  app.put('/api/role-permissions', requireRoles('Admin'), (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const { permissions } = req.body as { permissions?: Partial<Record<UserRole, PermissionKey[]>> };
    if (!permissions || typeof permissions !== 'object') {
      res.status(400).json({ error: 'Format permissions tidak valid.' });
      return;
    }
    const updated = { ...db.Setting_Sekolah.Role_Permissions };
    for (const r of VALID_ROLES) {
      if (Array.isArray(permissions[r])) {
        updated[r] = permissions[r] as PermissionKey[];
      }
    }
    // Admin always retains manage_users & manage_settings safety lock
    if (!updated.Admin.includes('manage_users')) updated.Admin.push('manage_users');
    if (!updated.Admin.includes('manage_settings')) updated.Admin.push('manage_settings');
    db.Setting_Sekolah.Role_Permissions = updated;
    saveDb(db);
    broadcastDbStatus();
    if (db.Setting_Sekolah.Apps_Script_URL) {
      trackSheetsPush('syncAll', 'ALL', { Setting_Sekolah: getSettingSekolahForSheetsSync() });
    }
    recordActivity(
      db,
      actorFromReq(req),
      'Pengaturan',
      'Update Hak Akses Role',
      'Memperbarui matriks izin fitur antar peran pengguna.'
    );
    res.json(updated);
  });

  // WHATSAPP FONNTE PROXY & LOGS
  app.get('/api/notifications/logs', (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const role = req.authUser!.role;
    if (role === 'Siswa' || role === 'Ortu') {
      const siswa = db.Siswa.find((s) => s.NISN === req.authUser!.nisnNip);
      const hp = siswa?.No_HP_Ortu || '';
      res.json(db.WhatsAppLogs.filter((l) => l.Target_HP === hp || l.Nama_Penerima.includes(siswa?.Nama || '___')));
      return;
    }
    res.json(db.WhatsAppLogs.slice(0, 100));
  });

  app.post('/api/notifications/whatsapp', requireRoles('Admin', 'WKS', 'Walas', 'Kepsek'), async (req: AuthenticatedRequest, res) => {
    const { targetHp, namaPenerima, jenis, message, nisn, mode, senderWa } = req.body as {
      targetHp?: string;
      namaPenerima?: string;
      jenis?: string;
      message?: string;
      nisn?: string;
      mode?: 'teguran_terlambat' | 'custom';
      senderWa?: string;
    };

    const db = getDb();
    let finalTarget = targetHp || '';
    let finalName = namaPenerima || 'Penerima';
    let finalMessage = message || '';

    if (nisn) {
      const siswa = db.Siswa.find((s) => s.NISN === nisn);
      if (!siswa) {
        res.status(404).json({ error: 'Siswa tidak ditemukan.' });
        return;
      }
      if (req.authUser!.role === 'Walas') {
        const kelasWali = getWalasClassForUser(req.authUser!.username, req.authUser!.nisnNip);
        if (kelasWali && siswa.Kelas !== kelasWali) {
          res.status(403).json({ error: 'Wali Kelas hanya dapat mengirim WA kepada orang tua siswa di kelas perwaliannya.' });
          return;
        }
      }
      if (!finalTarget) finalTarget = siswa.No_HP_Ortu;
      if (!namaPenerima) finalName = `Orang Tua ${siswa.Nama}`;
      if (mode === 'teguran_terlambat') {
        const lateCount = db.Presensi.filter((p) => p.NISN === nisn && p.Status === 'Terlambat').length;
        finalTarget = siswa.No_HP_Ortu;
        finalName = `Orang Tua ${siswa.Nama}`;
        finalMessage = formatTeguranTerlambatMessage({
          namaSiswa: siswa.Nama,
          kelas: siswa.Kelas,
          jumlahTerlambat: lateCount || 3,
        });
      }
    }

    if (!finalTarget || !finalMessage) {
      res.status(400).json({ error: 'Nomor WhatsApp tujuan dan isi pesan wajib diisi.' });
      return;
    }

    const log = await dispatchFonnteWhatsApp({
      token: getFonnteToken(),
      targetHp: finalTarget,
      namaPenerima: finalName,
      jenis: jenis || 'Notifikasi STAR',
      message: finalMessage,
    });
    db.WhatsAppLogs.unshift(log);
    saveDb(db);
    trackSheetsPush('upsert', 'Log_WA', log);
    recordActivity(
      db,
      actorFromReq(req),
      'WhatsApp',
      'Kirim Notifikasi WhatsApp',
      `${log.Jenis} ke ${log.Nama_Penerima}${senderWa ? ` (Pengirim WA: ${senderWa})` : ''} (${log.Status}).`
    );
    res.json(log);
  });

  app.post(
    '/api/notifications/whatsapp/bulk',
    requireRoles('Admin', 'WKS', 'Walas', 'Kepsek'),
    async (req: AuthenticatedRequest, res) => {
      const { items, senderWa, batchTitle } = req.body as {
        items?: Array<{
          targetHp: string;
          namaPenerima: string;
          jenis: string;
          message: string;
          nisn?: string;
        }>;
        senderWa?: string;
        batchTitle?: string;
      };

      if (!Array.isArray(items) || items.length === 0) {
        res.status(400).json({ error: 'Daftar penerima WhatsApp kosong.' });
        return;
      }

      const db = getDb();
      const fonnteToken = getFonnteToken();
      const results: WhatsAppLog[] = [];
      let successCount = 0;
      let failCount = 0;
      let simCount = 0;

      for (const item of items) {
        if (!item.targetHp || !item.message) continue;

        if (req.authUser!.role === 'Walas' && item.nisn) {
          const s = db.Siswa.find((x) => x.NISN === item.nisn);
          const kelasWali = getWalasClassForUser(req.authUser!.username, req.authUser!.nisnNip);
          if (kelasWali && s && s.Kelas !== kelasWali) {
            continue;
          }
        }

        const log = await dispatchFonnteWhatsApp({
          token: fonnteToken,
          targetHp: item.targetHp,
          namaPenerima: item.namaPenerima,
          jenis: item.jenis || 'Notifikasi STAR Massal',
          message: item.message,
        });

        results.push(log);
        db.WhatsAppLogs.unshift(log);

        if (log.Status === 'Terkirim') successCount++;
        else if (log.Status === 'Simulasi') simCount++;
        else failCount++;

        if (fonnteToken) {
          await new Promise((r) => setTimeout(r, 120));
        }
      }

      saveDb(db);

      if (results.length > 0) {
        for (let i = 0; i < results.length; i += 50) {
          trackSheetsPush('bulkUpsert', 'Log_WA', results.slice(i, i + 50));
        }
      }

      recordActivity(
        db,
        actorFromReq(req),
        'WhatsApp',
        'Kirim WhatsApp Massal',
        `${batchTitle || 'Kirim Sekaligus'}: ${results.length} pesan (${successCount} terkirim, ${simCount} simulasi, ${failCount} gagal)${senderWa ? ` oleh WA ${senderWa}` : ''}.`
      );

      res.json({
        total: results.length,
        successCount,
        simCount,
        failCount,
        logs: results,
      });
    }
  );

  // NOTIFIKASI APLIKASI HP ORANG TUA (SSE + WEB PUSH PWA)
  app.get('/api/parent-notifications', requireRoles('Ortu', 'Siswa', 'Admin'), (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const role = req.authUser!.role;
    const targetNisn =
      role === 'Admin' && typeof req.query.nisn === 'string' && req.query.nisn.trim()
        ? req.query.nisn.trim()
        : req.authUser!.nisnNip;
    const allItems = (db.ParentNotifications || []).filter((n) =>
      role === 'Admin' && !req.query.nisn ? true : n.NISN === targetNisn
    );
    const unreadCount = allItems.filter((n) => !n.Read).length;
    res.json({ items: allItems.slice(0, 100), unreadCount });
  });

  app.post('/api/parent-notifications/read', requireRoles('Ortu', 'Siswa'), (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const nisn = req.authUser!.nisnNip;
    const { id, all } = (req.body || {}) as { id?: string; all?: boolean };
    let updated = 0;
    for (const item of db.ParentNotifications || []) {
      if (item.NISN !== nisn) continue;
      if (all || (id && item.ID === id)) {
        if (!item.Read) {
          item.Read = true;
          updated += 1;
        }
      }
    }
    if (updated > 0) saveDb(db);
    const unreadCount = (db.ParentNotifications || []).filter((n) => n.NISN === nisn && !n.Read).length;
    res.json({ updated, unreadCount });
  });

  app.get('/api/parent-notifications/stream', requireRoles('Ortu', 'Siswa'), (req: AuthenticatedRequest, res) => {
    const nisn = req.authUser!.nisnNip;
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    res.write(': connected\n\n');

    const cleanup = registerParentSseClient(nisn, res);
    const heartbeat = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        // handled by close listener
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(heartbeat);
      cleanup();
    });
  });

  app.get('/api/parent-notifications/vapid-public-key', requireRoles('Ortu', 'Siswa'), (_req, res) => {
    res.json({ publicKey: getOrCreateVapidKeys().publicKey });
  });

  app.post('/api/parent-notifications/subscribe', requireRoles('Ortu', 'Siswa'), (req: AuthenticatedRequest, res) => {
    const body = (req.body || {}) as {
      subscription?: {
        endpoint?: string;
        keys?: { p256dh?: string; auth?: string };
      };
    };
    const sub = body.subscription;
    const endpoint = String(sub?.endpoint || '').trim();
    const p256dh = String(sub?.keys?.p256dh || '').trim();
    const authKey = String(sub?.keys?.auth || '').trim();

    const isSafeEndpoint =
      endpoint.startsWith('https://') || endpoint.startsWith('http://localhost');
    if (!isSafeEndpoint || !p256dh || !authKey) {
      res.status(400).json({ error: 'Data langganan push notification tidak valid.' });
      return;
    }

    const db = getDb();
    db.PushSubscriptions = db.PushSubscriptions || [];
    const existingIdx = db.PushSubscriptions.findIndex(
      (s) => s.endpoint === endpoint && s.nisn === req.authUser!.nisnNip
    );
    const record: PushSubscriptionRecord = {
      id: existingIdx >= 0 ? db.PushSubscriptions[existingIdx].id : `PSUB-${Date.now()}`,
      username: req.authUser!.username,
      nisn: req.authUser!.nisnNip,
      endpoint,
      keys: { p256dh, auth: authKey },
      userAgent: String(req.headers['user-agent'] || '').slice(0, 180),
      createdAt: new Date().toISOString(),
    };
    if (existingIdx >= 0) {
      db.PushSubscriptions[existingIdx] = record;
    } else {
      db.PushSubscriptions.push(record);
    }
    saveDb(db);
    res.json({ subscribed: true, id: record.id });
  });

  app.delete('/api/parent-notifications/subscribe', requireRoles('Ortu', 'Siswa'), (req: AuthenticatedRequest, res) => {
    const endpoint = String((req.body as { endpoint?: string })?.endpoint || '').trim();
    const db = getDb();
    const before = (db.PushSubscriptions || []).length;
    db.PushSubscriptions = (db.PushSubscriptions || []).filter((s) => {
      if (s.nisn !== req.authUser!.nisnNip) return true;
      if (!endpoint) return false;
      return s.endpoint !== endpoint;
    });
    if (db.PushSubscriptions.length !== before) saveDb(db);
    res.json({ unsubscribed: true });
  });

  app.post('/api/parent-notifications/test', requireRoles('Ortu', 'Siswa'), async (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const nisn = req.authUser!.nisnNip;
    const siswa = db.Siswa.find((s) => s.NISN === nisn);
    const notif = await emitParentNotification(db, {
      nisn,
      namaSiswa: siswa?.Nama || req.authUser!.nama || 'Ananda',
      kelas: siswa?.Kelas || '-',
      tipe: 'masuk',
      status: 'Hadir',
      jam: nowTimeHHMM(),
      metode: 'Uji Notifikasi HP Orang Tua',
    });
    res.json({ ok: true, notification: notif });
  });

  // LOG AKTIVITAS APLIKASI (AUDIT TRAIL)
  app.get('/api/activity-logs', requireRoles('Admin', 'Kepsek', 'WKS'), (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const { kategori, q, limit } = req.query as {
      kategori?: string;
      q?: string;
      limit?: string;
    };
    let rows = db.ActivityLogs || [];
    if (kategori && kategori !== 'ALL') {
      rows = rows.filter((r) => r.Kategori === kategori);
    }
    if (q && q.trim()) {
      const needle = q.trim().toLowerCase();
      rows = rows.filter(
        (r) =>
          r.Nama.toLowerCase().includes(needle) ||
          r.Username.toLowerCase().includes(needle) ||
          r.Aksi.toLowerCase().includes(needle) ||
          r.Detail.toLowerCase().includes(needle)
      );
    }
    const maxItems = Math.min(Math.max(Number(limit) || 200, 1), 500);
    res.json(rows.slice(0, maxItems));
  });

  app.delete('/api/activity-logs', requireRoles('Admin'), (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const clearedCount = Array.isArray(db.ActivityLogs) ? db.ActivityLogs.length : 0;
    db.ActivityLogs = [];
    saveDb(db);
    if (db.Setting_Sekolah.Apps_Script_URL) {
      // syncAll with Log_Aktivitas: [] works across v1.2.7–v1.3.0 Apps Script deployments
      trackSheetsPush('syncAll', 'ALL', { Log_Aktivitas: [] });
    }
    res.json({
      cleared: clearedCount,
      message: `${clearedCount} log aktivitas berhasil dibersihkan dari database lokal dan Google Spreadsheet.`,
      settings: sanitizeSettingsForRole(getDb().Setting_Sekolah, req.authUser?.role || 'Admin'),
    });
  });

  // 08:00 ALPA AUTO-CHECK & WA ALERT
  app.post('/api/cron/check-alpa', requireRoles('Admin', 'WKS'), async (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const today = todayISO();
    const markedSet = new Set(db.Presensi.filter((p) => p.Tanggal === today).map((p) => p.NISN));
    const unmarked = db.Siswa.filter((s) => !markedSet.has(s.NISN));

    const logs = [];
    const createdPresensi: SheetPresensi[] = [];
    const createdPelanggaran: SheetPelanggaran[] = [];
    for (const siswa of unmarked) {
      const record: SheetPresensi = {
        ID: `PRS-${today}-${siswa.NISN}`,
        Tanggal: today,
        NISN: siswa.NISN,
        Nama: siswa.Nama,
        Kelas: siswa.Kelas,
        Jam_Masuk: '-',
        Jam_Pulang: '-',
        Status: 'Alpa',
        Foto_Bukti_URL: '',
        Latitude: db.Setting_Sekolah.Latitude_Sekolah,
        Longitude: db.Setting_Sekolah.Longitude_Sekolah,
        Jarak_Meter: 0,
        Metode: 'Auto Check 08:00',
      };
      db.Presensi.push(record);
      createdPresensi.push(record);

      const pelanggaran: SheetPelanggaran = {
        ID: `PLG-${Date.now()}-${siswa.NISN}`,
        Tanggal: today,
        NISN: siswa.NISN,
        Nama: siswa.Nama,
        Kelas: siswa.Kelas,
        Jenis_Pelanggaran: 'Alpa',
        Keterangan: 'Belum tercatat hadir melewati pukul 08:00.',
        Tindak_Lanjut: 'WA Otomatis ke Orang Tua',
      };
      db.Pelanggaran.unshift(pelanggaran);
      createdPelanggaran.push(pelanggaran);

      void emitParentNotification(db, {
        nisn: siswa.NISN,
        namaSiswa: siswa.Nama,
        kelas: siswa.Kelas,
        tipe: 'alpa',
        status: 'Alpa',
        jam: nowTimeHHMM(),
        metode: 'Auto Check 08:00',
      });

      if (db.Setting_Sekolah.Auto_WA_Presensi_Ortu === true && siswa.No_HP_Ortu) {
        const waLog = await dispatchFonnteWhatsApp({
          token: getFonnteToken(),
          targetHp: siswa.No_HP_Ortu,
          namaPenerima: `Orang Tua ${siswa.Nama}`,
          jenis: 'Peringatan Alpa 08:00',
          message: formatAlpaMessage(siswa.Nama),
        });
        db.WhatsAppLogs.unshift(waLog);
        logs.push(waLog);
      }
    }

    saveDb(db);
    if (db.Setting_Sekolah.Apps_Script_URL) {
      if (createdPresensi.length > 0) {
        trackSheetsPush('bulkUpsert', 'Presensi', createdPresensi);
      }
      if (createdPelanggaran.length > 0) {
        trackSheetsPush('bulkUpsert', 'Pelanggaran', createdPelanggaran);
      }
      if (logs.length > 0) {
        trackSheetsPush('bulkUpsert', 'Log_WA', logs);
      }
    }
    recordActivity(
      db,
      actorFromReq(req),
      'Presensi',
      'Cek Alpa Otomatis',
      `${unmarked.length} siswa ditandai Alpa pada ${today}, ${logs.length} notifikasi WA dibuat.`
    );
    res.json({
      tanggal: today,
      alpaCount: unmarked.length,
      notificationsSent: logs.length,
    });
  });

  // GOOGLE SHEETS FULL SYNC & BACKUP
  async function performFullPush(actionName: 'syncAll' | 'ensureAndSyncAll') {
    const db = getDb();
    syncDerivedKelas(db);
    const periodKey = getPeriodKey(db.Setting_Sekolah.Tahun_Ajaran, db.Setting_Sekolah.Semester);
    const pushed = await pushToAppsScript(
      db.Setting_Sekolah.Apps_Script_URL,
      actionName,
      'ALL',
      {
        Users: db.Users,
        Users_Siswa: db.Users.filter((u) => u.Role === 'Siswa'),
        Users_Ortu: db.Users.filter((u) => u.Role === 'Ortu'),
        Users_Guru: db.Users.filter(
          (u) => u.Role === 'Walas' || u.Role === 'Guru_Mapel' || u.Role === 'WKS' || u.Role === 'Kepsek'
        ),
        Siswa: db.Siswa,
        Guru: db.Guru,
        Kelas: db.Kelas,
        Presensi: db.Presensi,
        Izin: db.Izin,
        Setting_Sekolah: getSettingSekolahForSheetsSync(),
        Pelanggaran: db.Pelanggaran,
        Log_WA: db.WhatsAppLogs,
        Log_Aktivitas: db.ActivityLogs,
      },
      db.Setting_Sekolah.Spreadsheet_URL,
      undefined,
      periodKey
    );
    const nowIso = new Date().toISOString();
    const latest = getDb();
    if (!latest.Setting_Sekolah.Spreadsheet_URL && pushed.spreadsheetUrl) {
      latest.Setting_Sekolah.Spreadsheet_URL = pushed.spreadsheetUrl;
    }
    latest.Setting_Sekolah.Last_Sync_At = nowIso;
    latest.Setting_Sekolah.Last_Connectivity_Check_At = nowIso;
    latest.Setting_Sekolah.Spreadsheet_Online = pushed.synced;
    latest.Setting_Sekolah.Last_Sync_Status = pushed.synced ? 'Sukses' : 'Gagal';
    latest.Setting_Sekolah.Last_Sync_Message = pushed.message;
    if (pushed.synced) {
      latest.Setting_Sekolah.Pending_Sheets_Sync = 0;
      needsFullReconcileAfterFailure = false;
    }
    saveDb(latest);
    broadcastDbStatus();
    return pushed;
  }

  app.post('/api/sheets/sync', requireRoles('Admin', 'Kepsek', 'Walas'), async (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const { direction } = req.body as { direction?: 'push' | 'pull' | 'ensureAndPush' };
    if (!db.Setting_Sekolah.Apps_Script_URL) {
      res.status(400).json({ error: 'URL Google Apps Script belum diatur di Pengaturan -> Spreadsheet & Fonnte.' });
      return;
    }

    if (direction === 'pull') {
      const periodKey = getPeriodKey(db.Setting_Sekolah.Tahun_Ajaran, db.Setting_Sekolah.Semester);
      const pulled = await pullFromAppsScript(
        db.Setting_Sekolah.Apps_Script_URL,
        db.Setting_Sekolah.Spreadsheet_URL,
        45000,
        periodKey
      );
      const nowIso = new Date().toISOString();
      db.Setting_Sekolah.Last_Sync_At = nowIso;
      db.Setting_Sekolah.Last_Connectivity_Check_At = nowIso;
      if (!pulled.ok || !pulled.data) {
        db.Setting_Sekolah.Last_Sync_Status = 'Gagal';
        db.Setting_Sekolah.Spreadsheet_Online = false;
        db.Setting_Sekolah.Last_Sync_Message = pulled.error || 'Gagal menarik data.';
        saveDb(db);
        broadcastDbStatus();
        res.status(502).json({ error: pulled.error });
        return;
      }
      const { importedCounts } = hydrateDatabaseFromSheets(pulled.data);
      const updatedDb = getDb();
      if (!updatedDb.Setting_Sekolah.Spreadsheet_URL && pulled.spreadsheetUrl) {
        updatedDb.Setting_Sekolah.Spreadsheet_URL = pulled.spreadsheetUrl;
      }
      updatedDb.Setting_Sekolah.Last_Sync_At = nowIso;
      updatedDb.Setting_Sekolah.Last_Connectivity_Check_At = nowIso;
      updatedDb.Setting_Sekolah.Spreadsheet_Online = true;
      updatedDb.Setting_Sekolah.Last_Sync_Status = 'Sukses';
      updatedDb.Setting_Sekolah.Last_Sync_Message = 'Data berhasil ditarik dari Google Spreadsheet.';
      updatedDb.Setting_Sekolah.Pending_Sheets_Sync = 0;
      saveDb(updatedDb);
      broadcastDbStatus();
      recordActivity(
        updatedDb,
        actorFromReq(req),
        'Database',
        'Tarik Data Spreadsheet',
        `Berhasil menarik data 13-Sheet (${Object.entries(importedCounts)
          .map(([k, v]) => `${k}: ${v}`)
          .join(', ')}).`
      );
      res.json({
        message: 'Data berhasil ditarik dan disinkronkan dari Google Spreadsheet.',
        importedCounts,
        settings: sanitizeSettingsForRole(updatedDb.Setting_Sekolah, req.authUser?.role || 'Admin'),
      });
      return;
    }

    const actor = actorFromReq(req);
    recordActivity(
      db,
      actor,
      'Database',
      direction === 'ensureAndPush' ? 'Update Struktur & Kirim Spreadsheet' : 'Kirim Data ke Spreadsheet',
      'Mengirim seluruh data 13-Sheet dari server ke Google Spreadsheet.',
      false
    );
    const pushed = await performFullPush(direction === 'ensureAndPush' ? 'ensureAndSyncAll' : 'syncAll');
    if (!pushed.synced) {
      res.status(502).json({ error: pushed.message });
      return;
    }
    res.json({
      message:
        direction === 'ensureAndPush'
          ? 'Database Google Spreadsheet otomatis diperbarui dan seluruh data berhasil dikirim.'
          : 'Seluruh data berhasil dikirim ke Google Spreadsheet.',
      settings: sanitizeSettingsForRole(getDb().Setting_Sekolah, req.authUser?.role || 'Admin'),
    });
  });

  app.get('/api/backup', requireRoles('Admin'), (req: AuthenticatedRequest, res) => {
    const db = getDb();
    syncDerivedKelas(db);
    recordActivity(db, actorFromReq(req), 'Database', 'Unduh Backup JSON', 'Mengunduh cadangan database 13-Sheet (.json).');
    res.json({
      exportedAt: new Date().toISOString(),
      Users: db.Users,
      Users_Siswa: db.Users.filter((u) => u.Role === 'Siswa'),
      Users_Ortu: db.Users.filter((u) => u.Role === 'Ortu'),
      Users_Guru: db.Users.filter(
        (u) => u.Role === 'Walas' || u.Role === 'Guru_Mapel' || u.Role === 'WKS' || u.Role === 'Kepsek'
      ),
      Siswa: db.Siswa,
      Guru: db.Guru,
      Kelas: db.Kelas,
      Presensi: db.Presensi,
      Izin: db.Izin,
      Setting_Sekolah: db.Setting_Sekolah,
      Pelanggaran: db.Pelanggaran,
      Log_WA: db.WhatsAppLogs,
      Log_Aktivitas: db.ActivityLogs,
    });
  });

  app.post('/api/restore', requireRoles('Admin'), (req: AuthenticatedRequest, res) => {
    const body = req.body as {
      Users?: unknown[];
      Users_Siswa?: unknown[];
      Users_Ortu?: unknown[];
      Users_Guru?: unknown[];
      Siswa?: unknown[];
      Guru?: unknown[];
      Kelas?: unknown[];
      Presensi?: unknown[];
      Izin?: unknown[];
      Setting_Sekolah?: unknown;
      Pelanggaran?: unknown[];
      Log_WA?: unknown[];
      WhatsAppLogs?: unknown[];
      Log_Aktivitas?: unknown[];
      ActivityLogs?: unknown[];
      defaultNewUserPassword?: string;
    };
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Format file restore tidak valid.' });
      return;
    }
    const { restoredCounts } = restoreDatabaseFromBackup(body);
    if (Object.keys(restoredCounts).length === 0) {
      res.status(400).json({ error: 'Tidak ada sheet atau data valid yang dapat direstore.' });
      return;
    }
    const updatedDb = getDb();
    recordActivity(
      updatedDb,
      actorFromReq(req),
      'Database',
      'Restore Database',
      `Memulihkan database (${Object.entries(restoredCounts)
        .map(([k, v]) => `${k}: ${v}`)
        .join(', ')}).`,
      false
    );
    trackSheetsPush('ensureAndSyncAll', 'ALL', {
      Users: updatedDb.Users,
      Users_Siswa: updatedDb.Users.filter((u) => u.Role === 'Siswa'),
      Users_Ortu: updatedDb.Users.filter((u) => u.Role === 'Ortu'),
      Users_Guru: updatedDb.Users.filter(
        (u) => u.Role === 'Walas' || u.Role === 'Guru_Mapel' || u.Role === 'WKS' || u.Role === 'Kepsek'
      ),
      Siswa: updatedDb.Siswa,
      Guru: updatedDb.Guru,
      Kelas: updatedDb.Kelas,
      Presensi: updatedDb.Presensi,
      Izin: updatedDb.Izin,
      Setting_Sekolah: getSettingSekolahForSheetsSync(),
      Pelanggaran: updatedDb.Pelanggaran,
      Log_WA: updatedDb.WhatsAppLogs,
      Log_Aktivitas: updatedDb.ActivityLogs,
    });
    res.json({
      message: 'Database STAR berhasil direstore dari cadangan.',
      restoredCounts,
      settings: sanitizeSettingsForRole(updatedDb.Setting_Sekolah, 'Admin'),
    });
  });

  // 1-Minute Real-Time Spreadsheet Online/Offline Connectivity Check
  setTimeout(() => {
    void performConnectivityCheck();
  }, 2000);
  setInterval(() => {
    void performConnectivityCheck();
  }, 60_000);

  // Auto-Sync Scheduler (checks every 30s if interval minutes elapsed)
  let lastAutoSyncMs = Date.now();
  setInterval(() => {
    const db = getDb();
    const intervalMin = db.Setting_Sekolah.Auto_Sync_Interval_Min || 0;
    if (intervalMin <= 0 || !db.Setting_Sekolah.Apps_Script_URL) return;
    if (Date.now() - lastAutoSyncMs >= intervalMin * 60 * 1000) {
      lastAutoSyncMs = Date.now();
      void performFullPush('ensureAndSyncAll');
    }
  }, 30000);

  const httpServer = http.createServer(app);

  // Vite dev middleware or production static files
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : undefined,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
        return;
      }
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(
      `STAR Attendance server listening on 0.0.0.0:${PORT} -> Lokal: http://localhost:${PORT}/star/ | IP Publik/LAN: http://<IP-Publik>:${PORT}/star/`
    );
    triggerBootPullIfNeeded();
  });
}

startServer().catch((err) => {
  console.error('Failed to start STAR server:', err);
  process.exit(1);
});
