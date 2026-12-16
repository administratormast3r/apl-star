import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import * as webpush from 'web-push';
import {
  DEFAULT_ROLE_PERMISSIONS,
  formatNisn,
  type ActivityLog,
  type ParentNotification,
  type PermissionKey,
  type PublicUser,
  type PushSubscriptionRecord,
  type SheetGuru,
  type SheetIzin,
  type SheetKelas,
  type SheetPelanggaran,
  type SheetPresensi,
  type SheetSettingSekolah,
  type SheetSiswa,
  type SheetUser,
  type UserRole,
  type WhatsAppLog,
} from '../src/types/star.ts';
import { hashPassword, verifyPassword } from './auth.ts';

export const DEFAULT_APPS_SCRIPT_URL = 'https://s.id/gs-star';
export const DEFAULT_SPREADSHEET_URL = 'https://s.id/db-star';
export const DEFAULT_ADMIN_PASSCODE = '123456';
export const MAX_ACTIVITY_LOGS = 2000;

export interface StarDatabase {
  Users: SheetUser[];
  Siswa: SheetSiswa[];
  Guru: SheetGuru[];
  Kelas: SheetKelas[];
  Presensi: SheetPresensi[];
  Izin: SheetIzin[];
  Setting_Sekolah: SheetSettingSekolah;
  Pelanggaran: SheetPelanggaran[];
  WhatsAppLogs: WhatsAppLog[];
  ActivityLogs: ActivityLog[];
  ParentNotifications?: ParentNotification[];
  PushSubscriptions?: PushSubscriptionRecord[];
}

interface ServerSecretStore {
  fonnteToken: string;
  jwtSecret?: string;
  jwtMode?: 'custom' | 'default';
  adminPasscodeHash?: string;
  adminPasscodeMode?: 'default' | 'custom' | 'disabled';
  vapidPublicKey?: string;
  vapidPrivateKey?: string;
}

export function getOrCreateVapidKeys(): { publicKey: string; privateKey: string } {
  try {
    if (fs.existsSync(SECRET_FILE)) {
      const raw = JSON.parse(fs.readFileSync(SECRET_FILE, 'utf-8')) as ServerSecretStore;
      if (raw.vapidPublicKey && raw.vapidPrivateKey) {
        return { publicKey: raw.vapidPublicKey, privateKey: raw.vapidPrivateKey };
      }
    }
  } catch {
    // ignore
  }

  const keys = webpush.generateVAPIDKeys();
  try {
    let current: ServerSecretStore = { fonnteToken: '' };
    if (fs.existsSync(SECRET_FILE)) {
      current = JSON.parse(fs.readFileSync(SECRET_FILE, 'utf-8')) as ServerSecretStore;
    }
    current.vapidPublicKey = keys.publicKey;
    current.vapidPrivateKey = keys.privateKey;
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(SECRET_FILE, JSON.stringify(current, null, 2), 'utf-8');
  } catch {
    // ignore
  }
  return keys;
}

export function appendParentNotification(db: StarDatabase, notif: ParentNotification): void {
  db.ParentNotifications = db.ParentNotifications || [];
  db.ParentNotifications.unshift(notif);
  if (db.ParentNotifications.length > 500) {
    db.ParentNotifications = db.ParentNotifications.slice(0, 500);
  }
}

const DATA_DIR = path.resolve(process.cwd(), '.data');
const DB_FILE = path.join(DATA_DIR, 'star-db.json');
const ADMINS_FILE = path.join(DATA_DIR, 'star-admins.json');
const SECRET_FILE = path.join(DATA_DIR, 'star-secrets.json');

function cleanEnvValue(raw?: string): string {
  const val = (raw || '').trim();
  if (!val || val.startsWith('MY_')) return '';
  return val;
}

function cloneDefaultPermissions(): Record<UserRole, PermissionKey[]> {
  return {
    Admin: [...DEFAULT_ROLE_PERMISSIONS.Admin],
    Kepsek: [...DEFAULT_ROLE_PERMISSIONS.Kepsek],
    WKS: [...DEFAULT_ROLE_PERMISSIONS.WKS],
    Walas: [...DEFAULT_ROLE_PERMISSIONS.Walas],
    Guru_Mapel: [...DEFAULT_ROLE_PERMISSIONS.Guru_Mapel],
    Siswa: [...DEFAULT_ROLE_PERMISSIONS.Siswa],
    Ortu: [...DEFAULT_ROLE_PERMISSIONS.Ortu],
  };
}

export const DEFAULT_LOGO_URL = '/assets/tarakanita-logo.png';

export function resolveSchoolLogoUrl(rawUrl?: string): string {
  const val = String(rawUrl || '').trim();
  if (!val || val.includes('Gemini_Generated_Image_grui3grui3grui3g')) {
    return DEFAULT_LOGO_URL;
  }
  return val;
}

export function wibTodayISO(offsetDays = 0): string {
  const target = new Date(Date.now() - offsetDays * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(target);
}

export function wibNowHHMM(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const hour = parts.find((p) => p.type === 'hour')?.value || '00';
  const minute = parts.find((p) => p.type === 'minute')?.value || '00';
  return `${hour}:${minute}`;
}

export function wibWeekdayIndex(isoDate: string): number {
  const parts = isoDate.split('-').map((n) => Number(n));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return new Date().getDay();
  }
  return new Date(Date.UTC(parts[0], parts[1] - 1, parts[2])).getUTCDay();
}

const DEFAULT_SETTINGS: SheetSettingSekolah = {
  Nama_Sekolah: 'SMA Tarakanita Citra Raya',
  Tahun_Ajaran: '2025/2026',
  Semester: 'Gasal',
  Latitude_Sekolah: -6.249067,
  Longitude_Sekolah: 106.530594,
  Radius_Meter: 100,
  Jam_Batas_Terlambat: '06:55',
  Jam_Pulang_Min: '14:35',
  Fonnte_Configured: Boolean(cleanEnvValue(process.env.FONNTE_TOKEN)),
  Admin_Passcode_Configured: true,
  Admin_Passcode_Mode: cleanEnvValue(process.env.ADMIN_PASSCODE) ? 'env' : 'default',
  Jwt_Configured: true,
  Jwt_Mode: cleanEnvValue(process.env.JWT_SECRET) ? 'env' : 'default',
  Spreadsheet_URL: cleanEnvValue(process.env.SPREADSHEET_URL) || DEFAULT_SPREADSHEET_URL,
  Apps_Script_URL: cleanEnvValue(process.env.APPS_SCRIPT_URL) || DEFAULT_APPS_SCRIPT_URL,
  Logo_Sekolah_URL: DEFAULT_LOGO_URL,
  Banner_Sekolah_URL: '/src/assets/images/school_banner_tarakanita_1796395716030.jpg',
  Nama_Kepsek: '',
  NIP_Kepsek: '',
  TTD_Kepsek_Mode: 'barcode',
  TTD_Kepsek_Image_URL: '',
  Nama_WKS: '',
  NIP_WKS: '',
  TTD_WKS_Mode: 'barcode',
  TTD_WKS_Image_URL: '',
  TTD_Barcode_Aktif: true,
  Alamat_Sekolah: 'Jl. Evergreen Timur No. 1, Desa Ciakar, Kecamatan Panongan, Kabupaten Tangerang, Banten 15710',
  Auto_Sync_Interval_Min: 5,
  Last_Sync_At: '',
  Last_Sync_Status: 'Belum',
  Last_Sync_Message: 'Siap sinkron ke Google Spreadsheet default sekolah.',
  Pending_Sheets_Sync: 0,
  Spreadsheet_Online: Boolean(cleanEnvValue(process.env.APPS_SCRIPT_URL) || DEFAULT_APPS_SCRIPT_URL),
  Last_Connectivity_Check_At: '',
  Role_Permissions: cloneDefaultPermissions(),
};

export const DEFAULT_SCHOOL_CLASSES: SheetKelas[] = [
  { Nama_Kelas: 'X.A', Tingkat: 'X', Wali_Kelas_NIP: '', Kapasitas: 36 },
  { Nama_Kelas: 'X.B', Tingkat: 'X', Wali_Kelas_NIP: '', Kapasitas: 36 },
  { Nama_Kelas: 'X.C', Tingkat: 'X', Wali_Kelas_NIP: '', Kapasitas: 36 },
  { Nama_Kelas: 'X.D', Tingkat: 'X', Wali_Kelas_NIP: '', Kapasitas: 36 },
  { Nama_Kelas: 'X.E', Tingkat: 'X', Wali_Kelas_NIP: '', Kapasitas: 36 },
  { Nama_Kelas: 'XI.A', Tingkat: 'XI', Wali_Kelas_NIP: '', Kapasitas: 36 },
  { Nama_Kelas: 'XI.B', Tingkat: 'XI', Wali_Kelas_NIP: '', Kapasitas: 36 },
  { Nama_Kelas: 'XI.C', Tingkat: 'XI', Wali_Kelas_NIP: '', Kapasitas: 36 },
  { Nama_Kelas: 'XI.D', Tingkat: 'XI', Wali_Kelas_NIP: '', Kapasitas: 36 },
  { Nama_Kelas: 'XI.E', Tingkat: 'XI', Wali_Kelas_NIP: '', Kapasitas: 36 },
  { Nama_Kelas: 'XII.A', Tingkat: 'XII', Wali_Kelas_NIP: '', Kapasitas: 36 },
  { Nama_Kelas: 'XII.B', Tingkat: 'XII', Wali_Kelas_NIP: '', Kapasitas: 36 },
  { Nama_Kelas: 'XII.C', Tingkat: 'XII', Wali_Kelas_NIP: '', Kapasitas: 36 },
  { Nama_Kelas: 'XII.D', Tingkat: 'XII', Wali_Kelas_NIP: '', Kapasitas: 36 },
  { Nama_Kelas: 'XII.E', Tingkat: 'XII', Wali_Kelas_NIP: '', Kapasitas: 36 },
];

function createEmptyDb(): StarDatabase {
  return {
    Users: [],
    Siswa: [],
    Guru: [],
    Kelas: DEFAULT_SCHOOL_CLASSES.map((k) => ({ ...k })),
    Presensi: [],
    Izin: [],
    Setting_Sekolah: {
      ...DEFAULT_SETTINGS,
      Role_Permissions: cloneDefaultPermissions(),
    },
    Pelanggaran: [],
    WhatsAppLogs: [],
    ActivityLogs: [],
  };
}

let dbCache: StarDatabase | null = null;
let secretCache: ServerSecretStore | null = null;

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function dedupeByKey<T>(items: T[], getKey: (item: T) => string): T[] {
  const map = new Map<string, T>();
  for (const item of items) {
    const k = getKey(item);
    if (!k) continue;
    map.set(k, item);
  }
  return Array.from(map.values());
}

const PLACEHOLDER_NIP_RE = /^(?:-+|–+|—+|_+|\.+|0+|n\/?a|null|none|kosong|tidak\s*ada|belum\s*ada)$/i;

export function normalizeGuruNip(raw: unknown): string {
  const cleaned = String(raw ?? '').trim().replace(/^'/, '').trim();
  if (!cleaned || PLACEHOLDER_NIP_RE.test(cleaned)) {
    return '';
  }
  return cleaned;
}

function getGuruIdentityKey(g: { NIP?: string; Nama_Guru?: string }): string {
  const nip = normalizeGuruNip(g.NIP);
  if (nip) return `NIP:${nip}`;
  const nama = String(g.Nama_Guru || '').trim().toLowerCase();
  return nama ? `NAMA:${nama}` : '';
}

function normalizeStudentAccountIdentifiers(
  role: UserRole,
  rawUsername: string,
  rawNisnNip: string
): { username: string; nisnNip: string } {
  const u = rawUsername.trim().replace(/^'/, '');
  const ref = rawNisnNip.trim().replace(/^'/, '');
  if (role === 'Siswa') {
    const normUsername = /^\d+$/.test(u) ? formatNisn(u) || u : u;
    const normRef = ref ? (/^\d+$/.test(ref) ? formatNisn(ref) || ref : ref) : normUsername;
    return { username: normUsername, nisnNip: normRef };
  }
  if (role === 'Ortu') {
    let normUsername = u;
    if (/^ortu_\d+$/i.test(u)) {
      const digits = u.slice(5);
      normUsername = `ortu_${formatNisn(digits) || digits}`;
    } else if (/^\d+$/.test(u)) {
      normUsername = formatNisn(u) || u;
    }
    const normRef = ref
      ? /^\d+$/.test(ref)
        ? formatNisn(ref) || ref
        : ref
      : normUsername.toLowerCase().startsWith('ortu_')
        ? normUsername.slice(5)
        : normUsername;
    return { username: normUsername, nisnNip: normRef };
  }
  return { username: u, nisnNip: ref };
}

export function getPeriodKey(tahunAjaran?: string, semester?: string): string {
  const ta = (tahunAjaran || DEFAULT_SETTINGS.Tahun_Ajaran)
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || '2025-2026';
  const sem = (semester || DEFAULT_SETTINGS.Semester).trim() === 'Genap' ? 'Genap' : 'Gasal';
  return `${ta}_${sem}`;
}

function getDbFileFor(tahunAjaran?: string, semester?: string): string {
  const ta = (tahunAjaran || DEFAULT_SETTINGS.Tahun_Ajaran).trim().replace(/[\/\\]/g, '-');
  const sem = (semester || DEFAULT_SETTINGS.Semester).trim().toLowerCase();
  return path.join(DATA_DIR, `star-db-${ta}-${sem}.json`);
}

function readSharedAdmins(): SheetUser[] {
  ensureDataDir();
  if (!fs.existsSync(ADMINS_FILE)) return [];
  try {
    const raw = JSON.parse(fs.readFileSync(ADMINS_FILE, 'utf-8'));
    if (!Array.isArray(raw)) return [];
    return dedupeByKey(
      raw.filter((u): u is SheetUser => Boolean(u && typeof u === 'object' && u.Role === 'Admin' && u.Username)),
      (u) => String(u.Username || '').trim().toLowerCase()
    );
  } catch {
    return [];
  }
}

function writeSharedAdmins(admins: SheetUser[]): void {
  ensureDataDir();
  const deduped = dedupeByKey(
    admins.filter((u) => u.Role === 'Admin' && u.Username),
    (u) => String(u.Username || '').trim().toLowerCase()
  );
  const tmpFile = `${ADMINS_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(deduped, null, 2), 'utf-8');
  fs.renameSync(tmpFile, ADMINS_FILE);
}

export function syncSharedAdminsFromActiveDb(users: SheetUser[]): void {
  const activeAdmins = users.filter((u) => u.Role === 'Admin' && u.Username);
  if (activeAdmins.length === 0) return;
  const existing = readSharedAdmins();
  const map = new Map<string, SheetUser>();
  for (const a of existing) {
    map.set(a.Username.trim().toLowerCase(), a);
  }
  for (const a of activeAdmins) {
    map.set(a.Username.trim().toLowerCase(), { ...a });
  }
  writeSharedAdmins(Array.from(map.values()));
}

export function removeSharedAdminByUsername(username: string): void {
  const target = username.trim().toLowerCase();
  if (!target) return;
  const existing = readSharedAdmins();
  const filtered = existing.filter((a) => a.Username.trim().toLowerCase() !== target);
  if (filtered.length !== existing.length) {
    writeSharedAdmins(filtered);
  }
}

function ensureSharedAdminsOnDb(db: StarDatabase): boolean {
  const shared = readSharedAdmins();
  const activeAdmins = db.Users.filter((u) => u.Role === 'Admin' && u.Username);
  let dbMutated = false;

  // If this DB has admins not yet in shared registry, persist them to shared registry
  const sharedMap = new Map(shared.map((a) => [a.Username.trim().toLowerCase(), a]));
  let sharedMutated = false;
  for (const a of activeAdmins) {
    const key = a.Username.trim().toLowerCase();
    if (!sharedMap.has(key)) {
      sharedMap.set(key, { ...a });
      sharedMutated = true;
    }
  }
  if (sharedMutated) {
    writeSharedAdmins(Array.from(sharedMap.values()));
  }

  // Merge all shared admins into target DB so Admin accounts remain valid in every academic year
  const userIdxByKey = new Map(db.Users.map((u, idx) => [u.Username.trim().toLowerCase(), idx]));
  for (const admin of sharedMap.values()) {
    const key = admin.Username.trim().toLowerCase();
    const existingIdx = userIdxByKey.get(key);
    if (existingIdx === undefined) {
      db.Users.unshift({ ...admin });
      userIdxByKey.set(key, 0);
      dbMutated = true;
    } else if (db.Users[existingIdx].Role === 'Admin') {
      const cur = db.Users[existingIdx];
      if (
        cur.Password_Hash !== admin.Password_Hash ||
        cur.Nama_Lengkap !== admin.Nama_Lengkap ||
        cur.No_HP !== admin.No_HP ||
        Boolean(cur.Must_Change_Password) !== Boolean(admin.Must_Change_Password)
      ) {
        db.Users[existingIdx] = { ...admin };
        dbMutated = true;
      }
    }
  }
  if (dbMutated) {
    db.Users = dedupeByKey(db.Users, (u) => String(u.Username || '').trim().toLowerCase());
  }
  return dbMutated;
}

export function listAvailableAcademicYears(): Array<{
  tahunAjaran: string;
  semester: 'Gasal' | 'Genap';
  periodKey: string;
  file: string;
  active: boolean;
}> {
  ensureDataDir();
  const current = getDb();
  const results: Array<{
    tahunAjaran: string;
    semester: 'Gasal' | 'Genap';
    periodKey: string;
    file: string;
    active: boolean;
  }> = [];
  const files = fs.readdirSync(DATA_DIR);
  for (const f of files) {
    if (f.startsWith('star-db-') && f.endsWith('.json') && f !== 'star-db.json' && f !== 'star-secrets.json') {
      try {
        const fullPath = path.join(DATA_DIR, f);
        const raw = fs.readFileSync(fullPath, 'utf-8');
        const parsed = JSON.parse(raw) as Partial<StarDatabase>;
        const ta = parsed.Setting_Sekolah?.Tahun_Ajaran || DEFAULT_SETTINGS.Tahun_Ajaran;
        const sem = (parsed.Setting_Sekolah?.Semester === 'Genap' ? 'Genap' : 'Gasal') as 'Gasal' | 'Genap';
        results.push({
          tahunAjaran: ta,
          semester: sem,
          periodKey: getPeriodKey(ta, sem),
          file: f,
          active: ta === current.Setting_Sekolah.Tahun_Ajaran && sem === current.Setting_Sekolah.Semester,
        });
      } catch {
        // ignore
      }
    }
  }
  const curTa = current.Setting_Sekolah.Tahun_Ajaran || DEFAULT_SETTINGS.Tahun_Ajaran;
  const curSem = (current.Setting_Sekolah.Semester === 'Genap' ? 'Genap' : 'Gasal') as 'Gasal' | 'Genap';
  if (!results.some((r) => r.tahunAjaran === curTa && r.semester === curSem)) {
    results.unshift({
      tahunAjaran: curTa,
      semester: curSem,
      periodKey: getPeriodKey(curTa, curSem),
      file: `star-db-${curTa.replace(/[\/\\]/g, '-')}-${curSem.toLowerCase()}.json`,
      active: true,
    });
  }
  return results;
}

export function switchAcademicYearAndSemester(tahunAjaran: string, semester: 'Gasal' | 'Genap'): StarDatabase {
  const prev = getDb();
  syncSharedAdminsFromActiveDb(prev.Users);
  saveDb(prev);
  dbCache = null;
  const db = getDb(tahunAjaran, semester);
  db.Setting_Sekolah.Tahun_Ajaran = tahunAjaran;
  db.Setting_Sekolah.Semester = semester;
  if (!db.Setting_Sekolah.Apps_Script_URL?.trim() && prev.Setting_Sekolah.Apps_Script_URL?.trim()) {
    db.Setting_Sekolah.Apps_Script_URL = prev.Setting_Sekolah.Apps_Script_URL;
  }
  if (!db.Setting_Sekolah.Spreadsheet_URL?.trim() && prev.Setting_Sekolah.Spreadsheet_URL?.trim()) {
    db.Setting_Sekolah.Spreadsheet_URL = prev.Setting_Sekolah.Spreadsheet_URL;
  }
  ensureSharedAdminsOnDb(db);
  saveDb(db);
  return db;
}

export function createAcademicYearAndSemester(tahunAjaran: string, semester: 'Gasal' | 'Genap', cloneFromCurrent = true): StarDatabase {
  const current = getDb();
  syncSharedAdminsFromActiveDb(current.Users);
  saveDb(current);
  ensureDataDir();

  let newDb: StarDatabase;
  if (cloneFromCurrent) {
    newDb = {
      ...current,
      Users: current.Users.map((u) => ({ ...u })),
      Siswa: current.Siswa.map((s) => ({ ...s })),
      Guru: current.Guru.map((g) => ({ ...g })),
      Kelas: current.Kelas.map((k) => ({ ...k })),
      Presensi: [],
      Izin: [],
      Pelanggaran: [],
      WhatsAppLogs: [],
      ActivityLogs: [],
      ParentNotifications: [],
      PushSubscriptions: (current.PushSubscriptions || []).map((p) => ({ ...p })),
      Setting_Sekolah: {
        ...current.Setting_Sekolah,
        Tahun_Ajaran: tahunAjaran,
        Semester: semester,
        Last_Sync_At: '',
        Last_Sync_Status: 'Belum',
        Last_Sync_Message: `Tahun ajaran ${tahunAjaran} Semester ${semester} diinisialisasi.`,
        Pending_Sheets_Sync: 0,
      },
    };
  } else {
    newDb = createEmptyDb();
    newDb.Setting_Sekolah.Tahun_Ajaran = tahunAjaran;
    newDb.Setting_Sekolah.Semester = semester;
    newDb.Setting_Sekolah.Apps_Script_URL = current.Setting_Sekolah.Apps_Script_URL || DEFAULT_SETTINGS.Apps_Script_URL;
    newDb.Setting_Sekolah.Spreadsheet_URL = current.Setting_Sekolah.Spreadsheet_URL || DEFAULT_SETTINGS.Spreadsheet_URL;
    newDb.Setting_Sekolah.Auto_Sync_Interval_Min = current.Setting_Sekolah.Auto_Sync_Interval_Min ?? 5;
    newDb.Setting_Sekolah.Last_Sync_Message = `Tahun ajaran baru ${tahunAjaran} Semester ${semester} dibuat kosong (akun Admin tetap aktif).`;
  }
  ensureSharedAdminsOnDb(newDb);
  dbCache = newDb;
  saveDb(newDb);
  return newDb;
}

export function getDb(tahunAjaran?: string, semester?: string): StarDatabase {
  if (dbCache && !tahunAjaran && !semester) {
    if (!dbCache.Setting_Sekolah.Spreadsheet_URL?.trim()) {
      dbCache.Setting_Sekolah.Spreadsheet_URL = DEFAULT_SETTINGS.Spreadsheet_URL;
    }
    if (!dbCache.Setting_Sekolah.Apps_Script_URL?.trim()) {
      dbCache.Setting_Sekolah.Apps_Script_URL = DEFAULT_SETTINGS.Apps_Script_URL;
    }
    if (!dbCache.Setting_Sekolah.Tahun_Ajaran) dbCache.Setting_Sekolah.Tahun_Ajaran = DEFAULT_SETTINGS.Tahun_Ajaran;
    if (!dbCache.Setting_Sekolah.Semester) dbCache.Setting_Sekolah.Semester = DEFAULT_SETTINGS.Semester;
    dbCache.Setting_Sekolah.Logo_Sekolah_URL = resolveSchoolLogoUrl(dbCache.Setting_Sekolah.Logo_Sekolah_URL);
    dbCache.Setting_Sekolah.Fonnte_Configured = Boolean(getFonnteToken());
    dbCache.Setting_Sekolah.Admin_Passcode_Configured = hasAdminPasscode();
    dbCache.Setting_Sekolah.Admin_Passcode_Mode = getAdminPasscodeMode();
    dbCache.Setting_Sekolah.Jwt_Configured = true;
    dbCache.Setting_Sekolah.Jwt_Mode = getJwtSecretMode();
    return dbCache;
  }
  ensureDataDir();
  const isExplicitPeriod = Boolean(tahunAjaran || semester);
  const targetFile = isExplicitPeriod
    ? getDbFileFor(tahunAjaran, semester)
    : (dbCache ? getDbFileFor(dbCache.Setting_Sekolah.Tahun_Ajaran, dbCache.Setting_Sekolah.Semester) : DB_FILE);

  let fileToLoad = targetFile;
  if (!isExplicitPeriod && !fs.existsSync(fileToLoad) && fs.existsSync(DB_FILE)) {
    fileToLoad = DB_FILE;
  }

  let healedOnLoad = false;
  if (fs.existsSync(fileToLoad)) {
    try {
      const raw = fs.readFileSync(fileToLoad, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<StarDatabase>;
      const parsedSettings = { ...(parsed.Setting_Sekolah || {}) } as Record<string, unknown>;
      if ('Nama_Walas_Default' in parsedSettings || 'NIP_Walas_Default' in parsedSettings) {
        delete parsedSettings.Nama_Walas_Default;
        delete parsedSettings.NIP_Walas_Default;
        healedOnLoad = true;
      }

      const rawUsers = Array.isArray(parsed.Users) ? parsed.Users : [];
      const rawSiswa = (Array.isArray(parsed.Siswa) ? parsed.Siswa : []).map((raw) => {
        const r = raw as unknown as Record<string, unknown>;
        if ('Foto_Wajah_URL' in r || 'Face_Descriptor_JSON' in r || !('Fingerprint_ID' in r)) {
          healedOnLoad = true;
        }
        return {
          NISN: String(r.NISN || '').trim(),
          Nama: String(r.Nama || '').trim(),
          Kelas: String(r.Kelas || '').trim(),
          No_HP_Ortu: String(r.No_HP_Ortu || '').trim(),
          NISN_Ortu_Login: String(r.NISN_Ortu_Login || r.NISN || '').trim(),
          Fingerprint_ID: String(r.Fingerprint_ID || '').trim(),
          Fingerprint_Template_JSON: String(r.Fingerprint_Template_JSON || ''),
          QR_Code_Data: String(r.QR_Code_Data || `STAR:${String(r.NISN || '').trim()}`),
        } as SheetSiswa;
      });
      const rawGuru = (Array.isArray(parsed.Guru) ? parsed.Guru : []).map((raw) => {
        const g = raw as SheetGuru;
        const normNip = normalizeGuruNip(g.NIP);
        if (normNip !== String(g.NIP || '')) {
          healedOnLoad = true;
        }
        return {
          ...g,
          NIP: normNip,
        };
      });
      const rawKelas = Array.isArray(parsed.Kelas) ? parsed.Kelas : [];
      const rawPresensi = Array.isArray(parsed.Presensi) ? parsed.Presensi : [];
      const rawIzin = Array.isArray(parsed.Izin) ? parsed.Izin : [];
      const rawPelanggaran = Array.isArray(parsed.Pelanggaran) ? parsed.Pelanggaran : [];
      const rawWaLogs = Array.isArray(parsed.WhatsAppLogs) ? parsed.WhatsAppLogs : [];
      const rawActivityLogs = Array.isArray(parsed.ActivityLogs) ? parsed.ActivityLogs : [];

      const dedupedUsers = dedupeByKey(rawUsers, (u) => String(u.Username || '').trim().toLowerCase());
      const dedupedSiswa = dedupeByKey(rawSiswa, (s) => String(s.NISN || '').trim());
      const dedupedGuru = dedupeByKey(rawGuru, getGuruIdentityKey);
      const dedupedKelas = dedupeByKey(rawKelas, (k) => String(k.Nama_Kelas || '').trim().toLowerCase());
      const dedupedPresensi = dedupeByKey(rawPresensi, (p) => String(p.ID || '').trim());
      const dedupedIzin = dedupeByKey(rawIzin, (i) => String(i.ID || '').trim());
      const dedupedPelanggaran = dedupeByKey(rawPelanggaran, (p) => String(p.ID || '').trim());
      const dedupedWaLogs = dedupeByKey(rawWaLogs, (w) => String(w.ID || '').trim());
      const dedupedActivityLogs = dedupeByKey(rawActivityLogs, (a) => String(a.ID || '').trim()).slice(0, MAX_ACTIVITY_LOGS);

      const typedSettings = parsedSettings as Partial<SheetSettingSekolah>;
      const ta = tahunAjaran || typedSettings.Tahun_Ajaran || DEFAULT_SETTINGS.Tahun_Ajaran;
      const sem = (semester || typedSettings.Semester || DEFAULT_SETTINGS.Semester) as 'Gasal' | 'Genap';

      const nextLogoUrl = resolveSchoolLogoUrl(typedSettings.Logo_Sekolah_URL);
      dbCache = {
        Users: dedupedUsers,
        Siswa: dedupedSiswa,
        Guru: dedupedGuru,
        Kelas: dedupedKelas,
        Presensi: dedupedPresensi,
        Izin: dedupedIzin,
        Setting_Sekolah: {
          ...DEFAULT_SETTINGS,
          ...typedSettings,
          Tahun_Ajaran: ta,
          Semester: sem,
          Logo_Sekolah_URL: nextLogoUrl,
          Spreadsheet_URL: typedSettings.Spreadsheet_URL?.trim() || DEFAULT_SETTINGS.Spreadsheet_URL,
          Apps_Script_URL: typedSettings.Apps_Script_URL?.trim() || DEFAULT_SETTINGS.Apps_Script_URL,
          Role_Permissions: {
            ...cloneDefaultPermissions(),
            ...(typedSettings.Role_Permissions || {}),
          },
        },
        Pelanggaran: dedupedPelanggaran,
        WhatsAppLogs: dedupedWaLogs,
        ActivityLogs: dedupedActivityLogs,
      };
      syncDerivedKelas(dbCache);
      if (syncDerivedPejabatFromGuru(dbCache)) {
        healedOnLoad = true;
      }
    } catch {
      dbCache = createEmptyDb();
      dbCache.Setting_Sekolah.Tahun_Ajaran = tahunAjaran || DEFAULT_SETTINGS.Tahun_Ajaran;
      dbCache.Setting_Sekolah.Semester = (semester || DEFAULT_SETTINGS.Semester) as 'Gasal' | 'Genap';
    }
  } else {
    dbCache = createEmptyDb();
    dbCache.Setting_Sekolah.Tahun_Ajaran = tahunAjaran || DEFAULT_SETTINGS.Tahun_Ajaran;
    dbCache.Setting_Sekolah.Semester = (semester || DEFAULT_SETTINGS.Semester) as 'Gasal' | 'Genap';
  }
  const curDb = dbCache!;
  if (ensureSharedAdminsOnDb(curDb)) {
    healedOnLoad = true;
  }
  curDb.Setting_Sekolah.Logo_Sekolah_URL = resolveSchoolLogoUrl(curDb.Setting_Sekolah.Logo_Sekolah_URL);
  curDb.Setting_Sekolah.Fonnte_Configured = Boolean(getFonnteToken());
  curDb.Setting_Sekolah.Admin_Passcode_Configured = hasAdminPasscode();
  curDb.Setting_Sekolah.Admin_Passcode_Mode = getAdminPasscodeMode();
  curDb.Setting_Sekolah.Jwt_Configured = true;
  curDb.Setting_Sekolah.Jwt_Mode = getJwtSecretMode();
  if (healedOnLoad) {
    saveDb(curDb);
  }
  return curDb;
}

export function syncDerivedKelas(db: StarDatabase): void {
  const existingMap = new Map(db.Kelas.map((k) => [k.Nama_Kelas.toLowerCase(), k]));
  const inferTingkat = (nama: string) => {
    const prefix = nama.split(/[-\s.]/)[0]?.toUpperCase() || '';
    if (prefix === 'XII' || prefix === '12') return 'XII';
    if (prefix === 'XI' || prefix === '11') return 'XI';
    if (prefix === 'X' || prefix === '10') return 'X';
    return 'Umum';
  };
  for (const s of db.Siswa) {
    const namaKelas = (s.Kelas || '').trim();
    if (!namaKelas) continue;
    const key = namaKelas.toLowerCase();
    if (!existingMap.has(key)) {
      const walas = db.Guru.find((g) => g.Kelas_Wali.trim().toLowerCase() === key);
      const item: SheetKelas = {
        Nama_Kelas: namaKelas,
        Tingkat: inferTingkat(namaKelas),
        Wali_Kelas_NIP: walas ? walas.NIP || walas.Nama_Guru : '',
        Kapasitas: 36,
      };
      db.Kelas.push(item);
      existingMap.set(key, item);
    }
  }
  for (const g of db.Guru) {
    const namaKelas = (g.Kelas_Wali || '').trim();
    if (!namaKelas) continue;
    const key = namaKelas.toLowerCase();
    const existing = existingMap.get(key);
    const walasRef = g.NIP || g.Nama_Guru;
    if (!existing) {
      const item: SheetKelas = {
        Nama_Kelas: namaKelas,
        Tingkat: inferTingkat(namaKelas),
        Wali_Kelas_NIP: walasRef,
        Kapasitas: 36,
      };
      db.Kelas.push(item);
      existingMap.set(key, item);
    } else if (!existing.Wali_Kelas_NIP && walasRef) {
      existing.Wali_Kelas_NIP = walasRef;
    }
  }
}

export function syncDerivedPejabatFromGuru(
  db: StarDatabase,
  options?: {
    preferredKepsek?: SheetGuru | null;
    preferredWks?: SheetGuru | null;
    removedKepsek?: SheetGuru | null;
    removedWks?: SheetGuru | null;
  }
): boolean {
  let changed = false;

  const targetKepsek =
    options?.preferredKepsek && options.preferredKepsek.Role_Guru === 'Kepsek'
      ? options.preferredKepsek
      : db.Guru.find((g) => g.Role_Guru === 'Kepsek');

  if (targetKepsek) {
    const nextNama = targetKepsek.Nama_Guru.trim();
    const nextNip = targetKepsek.NIP.trim();
    const nextTtdMode = targetKepsek.TTD_Mode === 'image' && targetKepsek.TTD_Image_URL ? 'image' : 'barcode';
    const nextTtdImage = (targetKepsek.TTD_Image_URL || '').trim();
    if (
      db.Setting_Sekolah.Nama_Kepsek !== nextNama ||
      db.Setting_Sekolah.NIP_Kepsek !== nextNip ||
      (db.Setting_Sekolah.TTD_Kepsek_Mode || 'barcode') !== nextTtdMode ||
      (db.Setting_Sekolah.TTD_Kepsek_Image_URL || '') !== nextTtdImage
    ) {
      db.Setting_Sekolah.Nama_Kepsek = nextNama;
      db.Setting_Sekolah.NIP_Kepsek = nextNip;
      db.Setting_Sekolah.TTD_Kepsek_Mode = nextTtdMode;
      db.Setting_Sekolah.TTD_Kepsek_Image_URL = nextTtdImage;
      changed = true;
    }
  } else if (options?.removedKepsek) {
    const prevNama = options.removedKepsek.Nama_Guru.trim().toLowerCase();
    const prevNip = options.removedKepsek.NIP.trim();
    const curNama = (db.Setting_Sekolah.Nama_Kepsek || '').trim().toLowerCase();
    const curNip = (db.Setting_Sekolah.NIP_Kepsek || '').trim();
    if ((prevNama && curNama === prevNama) || (prevNip && curNip === prevNip)) {
      db.Setting_Sekolah.Nama_Kepsek = '';
      db.Setting_Sekolah.NIP_Kepsek = '';
      db.Setting_Sekolah.TTD_Kepsek_Mode = 'barcode';
      db.Setting_Sekolah.TTD_Kepsek_Image_URL = '';
      changed = true;
    }
  }

  const targetWks =
    options?.preferredWks && options.preferredWks.Role_Guru === 'WKS'
      ? options.preferredWks
      : db.Guru.find((g) => g.Role_Guru === 'WKS');

  if (targetWks) {
    const nextNama = targetWks.Nama_Guru.trim();
    const nextNip = targetWks.NIP.trim();
    const nextTtdMode = targetWks.TTD_Mode === 'image' && targetWks.TTD_Image_URL ? 'image' : 'barcode';
    const nextTtdImage = (targetWks.TTD_Image_URL || '').trim();
    if (
      db.Setting_Sekolah.Nama_WKS !== nextNama ||
      db.Setting_Sekolah.NIP_WKS !== nextNip ||
      (db.Setting_Sekolah.TTD_WKS_Mode || 'barcode') !== nextTtdMode ||
      (db.Setting_Sekolah.TTD_WKS_Image_URL || '') !== nextTtdImage
    ) {
      db.Setting_Sekolah.Nama_WKS = nextNama;
      db.Setting_Sekolah.NIP_WKS = nextNip;
      db.Setting_Sekolah.TTD_WKS_Mode = nextTtdMode;
      db.Setting_Sekolah.TTD_WKS_Image_URL = nextTtdImage;
      changed = true;
    }
  } else if (options?.removedWks) {
    const prevNama = options.removedWks.Nama_Guru.trim().toLowerCase();
    const prevNip = options.removedWks.NIP.trim();
    const curNama = (db.Setting_Sekolah.Nama_WKS || '').trim().toLowerCase();
    const curNip = (db.Setting_Sekolah.NIP_WKS || '').trim();
    if ((prevNama && curNama === prevNama) || (prevNip && curNip === prevNip)) {
      db.Setting_Sekolah.Nama_WKS = '';
      db.Setting_Sekolah.NIP_WKS = '';
      db.Setting_Sekolah.TTD_WKS_Mode = 'barcode';
      db.Setting_Sekolah.TTD_WKS_Image_URL = '';
      changed = true;
    }
  }

  return changed;
}

export function saveDb(nextDb?: StarDatabase): void {
  ensureDataDir();
  const target = nextDb || getDb();
  if (!target.Setting_Sekolah.Spreadsheet_URL?.trim()) {
    target.Setting_Sekolah.Spreadsheet_URL = DEFAULT_SETTINGS.Spreadsheet_URL;
  }
  if (!target.Setting_Sekolah.Apps_Script_URL?.trim()) {
    target.Setting_Sekolah.Apps_Script_URL = DEFAULT_SETTINGS.Apps_Script_URL;
  }
  if (!target.Setting_Sekolah.Tahun_Ajaran) target.Setting_Sekolah.Tahun_Ajaran = DEFAULT_SETTINGS.Tahun_Ajaran;
  if (!target.Setting_Sekolah.Semester) target.Setting_Sekolah.Semester = DEFAULT_SETTINGS.Semester;
  syncSharedAdminsFromActiveDb(target.Users);
  ensureSharedAdminsOnDb(target);
  target.Setting_Sekolah.Logo_Sekolah_URL = resolveSchoolLogoUrl(target.Setting_Sekolah.Logo_Sekolah_URL);
  target.Setting_Sekolah.Fonnte_Configured = Boolean(getFonnteToken());
  target.Setting_Sekolah.Admin_Passcode_Configured = hasAdminPasscode();
  target.Setting_Sekolah.Admin_Passcode_Mode = getAdminPasscodeMode();
  target.Setting_Sekolah.Jwt_Configured = true;
  target.Setting_Sekolah.Jwt_Mode = getJwtSecretMode();
  dbCache = target;

  const filename = getDbFileFor(target.Setting_Sekolah.Tahun_Ajaran, target.Setting_Sekolah.Semester);
  const tmpFile = `${filename}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(target), 'utf-8');
  fs.renameSync(tmpFile, filename);

  const defaultTmp = `${DB_FILE}.tmp`;
  fs.writeFileSync(defaultTmp, JSON.stringify(target), 'utf-8');
  fs.renameSync(defaultTmp, DB_FILE);
}

function readSecrets(): ServerSecretStore {
  if (secretCache) return secretCache;
  ensureDataDir();
  if (fs.existsSync(SECRET_FILE)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(SECRET_FILE, 'utf-8')) as Partial<ServerSecretStore>;
      secretCache = {
        fonnteToken: typeof parsed.fonnteToken === 'string' ? parsed.fonnteToken : '',
        jwtSecret: typeof parsed.jwtSecret === 'string' ? parsed.jwtSecret : undefined,
        jwtMode: parsed.jwtMode === 'custom' ? 'custom' : parsed.jwtMode === 'default' ? 'default' : undefined,
        adminPasscodeHash: typeof parsed.adminPasscodeHash === 'string' ? parsed.adminPasscodeHash : undefined,
        adminPasscodeMode:
          parsed.adminPasscodeMode === 'default' ||
          parsed.adminPasscodeMode === 'custom' ||
          parsed.adminPasscodeMode === 'disabled'
            ? parsed.adminPasscodeMode
            : undefined,
      };
      return secretCache;
    } catch {
      secretCache = { fonnteToken: '' };
    }
  } else {
    secretCache = { fonnteToken: '' };
  }
  return secretCache;
}

function writeSecrets(next: ServerSecretStore): void {
  ensureDataDir();
  secretCache = next;
  const tmpFile = `${SECRET_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(secretCache, null, 2), 'utf-8');
  fs.renameSync(tmpFile, SECRET_FILE);
}

export function getFonnteToken(): string {
  const secrets = readSecrets();
  if (secrets.fonnteToken) {
    return secrets.fonnteToken;
  }
  return cleanEnvValue(process.env.FONNTE_TOKEN);
}

export function setFonnteToken(token: string): void {
  const secrets = readSecrets();
  writeSecrets({ ...secrets, fonnteToken: token.trim() });
  const db = getDb();
  db.Setting_Sekolah.Fonnte_Configured = Boolean(getFonnteToken());
  saveDb(db);
}

export function getJwtSecretMode(): 'env' | 'custom' | 'default' {
  const secrets = readSecrets();
  if (secrets.jwtMode === 'custom' && secrets.jwtSecret) return 'custom';
  if (cleanEnvValue(process.env.JWT_SECRET)) return 'env';
  return 'default';
}

export function getJwtSecret(): string {
  const secrets = readSecrets();
  if (secrets.jwtMode === 'custom' && secrets.jwtSecret) {
    return secrets.jwtSecret;
  }
  const envJwt = cleanEnvValue(process.env.JWT_SECRET);
  if (envJwt) {
    return envJwt;
  }
  if (secrets.jwtSecret) {
    return secrets.jwtSecret;
  }
  const generatedDefault = crypto.randomBytes(32).toString('hex');
  writeSecrets({ ...secrets, jwtSecret: generatedDefault, jwtMode: 'default' });
  return generatedDefault;
}

export function setJwtSecret(customSecret: string): void {
  const secrets = readSecrets();
  const trimmed = customSecret.trim();
  if (!trimmed) {
    const generatedDefault = crypto.randomBytes(32).toString('hex');
    writeSecrets({ ...secrets, jwtSecret: generatedDefault, jwtMode: 'default' });
  } else {
    writeSecrets({ ...secrets, jwtSecret: trimmed, jwtMode: 'custom' });
  }
  if (dbCache) {
    dbCache.Setting_Sekolah.Jwt_Configured = true;
    dbCache.Setting_Sekolah.Jwt_Mode = getJwtSecretMode();
  }
}

function ensureDefaultAdminPasscode(): ServerSecretStore {
  const secrets = readSecrets();
  if (cleanEnvValue(process.env.ADMIN_PASSCODE)) return secrets;
  if (secrets.adminPasscodeMode !== 'disabled' && !secrets.adminPasscodeHash) {
    const next: ServerSecretStore = {
      ...secrets,
      adminPasscodeHash: hashPassword(DEFAULT_ADMIN_PASSCODE),
      adminPasscodeMode: 'default',
    };
    writeSecrets(next);
    return next;
  }
  return secrets;
}

export function getAdminPasscodeMode(): 'env' | 'default' | 'custom' | 'disabled' {
  if (cleanEnvValue(process.env.ADMIN_PASSCODE)) return 'env';
  const secrets = ensureDefaultAdminPasscode();
  if (secrets.adminPasscodeMode) return secrets.adminPasscodeMode;
  return secrets.adminPasscodeHash ? 'custom' : 'disabled';
}

export function hasAdminPasscode(): boolean {
  if (cleanEnvValue(process.env.ADMIN_PASSCODE)) return true;
  const secrets = ensureDefaultAdminPasscode();
  return secrets.adminPasscodeMode !== 'disabled' && Boolean(secrets.adminPasscodeHash);
}

export function setAdminPasscode(passcode: string): void {
  const secrets = readSecrets();
  const trimmed = passcode.trim();
  if (!trimmed) {
    const next: ServerSecretStore = { ...secrets, adminPasscodeMode: 'disabled' };
    delete next.adminPasscodeHash;
    writeSecrets(next);
  } else {
    writeSecrets({
      ...secrets,
      adminPasscodeHash: hashPassword(trimmed),
      adminPasscodeMode: trimmed === DEFAULT_ADMIN_PASSCODE ? 'default' : 'custom',
    });
  }
  if (dbCache) {
    dbCache.Setting_Sekolah.Admin_Passcode_Configured = hasAdminPasscode();
    dbCache.Setting_Sekolah.Admin_Passcode_Mode = getAdminPasscodeMode();
    saveDb(dbCache);
  }
}

export function resetAdminPasscodeDefault(): void {
  setAdminPasscode(DEFAULT_ADMIN_PASSCODE);
}

export function verifyAdminPasscode(candidate: string): boolean {
  if (!candidate) return false;
  const secrets = ensureDefaultAdminPasscode();
  if (
    secrets.adminPasscodeMode !== 'disabled' &&
    secrets.adminPasscodeHash &&
    verifyPassword(candidate, secrets.adminPasscodeHash)
  ) {
    return true;
  }
  const envPass = cleanEnvValue(process.env.ADMIN_PASSCODE);
  return Boolean(envPass && candidate === envPass);
}

function parseRolePermissionsInput(raw: unknown): Record<UserRole, PermissionKey[]> | null {
  let obj: unknown = raw;
  if (typeof raw === 'string' && raw.trim()) {
    try {
      obj = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== 'object') return null;
  const src = obj as Partial<Record<UserRole, unknown>>;
  const next = cloneDefaultPermissions();
  const roles: UserRole[] = ['Admin', 'Kepsek', 'WKS', 'Walas', 'Siswa', 'Ortu', 'Guru_Mapel'];
  let touched = false;
  for (const r of roles) {
    if (Array.isArray(src[r])) {
      next[r] = (src[r] as unknown[]).map((p) => String(p) as PermissionKey);
      touched = true;
    }
  }
  if (!touched) return null;
  if (!next.Admin.includes('manage_users')) next.Admin.push('manage_users');
  if (!next.Admin.includes('manage_settings')) next.Admin.push('manage_settings');
  return next;
}

export function getSettingSekolahForSheetsSync(): Omit<SheetSettingSekolah, 'Role_Permissions'> & {
  Role_Permissions: string;
  JWT_Secret: string;
} {
  const db = getDb();
  return {
    ...db.Setting_Sekolah,
    Role_Permissions: JSON.stringify(db.Setting_Sekolah.Role_Permissions),
    JWT_Secret: getJwtSecret(),
  };
}

export function appendActivityLog(db: StarDatabase, entry: ActivityLog): ActivityLog {
  if (!Array.isArray(db.ActivityLogs)) db.ActivityLogs = [];
  db.ActivityLogs.unshift(entry);
  if (db.ActivityLogs.length > MAX_ACTIVITY_LOGS) {
    db.ActivityLogs = db.ActivityLogs.slice(0, MAX_ACTIVITY_LOGS);
  }
  return entry;
}

export function toPublicUser(user: SheetUser): PublicUser {
  const { Password_Hash: _removed, ...rest } = user;
  if (user.Must_Change_Password === undefined) {
    user.Must_Change_Password = verifyPassword(user.Username, user.Password_Hash);
  }
  return {
    ...rest,
    Must_Change_Password: Boolean(user.Must_Change_Password),
  };
}

export function hydrateDatabaseFromSheets(sheetsData: Record<string, unknown[]>): {
  importedCounts: Record<string, number>;
  sheetHasJwtSecret: boolean;
} {
  const db = getDb();
  const importedCounts: Record<string, number> = {};
  let sheetHasJwtSecret = false;

  const rawUserList = [
    ...(Array.isArray(sheetsData.Users) ? sheetsData.Users : []),
    ...(Array.isArray(sheetsData.Users_Siswa) ? sheetsData.Users_Siswa : []),
    ...(Array.isArray(sheetsData.Users_Ortu) ? sheetsData.Users_Ortu : []),
    ...(Array.isArray(sheetsData.Users_Guru) ? sheetsData.Users_Guru : []),
  ];

  if (rawUserList.length > 0) {
    const validRoles = new Set<UserRole>(['Admin', 'Kepsek', 'WKS', 'Walas', 'Siswa', 'Ortu', 'Guru_Mapel']);
    const existingUsersByUsername = new Map(
      db.Users.map((u) => [u.Username.toLowerCase(), u])
    );
    const hydratedUsers: SheetUser[] = [];
    for (const raw of rawUserList) {
      if (!raw || typeof raw !== 'object') continue;
      const r = raw as Record<string, unknown>;
      const rawUsername = String(r.Username || '').trim();
      const role = String(r.Role || '').trim() as UserRole;
      if (!rawUsername || !validRoles.has(role)) continue;
      const { username, nisnNip } = normalizeStudentAccountIdentifiers(
        role,
        rawUsername,
        String(r.NISN_NIP_Terkait || '')
      );
      const prev = existingUsersByUsername.get(username.toLowerCase());
      const rawHash = typeof r.Password_Hash === 'string' ? r.Password_Hash.trim() : '';
      let passwordHash = '';
      if (rawHash.includes(':') && rawHash.length > 24) {
        passwordHash = rawHash;
      } else if (rawHash.length >= 6) {
        passwordHash = hashPassword(rawHash);
      } else if (prev?.Password_Hash) {
        passwordHash = prev.Password_Hash;
      } else {
        continue;
      }
      const mustChangeRaw = r.Must_Change_Password;
      const mustChange =
        mustChangeRaw === true ||
        String(mustChangeRaw || '').trim().toUpperCase() === 'TRUE'
          ? true
          : mustChangeRaw === false ||
              String(mustChangeRaw || '').trim().toUpperCase() === 'FALSE'
            ? false
            : prev?.Must_Change_Password !== undefined
              ? Boolean(prev.Must_Change_Password)
              : verifyPassword(username, passwordHash);
      hydratedUsers.push({
        Username: username,
        Password_Hash: passwordHash,
        Role: role,
        NISN_NIP_Terkait: nisnNip,
        No_HP: String(r.No_HP || '').trim().replace(/^'/, ''),
        Nama_Lengkap: String(r.Nama_Lengkap || username).trim(),
        Must_Change_Password: mustChange,
      });
    }
    if (!hydratedUsers.some((u) => u.Role === 'Admin')) {
      for (const prevAdmin of db.Users.filter((u) => u.Role === 'Admin')) {
        hydratedUsers.unshift(prevAdmin);
      }
    }
    if (hydratedUsers.length > 0) {
      db.Users = dedupeByKey(hydratedUsers, (u) => u.Username.toLowerCase());
      importedCounts.Users = db.Users.length;
    }
  }

  if (Array.isArray(sheetsData.Siswa) && sheetsData.Siswa.length > 0) {
    db.Siswa = dedupeByKey(
      sheetsData.Siswa.map((raw) => {
        const r = raw as Record<string, unknown>;
        const rawNisn = String(r.NISN || '').trim().replace(/^'/, '');
        const nisn = formatNisn(rawNisn) || rawNisn;
        const rawOrtuLogin = String(r.NISN_Ortu_Login || nisn).trim().replace(/^'/, '');
        const nisnOrtu = /^\d+$/.test(rawOrtuLogin) ? formatNisn(rawOrtuLogin) || nisn : rawOrtuLogin || nisn;
        return {
          NISN: nisn,
          Nama: String(r.Nama || '').trim(),
          Kelas: String(r.Kelas || '').trim(),
          No_HP_Ortu: String(r.No_HP_Ortu || '').trim().replace(/^'/, ''),
          NISN_Ortu_Login: nisnOrtu,
          Fingerprint_ID: String(r.Fingerprint_ID || '').trim().replace(/^'/, ''),
          Fingerprint_Template_JSON: String(r.Fingerprint_Template_JSON || ''),
          QR_Code_Data: String(r.QR_Code_Data || `STAR:${nisn}`),
        };
      }).filter((s) => s.NISN),
      (s) => s.NISN
    );
    importedCounts.Siswa = db.Siswa.length;
  }

  if (Array.isArray(sheetsData.Guru) && sheetsData.Guru.length > 0) {
    const prevGuruByKey = new Map(db.Guru.map((g) => [getGuruIdentityKey(g), g]));
    db.Guru = dedupeByKey(
      sheetsData.Guru.map((raw) => {
        const r = raw as Record<string, unknown>;
        const record: SheetGuru = {
          NIP: normalizeGuruNip(r.NIP),
          Nama_Guru: String(r.Nama_Guru || '').trim(),
          Role_Guru: (String(r.Role_Guru || 'Mapel') as SheetGuru['Role_Guru']),
          Kelas_Wali: String(r.Kelas_Wali || '').trim(),
          Mata_Pelajaran: String(r.Mata_Pelajaran || '').trim(),
          No_HP_Guru: String(r.No_HP_Guru || '').trim().replace(/^'/, ''),
        };
        const prev = prevGuruByKey.get(getGuruIdentityKey(record));
        const rawMode = String(r.TTD_Mode || '').trim().toLowerCase();
        const rawImg = typeof r.TTD_Image_URL === 'string' ? r.TTD_Image_URL.trim() : '';
        record.TTD_Image_URL = rawImg.startsWith('data:image/') ? rawImg : (prev?.TTD_Image_URL || '');
        record.TTD_Mode = rawMode === 'image' && record.TTD_Image_URL ? 'image' : rawMode === 'barcode' ? 'barcode' : (prev?.TTD_Mode || 'barcode');
        return record;
      }).filter((g) => g.Nama_Guru || g.NIP),
      getGuruIdentityKey
    );
    importedCounts.Guru = db.Guru.length;
  }

  if (Array.isArray(sheetsData.Kelas) && sheetsData.Kelas.length > 0) {
    db.Kelas = dedupeByKey(
      sheetsData.Kelas.map((raw) => {
        const r = raw as Record<string, unknown>;
        return {
          Nama_Kelas: String(r.Nama_Kelas || '').trim(),
          Tingkat: String(r.Tingkat || 'X').trim(),
          Wali_Kelas_NIP: String(r.Wali_Kelas_NIP || '').trim().replace(/^'/, ''),
          Kapasitas: Number(r.Kapasitas) || 36,
        };
      }).filter((k) => k.Nama_Kelas),
      (k) => k.Nama_Kelas.toLowerCase()
    );
    importedCounts.Kelas = db.Kelas.length;
  }

  if (Array.isArray(sheetsData.Presensi) && sheetsData.Presensi.length > 0) {
    db.Presensi = dedupeByKey(
      sheetsData.Presensi.map((raw, idx) => {
        const r = raw as Record<string, unknown>;
        const rawNisn = String(r.NISN || '').trim().replace(/^'/, '');
        return {
          ID: String(r.ID || `PRS-PULL-${idx}`),
          Tanggal: String(r.Tanggal || '').slice(0, 10),
          NISN: formatNisn(rawNisn) || rawNisn,
          Nama: String(r.Nama || '').trim(),
          Kelas: String(r.Kelas || '').trim(),
          Jam_Masuk: String(r.Jam_Masuk || '-'),
          Jam_Pulang: String(r.Jam_Pulang || ''),
          Status: (String(r.Status || 'Hadir') as SheetPresensi['Status']),
          Foto_Bukti_URL: String(r.Foto_Bukti_URL || ''),
          Latitude: Number(r.Latitude) || db.Setting_Sekolah.Latitude_Sekolah,
          Longitude: Number(r.Longitude) || db.Setting_Sekolah.Longitude_Sekolah,
          Jarak_Meter: Number(r.Jarak_Meter) || 0,
          Metode: String(r.Metode || 'Google Sheets'),
          Mata_Pelajaran: String(r.Mata_Pelajaran || '').trim() || undefined,
          Dicatat_Oleh: String(r.Dicatat_Oleh || '').trim() || undefined,
          Alasan_Terlambat: String(r.Alasan_Terlambat || '').trim() || undefined,
        };
      }).filter((p) => p.NISN && p.Tanggal),
      (p) => p.ID
    );
    importedCounts.Presensi = db.Presensi.length;
  }

  if (Array.isArray(sheetsData.Izin) && sheetsData.Izin.length > 0) {
    db.Izin = dedupeByKey(
      sheetsData.Izin.map((raw, idx) => {
        const r = raw as Record<string, unknown>;
        const tipe = r.Tipe_Pemohon === 'Guru' ? 'Guru' : 'Siswa';
        const rawId = String(r.NISN || '').trim().replace(/^'/, '');
        return {
          ID: String(r.ID || `IZN-PULL-${idx}`),
          Tanggal: String(r.Tanggal || '').slice(0, 10),
          NISN: tipe === 'Guru' ? rawId : formatNisn(rawId) || rawId,
          Nama: String(r.Nama || '').trim(),
          Kelas: String(r.Kelas || '').trim(),
          Jenis: r.Jenis === 'Sakit' ? 'Sakit' : 'Izin',
          Alasan: String(r.Alasan || ''),
          Bukti_Foto_URL: String(r.Bukti_Foto_URL || ''),
          Status_Approve: (String(r.Status_Approve || 'Pending') as SheetIzin['Status_Approve']),
          Diapprove_Oleh: String(r.Diapprove_Oleh || ''),
          Durasi_Hari: Number(r.Durasi_Hari) || 1,
          Tipe_Pemohon: tipe,
        };
      }),
      (i) => i.ID
    );
    importedCounts.Izin = db.Izin.length;
  }

  if (Array.isArray(sheetsData.Pelanggaran) && sheetsData.Pelanggaran.length > 0) {
    db.Pelanggaran = dedupeByKey(
      sheetsData.Pelanggaran.map((raw, idx) => {
        const r = raw as Record<string, unknown>;
        const rawNisn = String(r.NISN || '').trim().replace(/^'/, '');
        return {
          ID: String(r.ID || `PLG-PULL-${idx}`),
          Tanggal: String(r.Tanggal || '').slice(0, 10),
          NISN: formatNisn(rawNisn) || rawNisn,
          Nama: String(r.Nama || '').trim(),
          Kelas: String(r.Kelas || '').trim(),
          Jenis_Pelanggaran: r.Jenis_Pelanggaran === 'Alpa' ? 'Alpa' : 'Terlambat',
          Keterangan: String(r.Keterangan || ''),
          Tindak_Lanjut: String(r.Tindak_Lanjut || ''),
        };
      }),
      (p) => p.ID
    );
    importedCounts.Pelanggaran = db.Pelanggaran.length;
  }

  const rawWaLogs = Array.isArray(sheetsData.Log_WA)
    ? sheetsData.Log_WA
    : Array.isArray(sheetsData.WhatsAppLogs)
      ? sheetsData.WhatsAppLogs
      : [];
  if (rawWaLogs.length > 0) {
    db.WhatsAppLogs = dedupeByKey(
      rawWaLogs.map((raw, idx) => {
        const r = raw as Record<string, unknown>;
        const stRaw = String(r.Status || 'Terkirim');
        const status: WhatsAppLog['Status'] =
          stRaw === 'Gagal' ? 'Gagal' : stRaw === 'Simulasi' ? 'Simulasi' : 'Terkirim';
        return {
          ID: String(r.ID || `WA-PULL-${idx}`),
          Timestamp: String(r.Timestamp || new Date().toISOString()),
          Target_HP: String(r.Target_HP || '').trim().replace(/^'/, ''),
          Nama_Penerima: String(r.Nama_Penerima || ''),
          Jenis: String(r.Jenis || 'Notifikasi'),
          Pesan: String(r.Pesan || ''),
          Status: status,
          Detail: String(r.Detail || ''),
        };
      }),
      (w) => w.ID
    );
    importedCounts.Log_WA = db.WhatsAppLogs.length;
  }

  const rawActivityLogs = Array.isArray(sheetsData.Log_Aktivitas)
    ? sheetsData.Log_Aktivitas
    : Array.isArray(sheetsData.ActivityLogs)
      ? sheetsData.ActivityLogs
      : [];
  if (rawActivityLogs.length > 0) {
    db.ActivityLogs = dedupeByKey(
      rawActivityLogs.map((raw, idx) => {
        const r = raw as Record<string, unknown>;
        return {
          ID: String(r.ID || `ACT-PULL-${idx}`),
          Timestamp: String(r.Timestamp || new Date().toISOString()),
          Username: String(r.Username || '').trim().replace(/^'/, ''),
          Nama: String(r.Nama || ''),
          Role: (String(r.Role || 'System') as ActivityLog['Role']),
          Kategori: (String(r.Kategori || 'Database') as ActivityLog['Kategori']),
          Aksi: String(r.Aksi || ''),
          Detail: String(r.Detail || ''),
        };
      }),
      (a) => a.ID
    ).slice(0, MAX_ACTIVITY_LOGS);
    importedCounts.Log_Aktivitas = db.ActivityLogs.length;
  }

  if (Array.isArray(sheetsData.Setting_Sekolah) && sheetsData.Setting_Sekolah.length > 0) {
    const rawSetting = sheetsData.Setting_Sekolah[0];
    if (rawSetting && typeof rawSetting === 'object') {
      const r = rawSetting as Record<string, unknown>;
      const nextSettings = { ...db.Setting_Sekolah };
      if (typeof r.Nama_Sekolah === 'string' && r.Nama_Sekolah.trim()) nextSettings.Nama_Sekolah = r.Nama_Sekolah.trim();
      if (typeof r.Alamat_Sekolah === 'string' && r.Alamat_Sekolah.trim()) nextSettings.Alamat_Sekolah = r.Alamat_Sekolah.trim();
      if (Number.isFinite(Number(r.Latitude_Sekolah)) && Number(r.Latitude_Sekolah) !== 0) {
        nextSettings.Latitude_Sekolah = Number(r.Latitude_Sekolah);
      }
      if (Number.isFinite(Number(r.Longitude_Sekolah)) && Number(r.Longitude_Sekolah) !== 0) {
        nextSettings.Longitude_Sekolah = Number(r.Longitude_Sekolah);
      }
      if (Number.isFinite(Number(r.Radius_Meter)) && Number(r.Radius_Meter) >= 20) {
        nextSettings.Radius_Meter = Number(r.Radius_Meter);
      }
      if (typeof r.Jam_Batas_Terlambat === 'string' && r.Jam_Batas_Terlambat.trim()) {
        nextSettings.Jam_Batas_Terlambat = r.Jam_Batas_Terlambat.trim().replace(/^'/, '');
      }
      if (typeof r.Jam_Pulang_Min === 'string' && r.Jam_Pulang_Min.trim()) {
        nextSettings.Jam_Pulang_Min = r.Jam_Pulang_Min.trim().replace(/^'/, '');
      }
      if (typeof r.Auto_WA_Presensi_Ortu === 'boolean') {
        nextSettings.Auto_WA_Presensi_Ortu = r.Auto_WA_Presensi_Ortu;
      } else if (typeof r.Auto_WA_Presensi_Ortu === 'string' && r.Auto_WA_Presensi_Ortu.trim()) {
        nextSettings.Auto_WA_Presensi_Ortu =
          r.Auto_WA_Presensi_Ortu.trim().toUpperCase() === 'TRUE' ||
          r.Auto_WA_Presensi_Ortu.trim() === '1';
      }
      if (Number.isFinite(Number(r.Auto_Sync_Interval_Min)) && Number(r.Auto_Sync_Interval_Min) >= 0) {
        nextSettings.Auto_Sync_Interval_Min = Number(r.Auto_Sync_Interval_Min);
      }
      if (typeof r.Logo_Sekolah_URL === 'string' && r.Logo_Sekolah_URL.trim()) {
        nextSettings.Logo_Sekolah_URL = resolveSchoolLogoUrl(r.Logo_Sekolah_URL.trim());
      }
      if (typeof r.Banner_Sekolah_URL === 'string' && r.Banner_Sekolah_URL.trim()) {
        nextSettings.Banner_Sekolah_URL = r.Banner_Sekolah_URL.trim();
      }
      if (typeof r.Nama_Kepsek === 'string' && r.Nama_Kepsek.trim()) nextSettings.Nama_Kepsek = r.Nama_Kepsek.trim();
      if (typeof r.NIP_Kepsek === 'string') nextSettings.NIP_Kepsek = r.NIP_Kepsek.trim().replace(/^'/, '');
      if (typeof r.TTD_Kepsek_Image_URL === 'string' && r.TTD_Kepsek_Image_URL.trim().startsWith('data:image/')) {
        nextSettings.TTD_Kepsek_Image_URL = r.TTD_Kepsek_Image_URL.trim();
      }
      if (typeof r.TTD_Kepsek_Mode === 'string') {
        nextSettings.TTD_Kepsek_Mode =
          r.TTD_Kepsek_Mode.trim().toLowerCase() === 'image' && nextSettings.TTD_Kepsek_Image_URL
            ? 'image'
            : 'barcode';
      }
      if (typeof r.Nama_WKS === 'string' && r.Nama_WKS.trim()) nextSettings.Nama_WKS = r.Nama_WKS.trim();
      if (typeof r.NIP_WKS === 'string') nextSettings.NIP_WKS = r.NIP_WKS.trim().replace(/^'/, '');
      if (typeof r.TTD_WKS_Image_URL === 'string' && r.TTD_WKS_Image_URL.trim().startsWith('data:image/')) {
        nextSettings.TTD_WKS_Image_URL = r.TTD_WKS_Image_URL.trim();
      }
      if (typeof r.TTD_WKS_Mode === 'string') {
        nextSettings.TTD_WKS_Mode =
          r.TTD_WKS_Mode.trim().toLowerCase() === 'image' && nextSettings.TTD_WKS_Image_URL
            ? 'image'
            : 'barcode';
      }
      if (typeof r.TTD_Barcode_Aktif === 'boolean') {
        nextSettings.TTD_Barcode_Aktif = r.TTD_Barcode_Aktif;
      } else if (typeof r.TTD_Barcode_Aktif === 'string' && r.TTD_Barcode_Aktif.trim()) {
        nextSettings.TTD_Barcode_Aktif = r.TTD_Barcode_Aktif.trim().toUpperCase() !== 'FALSE';
      }
      const parsedPerms = parseRolePermissionsInput(r.Role_Permissions);
      if (parsedPerms) {
        nextSettings.Role_Permissions = parsedPerms;
      }
      db.Setting_Sekolah = nextSettings;
      importedCounts.Setting_Sekolah = 1;

      const sheetJwt = typeof r.JWT_Secret === 'string' ? r.JWT_Secret.trim() : '';
      if (sheetJwt.length >= 16) {
        sheetHasJwtSecret = true;
        const secrets = readSecrets();
        if (!cleanEnvValue(process.env.JWT_SECRET) && secrets.jwtMode !== 'custom' && secrets.jwtSecret !== sheetJwt) {
          writeSecrets({ ...secrets, jwtSecret: sheetJwt, jwtMode: 'default' });
        }
      }
    }
  }

  syncDerivedKelas(db);
  syncDerivedPejabatFromGuru(db);
  saveDb(db);
  return { importedCounts, sheetHasJwtSecret };
}

export function restoreDatabaseFromBackup(payload: {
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
  WhatsAppLogs?: unknown[];
  Log_WA?: unknown[];
  ActivityLogs?: unknown[];
  Log_Aktivitas?: unknown[];
  defaultNewUserPassword?: string;
}): { restoredCounts: Record<string, number> } {
  const currentDb = getDb();
  const existingUsersByUsername = new Map(
    currentDb.Users.map((u) => [u.Username.toLowerCase(), u])
  );
  const restoredCounts: Record<string, number> = {};

  const rawUserPayload = [
    ...(Array.isArray(payload.Users) ? payload.Users : []),
    ...(Array.isArray(payload.Users_Siswa) ? payload.Users_Siswa : []),
    ...(Array.isArray(payload.Users_Ortu) ? payload.Users_Ortu : []),
    ...(Array.isArray(payload.Users_Guru) ? payload.Users_Guru : []),
  ];

  if (rawUserPayload.length > 0) {
    const validRoles = new Set<UserRole>(['Admin', 'Kepsek', 'WKS', 'Walas', 'Siswa', 'Ortu', 'Guru_Mapel']);
    const fallbackPass =
      payload.defaultNewUserPassword && payload.defaultNewUserPassword.length >= 6
        ? payload.defaultNewUserPassword
        : null;
    const restoredUsers: SheetUser[] = [];
    for (const raw of rawUserPayload) {
      if (!raw || typeof raw !== 'object') continue;
      const r = raw as Record<string, unknown>;
      const rawUsername = String(r.Username || '').trim();
      const role = String(r.Role || '').trim() as UserRole;
      if (!rawUsername || !validRoles.has(role)) continue;
      const { username, nisnNip } = normalizeStudentAccountIdentifiers(
        role,
        rawUsername,
        String(r.NISN_NIP_Terkait || '')
      );
      const prev = existingUsersByUsername.get(username.toLowerCase());
      const rawHash = typeof r.Password_Hash === 'string' ? r.Password_Hash.trim() : '';
      let passwordHash = '';
      if (rawHash.includes(':') && rawHash.length > 24) {
        passwordHash = rawHash;
      } else if (prev?.Password_Hash) {
        passwordHash = prev.Password_Hash;
      } else if (fallbackPass) {
        passwordHash = hashPassword(fallbackPass);
      } else {
        continue;
      }
      const mustChangeRaw = r.Must_Change_Password;
      const mustChange =
        mustChangeRaw === true ||
        String(mustChangeRaw || '').trim().toUpperCase() === 'TRUE' ||
        (mustChangeRaw === undefined && Boolean(prev?.Must_Change_Password));
      restoredUsers.push({
        Username: username,
        Password_Hash: passwordHash,
        Role: role,
        NISN_NIP_Terkait: nisnNip,
        No_HP: String(r.No_HP || '').trim().replace(/^'/, ''),
        Nama_Lengkap: String(r.Nama_Lengkap || username).trim(),
        Must_Change_Password: mustChange,
      });
    }
    // Never remove all Admins accidentally
    if (!restoredUsers.some((u) => u.Role === 'Admin')) {
      for (const prevAdmin of currentDb.Users.filter((u) => u.Role === 'Admin')) {
        restoredUsers.unshift(prevAdmin);
      }
    }
    if (restoredUsers.length > 0) {
      currentDb.Users = restoredUsers;
      restoredCounts.Users = restoredUsers.length;
    }
  }

  const rawWaLogs = Array.isArray(payload.Log_WA)
    ? payload.Log_WA
    : Array.isArray(payload.WhatsAppLogs)
      ? payload.WhatsAppLogs
      : [];
  const rawActivityLogs = Array.isArray(payload.Log_Aktivitas)
    ? payload.Log_Aktivitas
    : Array.isArray(payload.ActivityLogs)
      ? payload.ActivityLogs
      : [];

  // Re-use sheet hydrator for Siswa, Guru, Kelas, Presensi, Izin, Pelanggaran, Log_WA, Log_Aktivitas
  const { importedCounts } = hydrateDatabaseFromSheets({
    Siswa: Array.isArray(payload.Siswa) ? payload.Siswa : [],
    Guru: Array.isArray(payload.Guru) ? payload.Guru : [],
    Kelas: Array.isArray(payload.Kelas) ? payload.Kelas : [],
    Presensi: Array.isArray(payload.Presensi) ? payload.Presensi : [],
    Izin: Array.isArray(payload.Izin) ? payload.Izin : [],
    Pelanggaran: Array.isArray(payload.Pelanggaran) ? payload.Pelanggaran : [],
    Log_WA: rawWaLogs,
    Log_Aktivitas: rawActivityLogs,
  });
  Object.assign(restoredCounts, importedCounts);

  const dbAfter = getDb();
  const settingObj = Array.isArray(payload.Setting_Sekolah)
    ? payload.Setting_Sekolah[0]
    : payload.Setting_Sekolah;
  if (settingObj && typeof settingObj === 'object') {
    const s = settingObj as Record<string, unknown>;
    const nextSettings = { ...dbAfter.Setting_Sekolah };
    if (typeof s.Nama_Sekolah === 'string' && s.Nama_Sekolah.trim()) nextSettings.Nama_Sekolah = s.Nama_Sekolah.trim();
    if (typeof s.Alamat_Sekolah === 'string' && s.Alamat_Sekolah.trim()) nextSettings.Alamat_Sekolah = s.Alamat_Sekolah.trim();
    if (Number.isFinite(Number(s.Latitude_Sekolah))) nextSettings.Latitude_Sekolah = Number(s.Latitude_Sekolah);
    if (Number.isFinite(Number(s.Longitude_Sekolah))) nextSettings.Longitude_Sekolah = Number(s.Longitude_Sekolah);
    if (Number.isFinite(Number(s.Radius_Meter)) && Number(s.Radius_Meter) >= 20) {
      nextSettings.Radius_Meter = Number(s.Radius_Meter);
    }
    if (typeof s.Jam_Batas_Terlambat === 'string' && s.Jam_Batas_Terlambat.trim()) {
      nextSettings.Jam_Batas_Terlambat = s.Jam_Batas_Terlambat.trim();
    }
    if (typeof s.Jam_Pulang_Min === 'string' && s.Jam_Pulang_Min.trim()) {
      nextSettings.Jam_Pulang_Min = s.Jam_Pulang_Min.trim();
    }
    nextSettings.Spreadsheet_URL = dbAfter.Setting_Sekolah.Spreadsheet_URL || DEFAULT_SPREADSHEET_URL;
    nextSettings.Apps_Script_URL = dbAfter.Setting_Sekolah.Apps_Script_URL || DEFAULT_APPS_SCRIPT_URL;
    if (typeof s.Nama_Kepsek === 'string' && s.Nama_Kepsek.trim()) nextSettings.Nama_Kepsek = s.Nama_Kepsek.trim();
    if (typeof s.NIP_Kepsek === 'string') nextSettings.NIP_Kepsek = s.NIP_Kepsek.trim();
    if (typeof s.TTD_Kepsek_Image_URL === 'string') nextSettings.TTD_Kepsek_Image_URL = s.TTD_Kepsek_Image_URL.trim();
    if (s.TTD_Kepsek_Mode === 'image' || s.TTD_Kepsek_Mode === 'barcode') nextSettings.TTD_Kepsek_Mode = s.TTD_Kepsek_Mode;
    if (typeof s.Nama_WKS === 'string' && s.Nama_WKS.trim()) nextSettings.Nama_WKS = s.Nama_WKS.trim();
    if (typeof s.NIP_WKS === 'string') nextSettings.NIP_WKS = s.NIP_WKS.trim();
    if (typeof s.TTD_WKS_Image_URL === 'string') nextSettings.TTD_WKS_Image_URL = s.TTD_WKS_Image_URL.trim();
    if (s.TTD_WKS_Mode === 'image' || s.TTD_WKS_Mode === 'barcode') nextSettings.TTD_WKS_Mode = s.TTD_WKS_Mode;
    if (typeof s.TTD_Barcode_Aktif === 'boolean') nextSettings.TTD_Barcode_Aktif = s.TTD_Barcode_Aktif;
    if (Number.isFinite(Number(s.Auto_Sync_Interval_Min)) && Number(s.Auto_Sync_Interval_Min) >= 0) {
      nextSettings.Auto_Sync_Interval_Min = Number(s.Auto_Sync_Interval_Min);
    }
    if (typeof s.Logo_Sekolah_URL === 'string' && s.Logo_Sekolah_URL.trim()) {
      nextSettings.Logo_Sekolah_URL = s.Logo_Sekolah_URL.trim();
    }
    if (typeof s.Banner_Sekolah_URL === 'string' && s.Banner_Sekolah_URL.trim()) {
      nextSettings.Banner_Sekolah_URL = s.Banner_Sekolah_URL.trim();
    }
    const parsedPerms = parseRolePermissionsInput(s.Role_Permissions);
    if (parsedPerms) {
      nextSettings.Role_Permissions = parsedPerms;
    }
    dbAfter.Setting_Sekolah = nextSettings;
    restoredCounts.Setting_Sekolah = 1;
  }

  syncDerivedPejabatFromGuru(dbAfter);
  saveDb(dbAfter);
  return { restoredCounts };
}

function isoDateDaysAgo(daysAgo: number): string {
  return wibTodayISO(daysAgo);
}

export function seedSampleSchoolDataset(): {
  usersAdded: number;
  siswaAdded: number;
  guruAdded: number;
  kelasAdded: number;
  presensiAdded: number;
  izinAdded: number;
  pelanggaranAdded: number;
  waLogsAdded: number;
} {
  const db = getDb();

  const sampleGuru: SheetGuru[] = [
    {
      NIP: '197504122001121003',
      Nama_Guru: 'Dr. Yohanes Adi Wijaya, M.Pd.',
      Role_Guru: 'Kepsek',
      Kelas_Wali: '',
      Mata_Pelajaran: 'Manajemen Pendidikan',
      No_HP_Guru: '628121000001',
    },
    {
      NIP: '198108202006042011',
      Nama_Guru: 'Maria Magdalena Sari, S.Pd.',
      Role_Guru: 'WKS',
      Kelas_Wali: '',
      Mata_Pelajaran: 'Bimbingan Konseling',
      No_HP_Guru: '628121000002',
    },
    {
      NIP: '198703152010011008',
      Nama_Guru: 'Ignatius Budi Santoso, S.Si.',
      Role_Guru: 'Walas',
      Kelas_Wali: 'XII.A',
      Mata_Pelajaran: 'Fisika',
      No_HP_Guru: '628121000003',
    },
    {
      NIP: '199011042014022005',
      Nama_Guru: 'Theresia Ratna Dewi, M.Pd.',
      Role_Guru: 'Walas',
      Kelas_Wali: 'XI.A',
      Mata_Pelajaran: 'Ekonomi',
      No_HP_Guru: '628121000004',
    },
    {
      NIP: '199305192018031002',
      Nama_Guru: 'Antonius Hendra Kusuma, S.Kom.',
      Role_Guru: 'Mapel',
      Kelas_Wali: '',
      Mata_Pelajaran: 'Informatika',
      No_HP_Guru: '628121000005',
    },
  ];

  const sampleSiswa: SheetSiswa[] = [
    {
      NISN: '0071234501',
      Nama: 'Clara Anastasia Putri',
      Kelas: 'XII.A',
      No_HP_Ortu: '628131111001',
      NISN_Ortu_Login: '0071234501',
      Fingerprint_ID: '',
      Fingerprint_Template_JSON: '',
      QR_Code_Data: 'STAR:0071234501',
    },
    {
      NISN: '0071234502',
      Nama: 'Gabriel Rafael Pratama',
      Kelas: 'XII.B',
      No_HP_Ortu: '628131111002',
      NISN_Ortu_Login: '0071234502',
      Fingerprint_ID: '',
      Fingerprint_Template_JSON: '',
      QR_Code_Data: 'STAR:0071234502',
    },
    {
      NISN: '0071234503',
      Nama: 'Benedictus Kevin Wijaya',
      Kelas: 'XII.C',
      No_HP_Ortu: '628131111003',
      NISN_Ortu_Login: '0071234503',
      Fingerprint_ID: '',
      Fingerprint_Template_JSON: '',
      QR_Code_Data: 'STAR:0071234503',
    },
    {
      NISN: '0071234504',
      Nama: 'Angela Felicia Hartono',
      Kelas: 'XII.D',
      No_HP_Ortu: '628131111004',
      NISN_Ortu_Login: '0071234504',
      Fingerprint_ID: '',
      Fingerprint_Template_JSON: '',
      QR_Code_Data: 'STAR:0071234504',
    },
    {
      NISN: '0071234505',
      Nama: 'Dionisius Arga Nugroho',
      Kelas: 'XII.E',
      No_HP_Ortu: '628131111005',
      NISN_Ortu_Login: '0071234505',
      Fingerprint_ID: '',
      Fingerprint_Template_JSON: '',
      QR_Code_Data: 'STAR:0071234505',
    },
    {
      NISN: '0082234506',
      Nama: 'Veronika Michelle Tan',
      Kelas: 'XI.A',
      No_HP_Ortu: '628131111006',
      NISN_Ortu_Login: '0082234506',
      Fingerprint_ID: '',
      Fingerprint_Template_JSON: '',
      QR_Code_Data: 'STAR:0082234506',
    },
    {
      NISN: '0082234507',
      Nama: 'Michael Stefanus Gunawan',
      Kelas: 'XI.B',
      No_HP_Ortu: '628131111007',
      NISN_Ortu_Login: '0082234507',
      Fingerprint_ID: '',
      Fingerprint_Template_JSON: '',
      QR_Code_Data: 'STAR:0082234507',
    },
    {
      NISN: '0082234508',
      Nama: 'Elisabeth Nadia Kusuma',
      Kelas: 'XI.C',
      No_HP_Ortu: '628131111008',
      NISN_Ortu_Login: '0082234508',
      Fingerprint_ID: '',
      Fingerprint_Template_JSON: '',
      QR_Code_Data: 'STAR:0082234508',
    },
    {
      NISN: '0093234509',
      Nama: 'Christophorus Evan Susilo',
      Kelas: 'X.A',
      No_HP_Ortu: '628131111009',
      NISN_Ortu_Login: '0093234509',
      Fingerprint_ID: '',
      Fingerprint_Template_JSON: '',
      QR_Code_Data: 'STAR:0093234509',
    },
    {
      NISN: '0093234510',
      Nama: 'Agnes Gabriella Halim',
      Kelas: 'X.B',
      No_HP_Ortu: '628131111010',
      NISN_Ortu_Login: '0093234510',
      Fingerprint_ID: '',
      Fingerprint_Template_JSON: '',
      QR_Code_Data: 'STAR:0093234510',
    },
  ];

  // Akun pengguna tidak dibuat otomatis saat memuat data percobaan;
  // Admin membuat akun melalui tombol Generate Massal Akun.
  const usersAdded = 0;

  let guruAdded = 0;
  for (const g of sampleGuru) {
    if (!db.Guru.some((existing) => existing.NIP === g.NIP)) {
      db.Guru.push(g);
      guruAdded += 1;
    }
  }

  let siswaAdded = 0;
  for (const s of sampleSiswa) {
    if (!db.Siswa.some((existing) => existing.NISN === s.NISN)) {
      db.Siswa.push(s);
      siswaAdded += 1;
    }
  }

  const sampleKelas: SheetKelas[] = [
    { Nama_Kelas: 'X.A', Tingkat: 'X', Wali_Kelas_NIP: '', Kapasitas: 36 },
    { Nama_Kelas: 'X.B', Tingkat: 'X', Wali_Kelas_NIP: '', Kapasitas: 36 },
    { Nama_Kelas: 'X.C', Tingkat: 'X', Wali_Kelas_NIP: '', Kapasitas: 36 },
    { Nama_Kelas: 'X.D', Tingkat: 'X', Wali_Kelas_NIP: '', Kapasitas: 36 },
    { Nama_Kelas: 'X.E', Tingkat: 'X', Wali_Kelas_NIP: '', Kapasitas: 36 },
    { Nama_Kelas: 'XI.A', Tingkat: 'XI', Wali_Kelas_NIP: '199011042014022005', Kapasitas: 36 },
    { Nama_Kelas: 'XI.B', Tingkat: 'XI', Wali_Kelas_NIP: '', Kapasitas: 36 },
    { Nama_Kelas: 'XI.C', Tingkat: 'XI', Wali_Kelas_NIP: '', Kapasitas: 36 },
    { Nama_Kelas: 'XI.D', Tingkat: 'XI', Wali_Kelas_NIP: '', Kapasitas: 36 },
    { Nama_Kelas: 'XI.E', Tingkat: 'XI', Wali_Kelas_NIP: '', Kapasitas: 36 },
    { Nama_Kelas: 'XII.A', Tingkat: 'XII', Wali_Kelas_NIP: '198703152010011008', Kapasitas: 36 },
    { Nama_Kelas: 'XII.B', Tingkat: 'XII', Wali_Kelas_NIP: '', Kapasitas: 36 },
    { Nama_Kelas: 'XII.C', Tingkat: 'XII', Wali_Kelas_NIP: '', Kapasitas: 36 },
    { Nama_Kelas: 'XII.D', Tingkat: 'XII', Wali_Kelas_NIP: '', Kapasitas: 36 },
    { Nama_Kelas: 'XII.E', Tingkat: 'XII', Wali_Kelas_NIP: '', Kapasitas: 36 },
  ];
  let kelasAdded = 0;
  for (const k of sampleKelas) {
    if (!db.Kelas.some((existing) => existing.Nama_Kelas === k.Nama_Kelas)) {
      db.Kelas.push(k);
      kelasAdded += 1;
    }
  }
  syncDerivedKelas(db);

  let presensiAdded = 0;
  const statuses: Array<'Hadir' | 'Terlambat' | 'Izin' | 'Sakit' | 'Alpa'> = [
    'Hadir',
    'Hadir',
    'Hadir',
    'Terlambat',
    'Hadir',
    'Izin',
    'Hadir',
    'Alpa',
    'Hadir',
    'Sakit',
  ];
  for (let day = 6; day >= 0; day--) {
    const tanggal = isoDateDaysAgo(day);
    sampleSiswa.forEach((s, idx) => {
      if (day === 0 && s.NISN === '0071234501') return;
      const prsId = `PRS-${tanggal}-${s.NISN}`;
      if (db.Presensi.some((p) => p.ID === prsId || (p.Tanggal === tanggal && p.NISN === s.NISN))) {
        return;
      }
      let status = statuses[(idx + day) % statuses.length];
      if (s.NISN === '0071234502' && day <= 2) status = 'Terlambat';
      if (s.NISN === '0071234505' && day <= 3) status = 'Alpa';
      const jamMasuk =
        status === 'Hadir'
          ? `06:${42 + ((idx * 3) % 16)}`
          : status === 'Terlambat'
            ? `07:${12 + ((idx * 4) % 25)}`
            : '-';
      const jamPulang = status === 'Hadir' || status === 'Terlambat' ? (day > 0 ? '15:10' : '') : '-';

      db.Presensi.push({
        ID: prsId,
        Tanggal: tanggal,
        NISN: s.NISN,
        Nama: s.Nama,
        Kelas: s.Kelas,
        Jam_Masuk: jamMasuk,
        Jam_Pulang: jamPulang,
        Status: status,
        Foto_Bukti_URL: '',
        Latitude: db.Setting_Sekolah.Latitude_Sekolah,
        Longitude: db.Setting_Sekolah.Longitude_Sekolah,
        Jarak_Meter: 24 + ((idx * 7) % 60),
        Metode: status === 'Hadir' || status === 'Terlambat' ? 'GPS+QR+Fingerprint' : 'Sistem',
      });
      presensiAdded += 1;
    });
  }

  const sampleIzin: SheetIzin[] = [
    {
      ID: 'IZN-001',
      Tanggal: isoDateDaysAgo(0),
      NISN: '0071234504',
      Nama: 'Angela Felicia Hartono',
      Kelas: 'XII.D',
      Jenis: 'Sakit',
      Alasan: 'Demam tinggi dan surat keterangan dokter terlampir.',
      Bukti_Foto_URL: '',
      Status_Approve: 'Pending',
      Diapprove_Oleh: '',
      Durasi_Hari: 1,
      Tipe_Pemohon: 'Siswa',
    },
    {
      ID: 'IZN-002',
      Tanggal: isoDateDaysAgo(0),
      NISN: '0082234506',
      Nama: 'Veronika Michelle Tan',
      Kelas: 'XI.A',
      Jenis: 'Izin',
      Alasan: 'Mengikuti lomba olimpiade ekonomi tingkat provinsi selama 4 hari.',
      Bukti_Foto_URL: '',
      Status_Approve: 'Pending',
      Diapprove_Oleh: '',
      Durasi_Hari: 4,
      Tipe_Pemohon: 'Siswa',
    },
    {
      ID: 'IZN-003',
      Tanggal: isoDateDaysAgo(0),
      NISN: '198703152010011008',
      Nama: 'Ignatius Budi Santoso, S.Si.',
      Kelas: 'XII.A',
      Jenis: 'Izin',
      Alasan: 'Pelatihan Kurikulum Nasional Dinas Pendidikan.',
      Bukti_Foto_URL: '',
      Status_Approve: 'Pending',
      Diapprove_Oleh: '',
      Durasi_Hari: 2,
      Tipe_Pemohon: 'Guru',
    },
    {
      ID: 'IZN-004',
      Tanggal: isoDateDaysAgo(1),
      NISN: '0071234501',
      Nama: 'Clara Anastasia Putri',
      Kelas: 'XII.A',
      Jenis: 'Izin',
      Alasan: 'Kegiatan lomba paduan suara sekolah tingkat wilayah.',
      Bukti_Foto_URL: '',
      Status_Approve: 'Disetujui',
      Diapprove_Oleh: 'Ignatius Budi Santoso, S.Si. (Walas)',
      Durasi_Hari: 1,
      Tipe_Pemohon: 'Siswa',
    },
  ];
  let izinAdded = 0;
  for (const iz of sampleIzin) {
    if (!db.Izin.some((x) => x.ID === iz.ID)) {
      db.Izin.push(iz);
      izinAdded += 1;
    }
  }

  const samplePelanggaran: SheetPelanggaran[] = [
    {
      ID: 'PLG-001',
      Tanggal: isoDateDaysAgo(0),
      NISN: '0071234502',
      Nama: 'Gabriel Rafael Pratama',
      Kelas: 'XII.B',
      Jenis_Pelanggaran: 'Terlambat',
      Keterangan: 'Terlambat 3 hari berturut-turut melewati pukul 06:55 WIB.',
      Tindak_Lanjut: 'Perlu Teguran WA Orang Tua',
    },
    {
      ID: 'PLG-002',
      Tanggal: isoDateDaysAgo(0),
      NISN: '0071234505',
      Nama: 'Dionisius Arga Nugroho',
      Kelas: 'XII.E',
      Jenis_Pelanggaran: 'Alpa',
      Keterangan: 'Tidak hadir tanpa keterangan 4 kali dalam minggu berjalan.',
      Tindak_Lanjut: 'Surat Panggilan Orang Tua',
    },
  ];
  let pelanggaranAdded = 0;
  for (const pl of samplePelanggaran) {
    if (!db.Pelanggaran.some((x) => x.ID === pl.ID)) {
      db.Pelanggaran.push(pl);
      pelanggaranAdded += 1;
    }
  }

  const sampleWaLogs: WhatsAppLog[] = [
    {
      ID: 'WA-SAMPLE-001',
      Timestamp: new Date().toISOString(),
      Target_HP: '628131111001',
      Nama_Penerima: 'Orang Tua Clara Anastasia Putri',
      Jenis: 'Notifikasi Presensi Hadir',
      Pesan: 'Ananda Clara Anastasia Putri telah hadir di sekolah pukul 06:45 WIB (Tepat Waktu).',
      Status: 'Terkirim',
      Detail: 'Simulasi log notifikasi Fonnte data percobaan',
    },
    {
      ID: 'WA-SAMPLE-002',
      Timestamp: new Date().toISOString(),
      Target_HP: '628131111002',
      Nama_Penerima: 'Orang Tua Gabriel Rafael Pratama',
      Jenis: 'Teguran Keterlambatan',
      Pesan: 'Pemberitahuan: Ananda Gabriel Rafael Pratama tercatat terlambat 3x minggu ini.',
      Status: 'Terkirim',
      Detail: 'Simulasi log teguran WKS Kesiswaan',
    },
    {
      ID: 'WA-SAMPLE-003',
      Timestamp: new Date().toISOString(),
      Target_HP: '628131111005',
      Nama_Penerima: 'Orang Tua Dionisius Arga Nugroho',
      Jenis: 'Peringatan Alpa 08:00',
      Pesan: 'Ananda Dionisius Arga Nugroho belum tercatat hadir sampai pukul 08:00 WIB.',
      Status: 'Terkirim',
      Detail: 'Simulasi auto-check Alpa 08:00',
    },
  ];
  let waLogsAdded = 0;
  for (const w of sampleWaLogs) {
    if (!db.WhatsAppLogs.some((x) => x.ID === w.ID)) {
      db.WhatsAppLogs.push(w);
      waLogsAdded += 1;
    }
  }

  syncDerivedPejabatFromGuru(db);
  saveDb(db);
  return {
    usersAdded,
    siswaAdded,
    guruAdded,
    kelasAdded,
    presensiAdded,
    izinAdded,
    pelanggaranAdded,
    waLogsAdded,
  };
}

export function resetSchoolDataKeepUsers(): {
  preservedUsers: number;
  deletedUsers: number;
  settings: SheetSettingSekolah;
} {
  const current = getDb();
  const preservedAdmins = current.Users.filter((u) => u.Role === 'Admin');
  const deletedUsers = current.Users.length - preservedAdmins.length;
  const resetDb: StarDatabase = {
    Users: preservedAdmins,
    Siswa: [],
    Guru: [],
    Kelas: DEFAULT_SCHOOL_CLASSES.map((k) => ({ ...k })),
    Presensi: [],
    Izin: [],
    Pelanggaran: [],
    WhatsAppLogs: [],
    ActivityLogs: [],
    Setting_Sekolah: {
      ...DEFAULT_SETTINGS,
      Tahun_Ajaran: current.Setting_Sekolah.Tahun_Ajaran || DEFAULT_SETTINGS.Tahun_Ajaran,
      Semester: current.Setting_Sekolah.Semester || DEFAULT_SETTINGS.Semester,
      Spreadsheet_URL: current.Setting_Sekolah.Spreadsheet_URL || DEFAULT_SPREADSHEET_URL,
      Apps_Script_URL: current.Setting_Sekolah.Apps_Script_URL || DEFAULT_APPS_SCRIPT_URL,
      Fonnte_Configured: Boolean(getFonnteToken()),
      Admin_Passcode_Configured: hasAdminPasscode(),
      Jwt_Configured: true,
      Jwt_Mode: getJwtSecretMode(),
      Last_Sync_At: '',
      Last_Sync_Status: 'Belum',
      Last_Sync_Message: 'Data sekolah & seluruh akun selain Admin telah direset ke 0 / Default.',
      Role_Permissions: cloneDefaultPermissions(),
    },
  };
  ensureSharedAdminsOnDb(resetDb);
  saveDb(resetDb);
  return {
    preservedUsers: resetDb.Users.filter((u) => u.Role === 'Admin').length,
    deletedUsers,
    settings: resetDb.Setting_Sekolah,
  };
}

let activitySyncHook: ((entry: ActivityLog) => void) | null = null;

export function setActivitySyncHook(hook: (entry: ActivityLog) => void): void {
  activitySyncHook = hook;
}

export function recordActivity(
  db: StarDatabase,
  actor: { username: string; nama: string; role: UserRole | 'System' },
  kategori: any,
  aksi: string,
  detail: string,
  syncToSheets = true
): any {
  const entry: any = {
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
  if (syncToSheets && activitySyncHook) {
    activitySyncHook(entry);
  }
  return entry;
}

