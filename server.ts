import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import {
  authenticateJWT,
  clearSessionCookie,
  extractRequestToken,
  hashPassword,
  requireRoles,
  setSessionCookie,
  signJwt,
  verifyJwt,
  verifyPassword,
  type AuthenticatedRequest,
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
  validateAppsScriptUrl,
  validateSpreadsheetUrl,
} from './server/sheetsSync.ts';
import {
  getDb,
  getFonnteToken,
  hydrateDatabaseFromSheets,
  resetSchoolDataKeepUsers,
  restoreDatabaseFromBackup,
  saveDb,
  seedSampleSchoolDataset,
  setFonnteToken,
  syncDerivedKelas,
  toPublicUser,
} from './server/store.ts';
import type {
  AttendanceStatus,
  GuruRole,
  PermissionKey,
  SheetGuru,
  SheetIzin,
  SheetKelas,
  SheetPelanggaran,
  SheetPresensi,
  SheetSiswa,
  SheetUser,
  UserRole,
  WeeklyChartDay,
} from './src/types/star.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const VALID_ROLES: UserRole[] = [
  'Admin',
  'Kepsek',
  'WKS',
  'Walas',
  'Siswa',
  'Ortu',
  'Guru_Mapel',
];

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
  return new Date().toISOString().slice(0, 10);
}

function nowTimeHHMM(): string {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

function getWalasClassForUser(username: string, nisnNip: string): string {
  const db = getDb();
  const guru = db.Guru.find((g) => g.NIP === nisnNip || g.Nama_Guru === username);
  return guru?.Kelas_Wali || '';
}

function sanitizeSettingsForRole<T extends {
  Spreadsheet_URL: string;
  Apps_Script_URL: string;
  Last_Sync_At: string;
  Last_Sync_Status: 'Sukses' | 'Gagal' | 'Belum';
  Last_Sync_Message: string;
}>(settings: T, role: UserRole): T {
  if (role === 'Admin') return settings;
  return {
    ...settings,
    Spreadsheet_URL: '',
    Apps_Script_URL: '',
    Last_Sync_At: '',
    Last_Sync_Status: 'Belum',
    Last_Sync_Message: '',
    Fonnte_Configured: false,
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  // Public Health & API Docs
  app.get('/api/health', (_req, res) => {
    const db = getDb();
    res.json({
      status: 'ok',
      service: 'STAR - School of Tarakanita Attendance Record',
      appsScriptConfigured: Boolean(db.Setting_Sekolah.Apps_Script_URL),
      fonnteConfigured: Boolean(getFonnteToken()),
    });
  });

  app.get('/api/docs', (_req, res) => {
    res.json({
      title: 'STAR Attendance REST API (JWT Protected)',
      version: '1.0.0',
      authScheme: 'Authorization: Bearer <JWT_TOKEN>',
      endpoints: [
        { method: 'GET', path: '/api/auth/status', auth: 'Public', desc: 'Cek status inisialisasi admin pertama kali.' },
        { method: 'POST', path: '/api/auth/bootstrap', auth: 'Public (One-Time)', desc: 'Klaim akun Admin sekolah pertama kali.' },
        { method: 'POST', path: '/api/auth/login', auth: 'Public', desc: 'Login dengan Username & Password untuk mendapatkan token JWT.' },
        { method: 'GET', path: '/api/auth/me', auth: 'Bearer JWT', desc: 'Mengambil profil pengguna dan data Siswa/Guru terkait.' },
        { method: 'GET', path: '/api/dashboard/summary', auth: 'Bearer JWT', desc: 'Statistik real-time & grafik mingguan sesuai Role (RBAC).' },
        { method: 'GET/POST/PUT/DELETE', path: '/api/siswa', auth: 'Bearer JWT', desc: 'Kelola data siswa, import Excel massal, dan enrollment deskriptor wajah.' },
        { method: 'GET/POST', path: '/api/presensi', auth: 'Bearer JWT', desc: 'Catat absen masuk/pulang (GPS+QR+Wajah) & trigger WhatsApp Fonnte otomatis.' },
        { method: 'POST', path: '/api/presensi/sync', auth: 'Bearer JWT', desc: 'Sinkronisasi antrean absensi offline ke server & Google Sheets.' },
        { method: 'GET/POST/PATCH', path: '/api/izin', auth: 'Bearer JWT', desc: 'Pengajuan & persetujuan Izin/Sakit berjenjang (Walas/WKS/Kepsek).' },
        { method: 'GET/POST/PATCH', path: '/api/pelanggaran', auth: 'Bearer JWT', desc: 'Catatan pelanggaran keterlambatan/alpa & tindak lanjut.' },
        { method: 'POST', path: '/api/notifications/whatsapp', auth: 'Bearer JWT', desc: 'Proxy aman pengiriman pesan WhatsApp melalui Fonnte API.' },
        { method: 'POST', path: '/api/cron/check-alpa', auth: 'Bearer JWT (Admin/WKS)', desc: 'Pengecekan otomatis jam 08:00 untuk siswa yang belum hadir + kirim WA Alpa.' },
        { method: 'POST', path: '/api/sheets/sync', auth: 'Bearer JWT (Admin)', desc: 'Sinkronisasi 2-arah penuh dengan Google Apps Script (7 Sheet).' },
      ],
    });
  });

  // Auth Status & First-Run Admin Bootstrap (never leaks Spreadsheet URL publicly)
  app.get('/api/auth/status', (_req, res) => {
    const db = getDb();
    const hasAdmin = db.Users.some((u) => u.Role === 'Admin');
    const appsScriptConfigured = Boolean(db.Setting_Sekolah.Apps_Script_URL?.trim());
    res.json({
      needsBootstrap: !hasAdmin,
      hasUsers: db.Users.length > 0,
      schoolName: db.Setting_Sekolah.Nama_Sekolah,
      databaseConnected: appsScriptConfigured,
      logoUrl: db.Setting_Sekolah.Logo_Sekolah_URL,
      bannerUrl: db.Setting_Sekolah.Banner_Sekolah_URL,
    });
  });

  // Database Setup accessible ONLY during initial setup (!hasAdmin || !databaseConnected) or by authenticated Admin
  app.get('/api/setup/database', (req, res) => {
    const db = getDb();
    const hasAdmin = db.Users.some((u) => u.Role === 'Admin');
    const databaseConnected = Boolean(db.Setting_Sekolah.Apps_Script_URL?.trim());
    let isAdminToken = false;
    const { token } = extractRequestToken(req);
    if (token) {
      try {
        const decoded = verifyJwt(token);
        isAdminToken = decoded.role === 'Admin';
      } catch {
        isAdminToken = false;
      }
    }
    if (hasAdmin && databaseConnected && !isAdminToken) {
      res.status(401).json({
        error: 'Konfigurasi database sekolah hanya dapat diakses oleh Admin.',
      });
      return;
    }
    const rawScript = db.Setting_Sekolah.Apps_Script_URL || '';
    res.json({
      needsBootstrap: !hasAdmin,
      spreadsheetUrl: db.Setting_Sekolah.Spreadsheet_URL || '',
      appsScriptUrl: rawScript,
      appsScriptConfigured: Boolean(rawScript),
      lastSyncAt: db.Setting_Sekolah.Last_Sync_At,
      lastSyncStatus: db.Setting_Sekolah.Last_Sync_Status,
    });
  });

  app.post('/api/setup/database/verify', (req, res) => {
    const db = getDb();
    const hasAdmin = db.Users.some((u) => u.Role === 'Admin');
    const rawScript = db.Setting_Sekolah.Apps_Script_URL || '';

    if (!hasAdmin) {
      res.json({
        verified: true,
        needsBootstrap: true,
        spreadsheetUrl: db.Setting_Sekolah.Spreadsheet_URL || '',
        appsScriptUrl: rawScript,
        appsScriptConfigured: Boolean(rawScript),
      });
      return;
    }

    const { adminUsername, adminPassword } = req.body as {
      adminUsername?: string;
      adminPassword?: string;
    };
    const cleanUser = (adminUsername || '').trim().toLowerCase();
    const rawEnvAdminPass = (process.env.ADMIN_PASSCODE || '').trim();
    const envAdminPass = rawEnvAdminPass && !rawEnvAdminPass.startsWith('MY_') ? rawEnvAdminPass : '';

    let authorized = false;
    if (cleanUser === 'admin' && envAdminPass && adminPassword === envAdminPass) {
      authorized = true;
    } else if (cleanUser && adminPassword) {
      const adminUser = db.Users.find(
        (u) => u.Role === 'Admin' && u.Username.toLowerCase() === cleanUser
      );
      if (adminUser && verifyPassword(adminPassword, adminUser.Password_Hash)) {
        authorized = true;
      }
    }

    if (!authorized) {
      res.status(401).json({
        error: 'Username atau Password Admin salah. Hanya Admin sekolah yang berhak membuka konfigurasi database.',
      });
      return;
    }

    res.json({
      verified: true,
      needsBootstrap: false,
      spreadsheetUrl: db.Setting_Sekolah.Spreadsheet_URL || '',
      appsScriptUrl: rawScript,
      appsScriptConfigured: Boolean(rawScript),
    });
  });

  app.post('/api/setup/database', async (req, res) => {
    const db = getDb();
    const hasAdmin = db.Users.some((u) => u.Role === 'Admin');
    const body = req.body as {
      Spreadsheet_URL?: string;
      Apps_Script_URL?: string;
      pullAfterSave?: boolean;
      adminUsername?: string;
      adminPassword?: string;
    };

    // Authorization check when Admin already exists
    if (hasAdmin) {
      let authorized = false;
      const { token } = extractRequestToken(req);
      if (token) {
        try {
          const decoded = verifyJwt(token);
          if (decoded.role === 'Admin') authorized = true;
        } catch {
          authorized = false;
        }
      }
      if (!authorized && body.adminUsername && body.adminPassword) {
        const adminUser = db.Users.find(
          (u) => u.Role === 'Admin' && u.Username.toLowerCase() === body.adminUsername!.trim().toLowerCase()
        );
        if (adminUser && verifyPassword(body.adminPassword, adminUser.Password_Hash)) {
          authorized = true;
        }
      }
      if (!authorized) {
        res.status(401).json({
          error: 'Masukkan Username & Password Admin untuk mengubah koneksi database sekolah.',
        });
        return;
      }
    }

    if (body.Spreadsheet_URL !== undefined && body.Spreadsheet_URL.trim() !== '') {
      const check = validateSpreadsheetUrl(body.Spreadsheet_URL);
      if (!check.valid) {
        res.status(400).json({ error: check.error });
        return;
      }
      const safeCheck = await resolveSafeRemoteUrl(body.Spreadsheet_URL, 'spreadsheet');
      if (!safeCheck.ok) {
        res.status(400).json({ error: safeCheck.error || 'Link Google Spreadsheet tidak valid.' });
        return;
      }
      db.Setting_Sekolah.Spreadsheet_URL = body.Spreadsheet_URL.trim();
    } else if (body.Spreadsheet_URL === '') {
      db.Setting_Sekolah.Spreadsheet_URL = '';
    }

    if (body.Apps_Script_URL !== undefined && body.Apps_Script_URL.trim() !== '') {
      const check = validateAppsScriptUrl(body.Apps_Script_URL);
      if (!check.valid) {
        res.status(400).json({ error: check.error });
        return;
      }
      const safeCheck = await resolveSafeRemoteUrl(body.Apps_Script_URL, 'appsScript');
      if (!safeCheck.ok) {
        res.status(400).json({ error: safeCheck.error || 'URL Apps Script tidak valid.' });
        return;
      }
      db.Setting_Sekolah.Apps_Script_URL = body.Apps_Script_URL.trim();
    } else if (body.Apps_Script_URL === '') {
      db.Setting_Sekolah.Apps_Script_URL = '';
    }

    saveDb(db);

    let pulledInfo: Record<string, number> | null = null;
    if (db.Setting_Sekolah.Apps_Script_URL) {
      if (body.pullAfterSave) {
        const pulled = await pullFromAppsScript(db.Setting_Sekolah.Apps_Script_URL, db.Setting_Sekolah.Spreadsheet_URL);
        if (!pulled.ok || !pulled.data) {
          res.status(502).json({
            error: `Pengaturan disimpan, tetapi tarik data gagal: ${pulled.error || 'Apps Script tidak merespons.'}`,
          });
          return;
        }
        const { importedCounts } = hydrateDatabaseFromSheets(pulled.data);
        pulledInfo = importedCounts;
        const refreshed = getDb();
        if (!refreshed.Setting_Sekolah.Spreadsheet_URL && pulled.spreadsheetUrl) {
          refreshed.Setting_Sekolah.Spreadsheet_URL = pulled.spreadsheetUrl;
        }
        refreshed.Setting_Sekolah.Last_Sync_At = new Date().toISOString();
        refreshed.Setting_Sekolah.Last_Sync_Status = 'Sukses';
        refreshed.Setting_Sekolah.Last_Sync_Message = 'Tersinkron dari Login Database Setup.';
        saveDb(refreshed);
      } else {
        const pinged = await pingAppsScript(db.Setting_Sekolah.Apps_Script_URL, db.Setting_Sekolah.Spreadsheet_URL);
        if (pinged.ok && !db.Setting_Sekolah.Spreadsheet_URL && pinged.spreadsheetUrl) {
          db.Setting_Sekolah.Spreadsheet_URL = pinged.spreadsheetUrl;
          db.Setting_Sekolah.Last_Sync_At = new Date().toISOString();
          db.Setting_Sekolah.Last_Sync_Status = 'Sukses';
          db.Setting_Sekolah.Last_Sync_Message = 'Koneksi database Google Spreadsheet berhasil diverifikasi.';
          saveDb(db);
        }
      }
    }

    const latestDb = getDb();
    res.json({
      message: 'Konfigurasi database Google Spreadsheet berhasil disimpan.',
      spreadsheetUrl: latestDb.Setting_Sekolah.Spreadsheet_URL,
      appsScriptConfigured: Boolean(latestDb.Setting_Sekolah.Apps_Script_URL),
      databaseConnected: Boolean(latestDb.Setting_Sekolah.Apps_Script_URL),
      importedCounts: pulledInfo,
    });
  });

  app.post('/api/setup/database/disconnect', (req, res) => {
    const db = getDb();
    const hasAdmin = db.Users.some((u) => u.Role === 'Admin');
    const body = (req.body || {}) as {
      adminUsername?: string;
      adminPassword?: string;
    };

    if (hasAdmin) {
      let authorized = false;
      const { token } = extractRequestToken(req);
      if (token) {
        try {
          const decoded = verifyJwt(token);
          if (decoded.role === 'Admin') authorized = true;
        } catch {
          authorized = false;
        }
      }
      if (!authorized && body.adminUsername && body.adminPassword) {
        const cleanUser = body.adminUsername.trim().toLowerCase();
        const rawEnvAdminPass = (process.env.ADMIN_PASSCODE || '').trim();
        const envAdminPass = rawEnvAdminPass && !rawEnvAdminPass.startsWith('MY_') ? rawEnvAdminPass : '';
        if (cleanUser === 'admin' && envAdminPass && body.adminPassword === envAdminPass) {
          authorized = true;
        } else {
          const adminUser = db.Users.find(
            (u) => u.Role === 'Admin' && u.Username.toLowerCase() === cleanUser
          );
          if (adminUser && verifyPassword(body.adminPassword, adminUser.Password_Hash)) {
            authorized = true;
          }
        }
      }
      if (!authorized) {
        res.status(401).json({
          error: 'Hanya Admin sekolah yang berhak memutuskan koneksi database.',
        });
        return;
      }
    }

    db.Setting_Sekolah.Spreadsheet_URL = '';
    db.Setting_Sekolah.Apps_Script_URL = '';
    db.Setting_Sekolah.Last_Sync_At = '';
    db.Setting_Sekolah.Last_Sync_Status = 'Belum';
    db.Setting_Sekolah.Last_Sync_Message = 'Koneksi database Google Spreadsheet diputuskan oleh Admin.';
    saveDb(db);

    res.json({
      message: 'Koneksi ke database Google Spreadsheet berhasil diputuskan. Data lokal di server tetap aman.',
      databaseConnected: false,
      settings: db.Setting_Sekolah,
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
    };

    db.Users.push(adminUser);
    saveDb(db);
    void pushToAppsScript(db.Setting_Sekolah.Apps_Script_URL, 'upsert', 'Users', toPublicUser(adminUser));

    const publicUser = toPublicUser(adminUser);
    const token = signJwt(publicUser);
    setSessionCookie(res, token);
    res.status(201).json({ token, user: publicUser });
  });

  app.post('/api/auth/login', (req, res) => {
    const { username, password } = req.body as { username?: string; password?: string };
    if (!username || !password) {
      res.status(400).json({ error: 'Username dan password wajib diisi.' });
      return;
    }

    const db = getDb();
    const cleanUsername = username.trim().toLowerCase();
    const rawEnvAdminPass = (process.env.ADMIN_PASSCODE || '').trim();
    const envAdminPass = rawEnvAdminPass && !rawEnvAdminPass.startsWith('MY_') ? rawEnvAdminPass : '';

    if (cleanUsername === 'admin' && envAdminPass && password === envAdminPass) {
      let adminUser = db.Users.find((u) => u.Role === 'Admin');
      if (!adminUser) {
        adminUser = {
          Username: 'admin',
          Password_Hash: hashPassword(envAdminPass),
          Role: 'Admin',
          NISN_NIP_Terkait: 'ADMIN-TU',
          No_HP: '',
          Nama_Lengkap: 'Administrator Sekolah',
        };
        db.Users.push(adminUser);
        saveDb(db);
      }
      const pub = toPublicUser(adminUser);
      const token = signJwt(pub);
      setSessionCookie(res, token);
      res.json({ token, user: pub });
      return;
    }

    const user = db.Users.find((u) => u.Username.toLowerCase() === cleanUsername);
    if (!user || !verifyPassword(password, user.Password_Hash)) {
      const hasAnyUsers = db.Users.length > 0;
      res.status(401).json({
        error: hasAnyUsers
          ? 'Username atau password salah. Periksa kembali atau minta Admin mereset password Anda.'
          : 'Belum ada akun terdaftar. Muat ulang halaman untuk membuat akun Admin pertama.',
      });
      return;
    }

    const pub = toPublicUser(user);
    const token = signJwt(pub);
    setSessionCookie(res, token);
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
      const user = db.Users.find((u) => u.Username === payload.username);
      if (!user) {
        clearSessionCookie(res);
        res.status(401).json({ error: 'Akun tidak ditemukan.' });
        return;
      }
      const pub = toPublicUser(user);
      const refreshedToken = signJwt(pub);
      setSessionCookie(res, refreshedToken);
      res.json({ token: refreshedToken, user: pub });
    } catch {
      clearSessionCookie(res);
      res.status(401).json({ error: 'Sesi kedaluwarsa.' });
    }
  });

  app.post('/api/auth/logout', (_req, res) => {
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  // All routes below require valid Bearer JWT
  app.use('/api', authenticateJWT);

  app.get('/api/auth/me', (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const user = db.Users.find((u) => u.Username === req.authUser?.username);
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
        ? db.Guru.find((g) => g.NIP === user.NISN_NIP_Terkait) || null
        : null;

    res.json({
      user: toPublicUser(user),
      siswa,
      guru,
      settings: sanitizeSettingsForRole(db.Setting_Sekolah, user.Role),
    });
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
    const idx = db.Users.findIndex((u) => u.Username === req.authUser?.username);
    if (idx === -1) {
      res.status(404).json({ error: 'Akun tidak ditemukan.' });
      return;
    }
    db.Users[idx].Password_Hash = hashPassword(newPassword);
    saveDb(db);
    if (db.Setting_Sekolah.Apps_Script_URL) {
      void pushToAppsScript(
        db.Setting_Sekolah.Apps_Script_URL,
        'upsert',
        'Users',
        toPublicUser(db.Users[idx]),
        db.Setting_Sekolah.Spreadsheet_URL
      );
    }
    res.json({ message: 'Password akun Anda berhasil direset.' });
  });

  // Admin: Seed sample school dataset across all pages with admin-specified temporary password
  app.post('/api/admin/seed-sample', requireRoles('Admin'), (req, res) => {
    const { samplePassword } = req.body as { samplePassword?: string };
    if (!samplePassword || samplePassword.length < 6) {
      res.status(400).json({ error: 'Masukkan password sementara minimal 6 karakter untuk akun sampel.' });
      return;
    }
    const result = seedSampleSchoolDataset(samplePassword);
    const db = getDb();
    if (db.Setting_Sekolah.Apps_Script_URL) {
      void pushToAppsScript(
        db.Setting_Sekolah.Apps_Script_URL,
        'ensureAndSyncAll',
        'ALL',
        {
          Users: db.Users.map(toPublicUser),
          Siswa: db.Siswa,
          Guru: db.Guru,
          Kelas: db.Kelas,
          Presensi: db.Presensi,
          Izin: db.Izin,
          Setting_Sekolah: db.Setting_Sekolah,
          Pelanggaran: db.Pelanggaran,
        },
        db.Setting_Sekolah.Spreadsheet_URL
      );
    }
    res.json({
      message: 'Data percobaan lengkap untuk seluruh halaman & 7 Role berhasil dimuat.',
      ...result,
    });
  });

  // Admin: Reset all data back to 0 / default while preserving registered user accounts
  app.post('/api/admin/reset-data', requireRoles('Admin'), (req, res) => {
    const { confirmReset } = req.body as { confirmReset?: boolean };
    if (confirmReset !== true) {
      res.status(400).json({ error: 'Konfirmasi reset diperlukan.' });
      return;
    }
    const result = resetSchoolDataKeepUsers();
    const db = getDb();
    if (db.Setting_Sekolah.Apps_Script_URL) {
      void pushToAppsScript(
        db.Setting_Sekolah.Apps_Script_URL,
        'ensureAndSyncAll',
        'ALL',
        {
          Users: db.Users.map(toPublicUser),
          Siswa: [],
          Guru: [],
          Kelas: [],
          Presensi: [],
          Izin: [],
          Setting_Sekolah: db.Setting_Sekolah,
          Pelanggaran: [],
        },
        db.Setting_Sekolah.Spreadsheet_URL
      );
    }
    res.json({
      message: `Seluruh data berhasil direset ke 0 / Default. ${result.preservedUsers} akun pengguna tetap dipertahankan.`,
      preservedUsers: result.preservedUsers,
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

    const todayLogs = scopedPresensi.filter((p) => p.Tanggal === today);
    const hadirCount = todayLogs.filter((p) => p.Status === 'Hadir').length;
    const terlambatCount = todayLogs.filter((p) => p.Status === 'Terlambat').length;
    const izinSakitCount = todayLogs.filter((p) => p.Status === 'Izin' || p.Status === 'Sakit').length;
    const alpaCount = todayLogs.filter((p) => p.Status === 'Alpa').length;

    // Weekly chart (last 7 days)
    const weeklyChart: WeeklyChartDay[] = [];
    const dayNames = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const iso = d.toISOString().slice(0, 10);
      const dayRecords = scopedPresensi.filter((p) => p.Tanggal === iso);
      weeklyChart.push({
        tanggal: iso,
        label: `${dayNames[d.getDay()]} ${iso.slice(8, 10)}`,
        hadir: dayRecords.filter((p) => p.Status === 'Hadir').length,
        terlambat: dayRecords.filter((p) => p.Status === 'Terlambat').length,
        izinSakit: dayRecords.filter((p) => p.Status === 'Izin' || p.Status === 'Sakit').length,
        alpa: dayRecords.filter((p) => p.Status === 'Alpa').length,
      });
    }

    // Problem students (Alpa > 3x or Terlambat >= 3x)
    const alpaByStudent: Record<string, { nisn: string; nama: string; kelas: string; alpa: number; terlambat: number }> = {};
    for (const s of scopedSiswa) {
      alpaByStudent[s.NISN] = { nisn: s.NISN, nama: s.Nama, kelas: s.Kelas, alpa: 0, terlambat: 0 };
    }
    for (const p of scopedPresensi) {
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

  app.post('/api/users', requireRoles('Admin'), (req, res) => {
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
    const db = getDb();
    if (db.Users.some((u) => u.Username.toLowerCase() === Username.trim().toLowerCase())) {
      res.status(409).json({ error: 'Username sudah terdaftar.' });
      return;
    }
    const newUser: SheetUser = {
      Username: Username.trim(),
      Password_Hash: hashPassword(Password),
      Role,
      NISN_NIP_Terkait: (NISN_NIP_Terkait || '').trim(),
      No_HP: (No_HP || '').trim(),
      Nama_Lengkap: (Nama_Lengkap || Username).trim(),
    };
    db.Users.push(newUser);
    saveDb(db);
    void pushToAppsScript(db.Setting_Sekolah.Apps_Script_URL, 'upsert', 'Users', toPublicUser(newUser));
    res.status(201).json(toPublicUser(newUser));
  });

  app.put('/api/users/:username', requireRoles('Admin'), (req, res) => {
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
    }
    if (Role) db.Users[idx].Role = Role;
    if (NISN_NIP_Terkait !== undefined) db.Users[idx].NISN_NIP_Terkait = NISN_NIP_Terkait.trim();
    if (No_HP !== undefined) db.Users[idx].No_HP = No_HP.trim();
    if (Nama_Lengkap !== undefined && Nama_Lengkap.trim()) {
      db.Users[idx].Nama_Lengkap = Nama_Lengkap.trim();
    }
    saveDb(db);
    void pushToAppsScript(db.Setting_Sekolah.Apps_Script_URL, 'upsert', 'Users', toPublicUser(db.Users[idx]));
    res.json(toPublicUser(db.Users[idx]));
  });

  app.put('/api/users/:username/reset-password', requireRoles('Admin'), (req, res) => {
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
    saveDb(db);
    res.json({ message: `Password untuk ${db.Users[idx].Username} berhasil direset.` });
  });

  app.delete('/api/users/:username', requireRoles('Admin'), (req: AuthenticatedRequest, res) => {
    const target = req.params.username;
    if (target.toLowerCase() === req.authUser?.username.toLowerCase()) {
      res.status(400).json({ error: 'Tidak dapat menghapus akun Anda sendiri yang sedang aktif.' });
      return;
    }
    const db = getDb();
    const before = db.Users.length;
    db.Users = db.Users.filter((u) => u.Username.toLowerCase() !== target.toLowerCase());
    if (db.Users.length === before) {
      res.status(404).json({ error: 'User tidak ditemukan.' });
      return;
    }
    saveDb(db);
    res.json({ message: 'User berhasil dihapus.' });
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

  app.post('/api/siswa', requireRoles('Admin'), (req, res) => {
    const payload = req.body as Partial<SheetSiswa>;
    if (!payload.NISN || !payload.Nama || !payload.Kelas) {
      res.status(400).json({ error: 'NISN, Nama, dan Kelas wajib diisi.' });
      return;
    }
    const db = getDb();
    const nisn = String(payload.NISN).trim();
    const idx = db.Siswa.findIndex((s) => s.NISN === nisn);
    const record: SheetSiswa = {
      NISN: nisn,
      Nama: String(payload.Nama).trim(),
      Kelas: String(payload.Kelas).trim(),
      No_HP_Ortu: String(payload.No_HP_Ortu || '').trim(),
      NISN_Ortu_Login: String(payload.NISN_Ortu_Login || nisn).trim(),
      Foto_Wajah_URL: String(payload.Foto_Wajah_URL || ''),
      Face_Descriptor_JSON: String(payload.Face_Descriptor_JSON || ''),
      QR_Code_Data: String(payload.QR_Code_Data || `STAR:${nisn}`),
    };
    if (idx >= 0) {
      db.Siswa[idx] = { ...db.Siswa[idx], ...record };
    } else {
      db.Siswa.push(record);
    }
    syncDerivedKelas(db);
    saveDb(db);
    void pushToAppsScript(
      db.Setting_Sekolah.Apps_Script_URL,
      'upsert',
      'Siswa',
      record,
      db.Setting_Sekolah.Spreadsheet_URL
    );
    res.status(idx >= 0 ? 200 : 201).json(record);
  });

  app.post('/api/siswa/bulk', requireRoles('Admin'), (req, res) => {
    const { rows } = req.body as { rows?: Array<Partial<SheetSiswa>> };
    if (!Array.isArray(rows) || rows.length === 0) {
      res.status(400).json({ error: 'Data siswa Excel kosong.' });
      return;
    }
    const db = getDb();
    let added = 0;
    let updated = 0;
    for (const row of rows) {
      if (!row.NISN || !row.Nama || !row.Kelas) continue;
      const nisn = String(row.NISN).trim();
      const existingIdx = db.Siswa.findIndex((s) => s.NISN === nisn);
      const item: SheetSiswa = {
        NISN: nisn,
        Nama: String(row.Nama).trim(),
        Kelas: String(row.Kelas).trim(),
        No_HP_Ortu: String(row.No_HP_Ortu || '').trim(),
        NISN_Ortu_Login: String(row.NISN_Ortu_Login || nisn).trim(),
        Foto_Wajah_URL: existingIdx >= 0 ? db.Siswa[existingIdx].Foto_Wajah_URL : '',
        Face_Descriptor_JSON: existingIdx >= 0 ? db.Siswa[existingIdx].Face_Descriptor_JSON : '',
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
    saveDb(db);
    void pushToAppsScript(
      db.Setting_Sekolah.Apps_Script_URL,
      'bulkUpsert',
      'Siswa',
      db.Siswa,
      db.Setting_Sekolah.Spreadsheet_URL
    );
    res.json({ added, updated, total: db.Siswa.length });
  });

  app.put('/api/siswa/bulk-update', requireRoles('Admin'), (req, res) => {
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
    saveDb(db);
    if (touched.length > 0) {
      void pushToAppsScript(
        db.Setting_Sekolah.Apps_Script_URL,
        'bulkUpsert',
        'Siswa',
        touched,
        db.Setting_Sekolah.Spreadsheet_URL
      );
    }
    res.json({ updated: updatedCount });
  });

  app.post('/api/siswa/bulk-delete', requireRoles('Admin'), (req, res) => {
    const { nisnList } = req.body as { nisnList?: string[] };
    if (!Array.isArray(nisnList) || nisnList.length === 0) {
      res.status(400).json({ error: 'Pilih siswa yang akan dihapus.' });
      return;
    }
    const targetSet = new Set(nisnList.map((n) => String(n).trim()));
    const db = getDb();
    const before = db.Siswa.length;
    db.Siswa = db.Siswa.filter((s) => !targetSet.has(s.NISN));
    saveDb(db);
    void pushToAppsScript(
      db.Setting_Sekolah.Apps_Script_URL,
      'syncAll',
      'ALL',
      { Siswa: db.Siswa },
      db.Setting_Sekolah.Spreadsheet_URL
    );
    res.json({ deleted: before - db.Siswa.length });
  });

  app.put('/api/siswa/:nisn/face', requireRoles('Admin', 'Siswa'), (req: AuthenticatedRequest, res) => {
    const nisn = req.params.nisn;
    if (req.authUser!.role === 'Siswa' && req.authUser!.nisnNip !== nisn) {
      res.status(403).json({ error: 'Siswa hanya dapat memperbarui data wajahnya sendiri.' });
      return;
    }
    const { descriptorJson, fotoWajahUrl } = req.body as {
      descriptorJson?: string;
      fotoWajahUrl?: string;
    };
    if (!descriptorJson) {
      res.status(400).json({ error: 'Face_Descriptor_JSON wajib diisi.' });
      return;
    }
    const db = getDb();
    const idx = db.Siswa.findIndex((s) => s.NISN === nisn);
    if (idx === -1) {
      res.status(404).json({ error: 'Siswa tidak ditemukan.' });
      return;
    }
    db.Siswa[idx].Face_Descriptor_JSON = descriptorJson;
    if (fotoWajahUrl) {
      db.Siswa[idx].Foto_Wajah_URL = fotoWajahUrl;
    }
    saveDb(db);
    void pushToAppsScript(
      db.Setting_Sekolah.Apps_Script_URL,
      'upsert',
      'Siswa',
      db.Siswa[idx],
      db.Setting_Sekolah.Spreadsheet_URL
    );
    res.json(db.Siswa[idx]);
  });

  app.delete('/api/siswa/:nisn', requireRoles('Admin'), (req, res) => {
    const nisn = req.params.nisn;
    const db = getDb();
    const before = db.Siswa.length;
    db.Siswa = db.Siswa.filter((s) => s.NISN !== nisn);
    if (db.Siswa.length === before) {
      res.status(404).json({ error: 'Siswa tidak ditemukan.' });
      return;
    }
    saveDb(db);
    res.json({ message: 'Data siswa dihapus.' });
  });

  // GURU
  app.get('/api/guru', requireRoles('Admin', 'Kepsek', 'WKS', 'Walas', 'Guru_Mapel'), (_req, res) => {
    res.json(getDb().Guru);
  });

  app.post('/api/guru', requireRoles('Admin'), (req, res) => {
    const payload = req.body as Partial<SheetGuru>;
    if (!payload.NIP || !payload.Nama_Guru || !payload.Role_Guru) {
      res.status(400).json({ error: 'NIP, Nama_Guru, dan Role_Guru wajib diisi.' });
      return;
    }
    const db = getDb();
    const nip = String(payload.NIP).trim();
    const record: SheetGuru = {
      NIP: nip,
      Nama_Guru: String(payload.Nama_Guru).trim(),
      Role_Guru: payload.Role_Guru,
      Kelas_Wali: String(payload.Kelas_Wali || '').trim(),
      Mata_Pelajaran: String(payload.Mata_Pelajaran || '').trim(),
      No_HP_Guru: String(payload.No_HP_Guru || '').trim(),
    };
    const idx = db.Guru.findIndex((g) => g.NIP === nip);
    if (idx >= 0) db.Guru[idx] = record;
    else db.Guru.push(record);
    syncDerivedKelas(db);
    saveDb(db);
    void pushToAppsScript(
      db.Setting_Sekolah.Apps_Script_URL,
      'upsert',
      'Guru',
      record,
      db.Setting_Sekolah.Spreadsheet_URL
    );
    res.status(idx >= 0 ? 200 : 201).json(record);
  });

  app.post('/api/guru/bulk', requireRoles('Admin'), (req, res) => {
    const { rows } = req.body as { rows?: Array<Partial<SheetGuru>> };
    if (!Array.isArray(rows) || rows.length === 0) {
      res.status(400).json({ error: 'Data guru Excel kosong.' });
      return;
    }
    const validRoles = new Set<GuruRole>(['Walas', 'WKS', 'Kepsek', 'Mapel']);
    const db = getDb();
    let added = 0;
    let updated = 0;
    for (const row of rows) {
      if (!row.NIP || !row.Nama_Guru) continue;
      const nip = String(row.NIP).trim();
      const rawRole = String(row.Role_Guru || 'Mapel').trim() as GuruRole;
      const roleGuru: GuruRole = validRoles.has(rawRole) ? rawRole : 'Mapel';
      const item: SheetGuru = {
        NIP: nip,
        Nama_Guru: String(row.Nama_Guru).trim(),
        Role_Guru: roleGuru,
        Kelas_Wali: String(row.Kelas_Wali || '').trim(),
        Mata_Pelajaran: String(row.Mata_Pelajaran || '').trim(),
        No_HP_Guru: String(row.No_HP_Guru || '').trim(),
      };
      const existingIdx = db.Guru.findIndex((g) => g.NIP === nip);
      if (existingIdx >= 0) {
        db.Guru[existingIdx] = item;
        updated += 1;
      } else {
        db.Guru.push(item);
        added += 1;
      }
    }
    syncDerivedKelas(db);
    saveDb(db);
    void pushToAppsScript(
      db.Setting_Sekolah.Apps_Script_URL,
      'bulkUpsert',
      'Guru',
      db.Guru,
      db.Setting_Sekolah.Spreadsheet_URL
    );
    res.json({ added, updated, total: db.Guru.length });
  });

  app.put('/api/guru/bulk-update', requireRoles('Admin'), (req, res) => {
    const { nipList, updates } = req.body as {
      nipList?: string[];
      updates?: { Role_Guru?: GuruRole; Kelas_Wali?: string; Mata_Pelajaran?: string; No_HP_Guru?: string };
    };
    if (!Array.isArray(nipList) || nipList.length === 0 || !updates) {
      res.status(400).json({ error: 'Pilih minimal satu guru dan tentukan perubahan.' });
      return;
    }
    const validRoles = new Set<GuruRole>(['Walas', 'WKS', 'Kepsek', 'Mapel']);
    const targetSet = new Set(nipList.map((n) => String(n).trim()));
    const db = getDb();
    let updatedCount = 0;
    const touched: SheetGuru[] = [];
    for (let i = 0; i < db.Guru.length; i++) {
      if (!targetSet.has(db.Guru[i].NIP)) continue;
      if (updates.Role_Guru && validRoles.has(updates.Role_Guru)) {
        db.Guru[i].Role_Guru = updates.Role_Guru;
      }
      if (updates.Kelas_Wali !== undefined && updates.Kelas_Wali.trim()) {
        db.Guru[i].Kelas_Wali = updates.Kelas_Wali.trim();
      }
      if (updates.Mata_Pelajaran !== undefined && updates.Mata_Pelajaran.trim()) {
        db.Guru[i].Mata_Pelajaran = updates.Mata_Pelajaran.trim();
      }
      if (updates.No_HP_Guru !== undefined && updates.No_HP_Guru.trim()) {
        db.Guru[i].No_HP_Guru = updates.No_HP_Guru.trim();
      }
      updatedCount += 1;
      touched.push(db.Guru[i]);
    }
    syncDerivedKelas(db);
    saveDb(db);
    if (touched.length > 0) {
      void pushToAppsScript(
        db.Setting_Sekolah.Apps_Script_URL,
        'bulkUpsert',
        'Guru',
        touched,
        db.Setting_Sekolah.Spreadsheet_URL
      );
    }
    res.json({ updated: updatedCount });
  });

  app.post('/api/guru/bulk-delete', requireRoles('Admin'), (req, res) => {
    const { nipList } = req.body as { nipList?: string[] };
    if (!Array.isArray(nipList) || nipList.length === 0) {
      res.status(400).json({ error: 'Pilih guru yang akan dihapus.' });
      return;
    }
    const targetSet = new Set(nipList.map((n) => String(n).trim()));
    const db = getDb();
    const before = db.Guru.length;
    db.Guru = db.Guru.filter((g) => !targetSet.has(g.NIP));
    saveDb(db);
    void pushToAppsScript(
      db.Setting_Sekolah.Apps_Script_URL,
      'syncAll',
      'ALL',
      { Guru: db.Guru },
      db.Setting_Sekolah.Spreadsheet_URL
    );
    res.json({ deleted: before - db.Guru.length });
  });

  app.delete('/api/guru/:nip', requireRoles('Admin'), (req, res) => {
    const db = getDb();
    const before = db.Guru.length;
    db.Guru = db.Guru.filter((g) => g.NIP !== req.params.nip);
    if (db.Guru.length === before) {
      res.status(404).json({ error: 'Guru tidak ditemukan.' });
      return;
    }
    saveDb(db);
    res.json({ message: 'Data guru dihapus.' });
  });

  // KELAS
  app.get('/api/kelas', (_req, res) => {
    const db = getDb();
    syncDerivedKelas(db);
    res.json(db.Kelas);
  });

  app.post('/api/kelas', requireRoles('Admin'), (req, res) => {
    const payload = req.body as Partial<SheetKelas>;
    if (!payload.Nama_Kelas) {
      res.status(400).json({ error: 'Nama_Kelas wajib diisi.' });
      return;
    }
    const db = getDb();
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

    if (waliNip) {
      for (const g of db.Guru) {
        if (g.NIP === waliNip) {
          g.Kelas_Wali = namaKelas;
        } else if (g.Kelas_Wali.toLowerCase() === namaKelas.toLowerCase()) {
          g.Kelas_Wali = '';
        }
      }
    }

    saveDb(db);
    void pushToAppsScript(
      db.Setting_Sekolah.Apps_Script_URL,
      'upsert',
      'Kelas',
      record,
      db.Setting_Sekolah.Spreadsheet_URL
    );
    res.status(idx >= 0 ? 200 : 201).json(record);
  });

  app.post('/api/kelas/bulk', requireRoles('Admin'), (req, res) => {
    const { rows } = req.body as { rows?: Array<Partial<SheetKelas>> };
    if (!Array.isArray(rows) || rows.length === 0) {
      res.status(400).json({ error: 'Data kelas Excel kosong.' });
      return;
    }
    const db = getDb();
    let added = 0;
    let updated = 0;
    for (const row of rows) {
      if (!row.Nama_Kelas) continue;
      const namaKelas = String(row.Nama_Kelas).trim();
      const item: SheetKelas = {
        Nama_Kelas: namaKelas,
        Tingkat: String(row.Tingkat || 'X').trim(),
        Wali_Kelas_NIP: String(row.Wali_Kelas_NIP || '').trim(),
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
    }
    saveDb(db);
    void pushToAppsScript(
      db.Setting_Sekolah.Apps_Script_URL,
      'bulkUpsert',
      'Kelas',
      db.Kelas,
      db.Setting_Sekolah.Spreadsheet_URL
    );
    res.json({ added, updated, total: db.Kelas.length });
  });

  app.put('/api/kelas/bulk-update', requireRoles('Admin'), (req, res) => {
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
    let updatedCount = 0;
    const touched: SheetKelas[] = [];
    for (let i = 0; i < db.Kelas.length; i++) {
      if (!targetSet.has(db.Kelas[i].Nama_Kelas.toLowerCase())) continue;
      if (updates.Tingkat && updates.Tingkat.trim()) db.Kelas[i].Tingkat = updates.Tingkat.trim();
      if (updates.Wali_Kelas_NIP !== undefined && updates.Wali_Kelas_NIP.trim()) {
        db.Kelas[i].Wali_Kelas_NIP = updates.Wali_Kelas_NIP.trim();
      }
      if (typeof updates.Kapasitas === 'number' && updates.Kapasitas > 0) {
        db.Kelas[i].Kapasitas = updates.Kapasitas;
      }
      updatedCount += 1;
      touched.push(db.Kelas[i]);
    }
    saveDb(db);
    if (touched.length > 0) {
      void pushToAppsScript(
        db.Setting_Sekolah.Apps_Script_URL,
        'bulkUpsert',
        'Kelas',
        touched,
        db.Setting_Sekolah.Spreadsheet_URL
      );
    }
    res.json({ updated: updatedCount });
  });

  app.post('/api/kelas/bulk-delete', requireRoles('Admin'), (req, res) => {
    const { namaList } = req.body as { namaList?: string[] };
    if (!Array.isArray(namaList) || namaList.length === 0) {
      res.status(400).json({ error: 'Pilih kelas yang akan dihapus.' });
      return;
    }
    const targetSet = new Set(namaList.map((n) => String(n).trim().toLowerCase()));
    const db = getDb();
    const before = db.Kelas.length;
    db.Kelas = db.Kelas.filter((k) => !targetSet.has(k.Nama_Kelas.toLowerCase()));
    saveDb(db);
    void pushToAppsScript(
      db.Setting_Sekolah.Apps_Script_URL,
      'syncAll',
      'ALL',
      { Kelas: db.Kelas },
      db.Setting_Sekolah.Spreadsheet_URL
    );
    res.json({ deleted: before - db.Kelas.length });
  });

  app.delete('/api/kelas/:namaKelas', requireRoles('Admin'), (req, res) => {
    const target = decodeURIComponent(req.params.namaKelas).toLowerCase();
    const db = getDb();
    const before = db.Kelas.length;
    db.Kelas = db.Kelas.filter((k) => k.Nama_Kelas.toLowerCase() !== target);
    if (db.Kelas.length === before) {
      res.status(404).json({ error: 'Kelas tidak ditemukan.' });
      return;
    }
    saveDb(db);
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
    };

    const targetNisn = role === 'Siswa' ? req.authUser!.nisnNip : (body.NISN || '').trim();
    const siswa = db.Siswa.find((s) => s.NISN === targetNisn);
    if (!siswa) {
      res.status(404).json({ error: 'NISN tidak terdaftar pada Sheet Siswa.' });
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
      const existingIdx = db.Presensi.findIndex((p) => p.Tanggal === tanggal && p.NISN === siswa.NISN);
      if (existingIdx === -1) {
        res.status(400).json({ error: 'Anda belum melakukan Absen Masuk hari ini.' });
        return;
      }
      db.Presensi[existingIdx].Jam_Pulang = jamSekarang;
      if (body.Foto_Bukti_URL) db.Presensi[existingIdx].Foto_Bukti_URL = body.Foto_Bukti_URL;
      saveDb(db);
      void pushToAppsScript(setting.Apps_Script_URL, 'upsert', 'Presensi', db.Presensi[existingIdx]);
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
      Metode: body.Metode || (role === 'Siswa' ? 'GPS+QR+Wajah' : role === 'Guru_Mapel' ? 'Scan QR Mapel' : 'Manual Walas'),
      Mata_Pelajaran: body.Mata_Pelajaran,
    };

    if (existingIdx >= 0) {
      db.Presensi[existingIdx] = record;
    } else {
      db.Presensi.push(record);
    }

    // Log violation automatically if Terlambat or Alpa
    if (status === 'Terlambat' || status === 'Alpa') {
      db.Pelanggaran.push({
        ID: `PLG-${Date.now()}`,
        Tanggal: tanggal,
        NISN: siswa.NISN,
        Nama: siswa.Nama,
        Kelas: siswa.Kelas,
        Jenis_Pelanggaran: status,
        Keterangan:
          status === 'Terlambat'
            ? `Masuk pukul ${jamSekarang} (melewati batas ${setting.Jam_Batas_Terlambat}).`
            : 'Tidak hadir tanpa keterangan.',
        Tindak_Lanjut: 'Notifikasi Orang Tua',
      });
    }

    saveDb(db);
    void pushToAppsScript(setting.Apps_Script_URL, 'upsert', 'Presensi', record);

    // Send automatic Fonnte WhatsApp notification to parent on check-in
    let waLog = null;
    if ((status === 'Hadir' || status === 'Terlambat') && siswa.No_HP_Ortu) {
      const pesan = formatPresensiMessage({
        namaSiswa: siswa.Nama,
        tanggal,
        jamMasuk: record.Jam_Masuk,
        status,
        jarakMeter,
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
    }

    res.status(201).json({
      presensi: record,
      waLog,
      message: `Absensi Berhasil - Selamat Datang, ${siswa.Nama}`,
    });
  });

  // Petugas Gerbang (WKS, Walas, Guru_Mapel, Admin) Scan Barcode Siswa di Depan Gerbang
  app.post(
    '/api/presensi/scan-gerbang',
    requireRoles('WKS', 'Walas', 'Guru_Mapel', 'Admin'),
    async (req: AuthenticatedRequest, res) => {
      const db = getDb();
      const body = req.body as { barcodeOrNisn?: string };
      const rawInput = (body.barcodeOrNisn || '').trim();
      if (!rawInput) {
        res.status(400).json({ error: 'Kode Barcode atau NISN siswa wajib dikirim.' });
        return;
      }

      const cleanNisn = rawInput.replace(/^STAR:/i, '').trim();
      const siswa = db.Siswa.find(
        (s) =>
          s.NISN === cleanNisn ||
          s.NISN.toLowerCase() === rawInput.toLowerCase() ||
          s.QR_Code_Data === rawInput
      );

      if (!siswa) {
        res.status(404).json({
          error: `Siswa dengan Barcode/NISN "${rawInput}" tidak ditemukan dalam database sekolah.`,
        });
        return;
      }

      const tanggal = todayISO();
      const jamSekarang = nowTimeHHMM();
      const setting = db.Setting_Sekolah;

      // Check if already checked-in today
      const existingIdx = db.Presensi.findIndex(
        (p) => p.Tanggal === tanggal && p.NISN === siswa.NISN && !p.Mata_Pelajaran
      );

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
          message: `Siswa ${siswa.Nama} (${siswa.Kelas}) sudah melakukan presensi masuk hari ini pada pukul ${existing.Jam_Masuk} (Status: ${existing.Status}).`,
        });
        return;
      }

      const status: AttendanceStatus =
        jamSekarang > setting.Jam_Batas_Terlambat ? 'Terlambat' : 'Hadir';

      const petugasNama = req.authUser!.nama || req.authUser!.username;
      const petugasRole = req.authUser!.role;
      const metode = `Scan Petugas Gerbang (${petugasRole}: ${petugasNama})`;

      const record: SheetPresensi = {
        ID: existingIdx >= 0 ? db.Presensi[existingIdx].ID : `PRS-${tanggal}-${siswa.NISN}-${Date.now()}`,
        Tanggal: tanggal,
        NISN: siswa.NISN,
        Nama: siswa.Nama,
        Kelas: siswa.Kelas,
        Jam_Masuk: jamSekarang,
        Jam_Pulang: existingIdx >= 0 ? db.Presensi[existingIdx].Jam_Pulang : '',
        Status: status,
        Foto_Bukti_URL: siswa.Foto_Wajah_URL || '',
        Latitude: setting.Latitude_Sekolah,
        Longitude: setting.Longitude_Sekolah,
        Jarak_Meter: 0,
        Metode: metode,
      };

      if (existingIdx >= 0) {
        db.Presensi[existingIdx] = record;
      } else {
        db.Presensi.push(record);
      }

      // Log violation automatically if Terlambat
      if (status === 'Terlambat') {
        db.Pelanggaran.push({
          ID: `PLG-${Date.now()}`,
          Tanggal: tanggal,
          NISN: siswa.NISN,
          Nama: siswa.Nama,
          Kelas: siswa.Kelas,
          Jenis_Pelanggaran: 'Terlambat',
          Keterangan: `Presensi gerbang pukul ${jamSekarang} (melewati batas ${setting.Jam_Batas_Terlambat}). Dicatat oleh petugas ${petugasNama} (${petugasRole}).`,
          Tindak_Lanjut: 'Notifikasi Otomatis Orang Tua',
        });
      }

      saveDb(db);
      void pushToAppsScript(setting.Apps_Script_URL, 'upsert', 'Presensi', record);

      // Send Fonnte WhatsApp notification to parent
      let waLog = null;
      if (siswa.No_HP_Ortu) {
        const pesan = [
          `*STAR ATTENDANCE - PRESENSI GERBANG SEKOLAH*`,
          `Yth. Bapak/Ibu Orang Tua/Wali dari:`,
          `• Nama Siswa: *${siswa.Nama}*`,
          `• NISN: *${siswa.NISN}*`,
          `• Kelas: *${siswa.Kelas}*`,
          `• Tanggal: *${tanggal}*`,
          `• Waktu Masuk: *${jamSekarang} WIB*`,
          `• Status: *${status === 'Terlambat' ? '⚠️ TERLAMBAT' : '✅ HADIR TEPAT WAKTU'}*`,
          `• Petugas Gerbang: *${petugasNama} (${petugasRole})*`,
          ``,
          status === 'Terlambat'
            ? `Catatan: Ananda tiba melewati batas jam masuk (${setting.Jam_Batas_Terlambat} WIB). Mohon perhatian & bimbingannya agar hadir lebih awal.`
            : `Terima kasih atas kedisiplinan Ananda hadir tepat waktu di sekolah.`,
          ``,
          `_STAR - ${setting.Nama_Sekolah}_`,
        ].join('\n');

        waLog = await dispatchFonnteWhatsApp({
          token: getFonnteToken(),
          targetHp: siswa.No_HP_Ortu,
          namaPenerima: `Orang Tua ${siswa.Nama}`,
          jenis: `Scan Gerbang ${status}`,
          message: pesan,
        });
        db.WhatsAppLogs.unshift(waLog);
        saveDb(db);
      }

      res.status(201).json({
        presensi: record,
        siswa,
        petugas: { nama: petugasNama, role: petugasRole },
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
      };

      db.Presensi[idx] = updated;
      saveDb(db);
      void pushToAppsScript(
        db.Setting_Sekolah.Apps_Script_URL,
        'upsert',
        'Presensi',
        updated,
        db.Setting_Sekolah.Spreadsheet_URL
      );

      res.json({
        presensi: updated,
        message: `Kehadiran ${updated.Nama} (${updated.Tanggal}) berhasil diperbarui ke ${updated.Status}.`,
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
      const existingIdx = db.Presensi.findIndex((p) => p.Tanggal === item.Tanggal && p.NISN === siswa.NISN);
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
      void pushToAppsScript(setting.Apps_Script_URL, 'upsert', 'Presensi', record);
    }

    saveDb(db);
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
      rows = rows.filter((r) => r.Kelas === kelasWali && r.Tipe_Pemohon !== 'Guru');
    } else if (role === 'WKS') {
      rows = rows.filter((r) => r.Tipe_Pemohon !== 'Guru');
    }
    res.json(rows.slice().sort((a, b) => b.Tanggal.localeCompare(a.Tanggal)));
  });

  app.post('/api/izin', requireRoles('Siswa', 'Walas', 'Guru_Mapel', 'WKS', 'Admin'), (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const role = req.authUser!.role;
    const body = req.body as Partial<SheetIzin>;
    const isGuru = role === 'Walas' || role === 'Guru_Mapel' || role === 'WKS';
    const nisnNip = role === 'Siswa' ? req.authUser!.nisnNip : body.NISN || req.authUser!.nisnNip;

    let nama = req.authUser!.nama;
    let kelas = body.Kelas || '';
    if (!isGuru) {
      const siswa = db.Siswa.find((s) => s.NISN === nisnNip);
      if (siswa) {
        nama = siswa.Nama;
        kelas = siswa.Kelas;
      }
    }

    const record: SheetIzin = {
      ID: `IZN-${Date.now()}`,
      Tanggal: body.Tanggal || todayISO(),
      NISN: nisnNip,
      Nama: nama,
      Kelas: kelas || 'Guru/Staf',
      Jenis: body.Jenis === 'Sakit' ? 'Sakit' : 'Izin',
      Alasan: String(body.Alasan || '').trim(),
      Bukti_Foto_URL: String(body.Bukti_Foto_URL || ''),
      Status_Approve: 'Pending',
      Diapprove_Oleh: '',
      Durasi_Hari: Number(body.Durasi_Hari) || 1,
      Tipe_Pemohon: isGuru ? 'Guru' : 'Siswa',
    };

    if (!record.Alasan) {
      res.status(400).json({ error: 'Alasan izin/sakit wajib diisi.' });
      return;
    }

    db.Izin.unshift(record);
    saveDb(db);
    void pushToAppsScript(db.Setting_Sekolah.Apps_Script_URL, 'upsert', 'Izin', record);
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

    if (statusApprove === 'Disetujui' && item.Tipe_Pemohon !== 'Guru') {
      const existingPresensi = db.Presensi.findIndex((p) => p.Tanggal === item.Tanggal && p.NISN === item.NISN);
      const presRecord: SheetPresensi = {
        ID: existingPresensi >= 0 ? db.Presensi[existingPresensi].ID : `PRS-${item.Tanggal}-${item.NISN}`,
        Tanggal: item.Tanggal,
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
      if (existingPresensi >= 0) db.Presensi[existingPresensi] = presRecord;
      else db.Presensi.push(presRecord);
    }

    saveDb(db);
    void pushToAppsScript(db.Setting_Sekolah.Apps_Script_URL, 'upsert', 'Izin', item);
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

  app.post('/api/pelanggaran', requireRoles('Admin', 'WKS', 'Kepsek'), (req, res) => {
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
    void pushToAppsScript(db.Setting_Sekolah.Apps_Script_URL, 'upsert', 'Pelanggaran', record);
    res.status(201).json(record);
  });

  app.patch('/api/pelanggaran/:id', requireRoles('Admin', 'WKS', 'Kepsek'), (req, res) => {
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
    res.json(db.Pelanggaran[idx]);
  });

  // SETTINGS & ROLE PERMISSIONS (Spreadsheet & Apps Script URLs restricted to Admin only)
  app.get('/api/settings', (req: AuthenticatedRequest, res) => {
    const role = req.authUser?.role || 'Siswa';
    res.json(sanitizeSettingsForRole(getDb().Setting_Sekolah, role));
  });

  app.put('/api/settings', requireRoles('Admin'), async (req, res) => {
    const db = getDb();
    const body = req.body as Partial<typeof db.Setting_Sekolah> & { Fonnte_Token?: string };

    if (body.Apps_Script_URL !== undefined && body.Apps_Script_URL.trim() !== '') {
      const check = validateAppsScriptUrl(body.Apps_Script_URL);
      if (!check.valid) {
        res.status(400).json({ error: check.error });
        return;
      }
      const safeCheck = await resolveSafeRemoteUrl(body.Apps_Script_URL, 'appsScript');
      if (!safeCheck.ok) {
        res.status(400).json({ error: safeCheck.error || 'URL Apps Script tidak valid.' });
        return;
      }
    }

    if (body.Spreadsheet_URL !== undefined && body.Spreadsheet_URL.trim() !== '') {
      const checkSheet = validateSpreadsheetUrl(body.Spreadsheet_URL);
      if (!checkSheet.valid) {
        res.status(400).json({ error: checkSheet.error });
        return;
      }
      const safeSheet = await resolveSafeRemoteUrl(body.Spreadsheet_URL, 'spreadsheet');
      if (!safeSheet.ok) {
        res.status(400).json({ error: safeSheet.error || 'Link Google Spreadsheet tidak valid.' });
        return;
      }
    }

    if (typeof body.Fonnte_Token === 'string' && body.Fonnte_Token.trim() !== '') {
      setFonnteToken(body.Fonnte_Token.trim());
    }

    db.Setting_Sekolah = {
      ...db.Setting_Sekolah,
      Nama_Sekolah: body.Nama_Sekolah ?? db.Setting_Sekolah.Nama_Sekolah,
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
      Spreadsheet_URL:
        body.Spreadsheet_URL !== undefined ? body.Spreadsheet_URL.trim() : db.Setting_Sekolah.Spreadsheet_URL,
      Apps_Script_URL:
        body.Apps_Script_URL !== undefined ? body.Apps_Script_URL.trim() : db.Setting_Sekolah.Apps_Script_URL,
      Logo_Sekolah_URL:
        body.Logo_Sekolah_URL !== undefined ? body.Logo_Sekolah_URL.trim() : db.Setting_Sekolah.Logo_Sekolah_URL,
      Banner_Sekolah_URL:
        body.Banner_Sekolah_URL !== undefined ? body.Banner_Sekolah_URL.trim() : db.Setting_Sekolah.Banner_Sekolah_URL,
      Nama_Kepsek: body.Nama_Kepsek ?? db.Setting_Sekolah.Nama_Kepsek,
      NIP_Kepsek: body.NIP_Kepsek ?? db.Setting_Sekolah.NIP_Kepsek,
      Nama_WKS: body.Nama_WKS ?? db.Setting_Sekolah.Nama_WKS,
      NIP_WKS: body.NIP_WKS ?? db.Setting_Sekolah.NIP_WKS,
      Nama_Walas_Default: body.Nama_Walas_Default ?? db.Setting_Sekolah.Nama_Walas_Default,
      NIP_Walas_Default: body.NIP_Walas_Default ?? db.Setting_Sekolah.NIP_Walas_Default,
      TTD_Barcode_Aktif:
        typeof body.TTD_Barcode_Aktif === 'boolean'
          ? body.TTD_Barcode_Aktif
          : db.Setting_Sekolah.TTD_Barcode_Aktif,
      Alamat_Sekolah: body.Alamat_Sekolah ?? db.Setting_Sekolah.Alamat_Sekolah,
      Auto_Sync_Interval_Min:
        typeof body.Auto_Sync_Interval_Min === 'number' && body.Auto_Sync_Interval_Min >= 0
          ? body.Auto_Sync_Interval_Min
          : db.Setting_Sekolah.Auto_Sync_Interval_Min,
      Fonnte_Configured: Boolean(getFonnteToken()),
    };

    if (!db.Setting_Sekolah.Spreadsheet_URL && !db.Setting_Sekolah.Apps_Script_URL) {
      db.Setting_Sekolah.Last_Sync_At = '';
      db.Setting_Sekolah.Last_Sync_Status = 'Belum';
      db.Setting_Sekolah.Last_Sync_Message = 'Koneksi database Google Spreadsheet belum terhubung.';
    }

    saveDb(db);
    if (db.Setting_Sekolah.Apps_Script_URL) {
      void pushToAppsScript(db.Setting_Sekolah.Apps_Script_URL, 'upsert', 'Setting_Sekolah', db.Setting_Sekolah);
    }
    res.json(db.Setting_Sekolah);
  });

  app.get('/api/role-permissions', (_req, res) => {
    res.json(getDb().Setting_Sekolah.Role_Permissions);
  });

  app.put('/api/role-permissions', requireRoles('Admin'), (req, res) => {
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

  app.post('/api/notifications/whatsapp', requireRoles('Admin', 'WKS', 'Walas', 'Kepsek'), async (req, res) => {
    const { targetHp, namaPenerima, jenis, message, nisn, mode } = req.body as {
      targetHp?: string;
      namaPenerima?: string;
      jenis?: string;
      message?: string;
      nisn?: string;
      mode?: 'teguran_terlambat' | 'custom';
    };

    const db = getDb();
    let finalTarget = targetHp || '';
    let finalName = namaPenerima || 'Penerima';
    let finalMessage = message || '';

    if (mode === 'teguran_terlambat' && nisn) {
      const siswa = db.Siswa.find((s) => s.NISN === nisn);
      if (!siswa) {
        res.status(404).json({ error: 'Siswa tidak ditemukan.' });
        return;
      }
      const lateCount = db.Presensi.filter((p) => p.NISN === nisn && p.Status === 'Terlambat').length;
      finalTarget = siswa.No_HP_Ortu;
      finalName = `Orang Tua ${siswa.Nama}`;
      finalMessage = formatTeguranTerlambatMessage({
        namaSiswa: siswa.Nama,
        kelas: siswa.Kelas,
        jumlahTerlambat: lateCount || 3,
      });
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
    res.json(log);
  });

  // 08:00 ALPA AUTO-CHECK & WA ALERT
  app.post('/api/cron/check-alpa', requireRoles('Admin', 'WKS'), async (_req, res) => {
    const db = getDb();
    const today = todayISO();
    const markedSet = new Set(db.Presensi.filter((p) => p.Tanggal === today).map((p) => p.NISN));
    const unmarked = db.Siswa.filter((s) => !markedSet.has(s.NISN));

    const logs = [];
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
      db.Pelanggaran.unshift({
        ID: `PLG-${Date.now()}-${siswa.NISN}`,
        Tanggal: today,
        NISN: siswa.NISN,
        Nama: siswa.Nama,
        Kelas: siswa.Kelas,
        Jenis_Pelanggaran: 'Alpa',
        Keterangan: 'Belum tercatat hadir melewati pukul 08:00.',
        Tindak_Lanjut: 'WA Otomatis ke Orang Tua',
      });

      if (siswa.No_HP_Ortu) {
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
    const pushed = await pushToAppsScript(
      db.Setting_Sekolah.Apps_Script_URL,
      actionName,
      'ALL',
      {
        Users: db.Users.map(toPublicUser),
        Siswa: db.Siswa,
        Guru: db.Guru,
        Kelas: db.Kelas,
        Presensi: db.Presensi,
        Izin: db.Izin,
        Setting_Sekolah: db.Setting_Sekolah,
        Pelanggaran: db.Pelanggaran,
      },
      db.Setting_Sekolah.Spreadsheet_URL
    );
    if (!db.Setting_Sekolah.Spreadsheet_URL && pushed.spreadsheetUrl) {
      db.Setting_Sekolah.Spreadsheet_URL = pushed.spreadsheetUrl;
    }
    db.Setting_Sekolah.Last_Sync_At = new Date().toISOString();
    db.Setting_Sekolah.Last_Sync_Status = pushed.synced ? 'Sukses' : 'Gagal';
    db.Setting_Sekolah.Last_Sync_Message = pushed.message;
    saveDb(db);
    return pushed;
  }

  app.post('/api/sheets/sync', requireRoles('Admin', 'Kepsek', 'Walas'), async (req, res) => {
    const db = getDb();
    const { direction } = req.body as { direction?: 'push' | 'pull' | 'ensureAndPush' };
    if (!db.Setting_Sekolah.Apps_Script_URL) {
      res.status(400).json({ error: 'URL Google Apps Script belum diatur di Pengaturan -> Spreadsheet & Fonnte.' });
      return;
    }

    if (direction === 'pull') {
      const pulled = await pullFromAppsScript(
        db.Setting_Sekolah.Apps_Script_URL,
        db.Setting_Sekolah.Spreadsheet_URL
      );
      db.Setting_Sekolah.Last_Sync_At = new Date().toISOString();
      if (!pulled.ok || !pulled.data) {
        db.Setting_Sekolah.Last_Sync_Status = 'Gagal';
        db.Setting_Sekolah.Last_Sync_Message = pulled.error || 'Gagal menarik data.';
        saveDb(db);
        res.status(502).json({ error: pulled.error });
        return;
      }
      const { importedCounts } = hydrateDatabaseFromSheets(pulled.data);
      const updatedDb = getDb();
      if (!updatedDb.Setting_Sekolah.Spreadsheet_URL && pulled.spreadsheetUrl) {
        updatedDb.Setting_Sekolah.Spreadsheet_URL = pulled.spreadsheetUrl;
      }
      updatedDb.Setting_Sekolah.Last_Sync_Status = 'Sukses';
      updatedDb.Setting_Sekolah.Last_Sync_Message = 'Data berhasil ditarik dari Google Spreadsheet.';
      saveDb(updatedDb);
      res.json({
        message: 'Data berhasil ditarik dan disinkronkan dari Google Spreadsheet.',
        importedCounts,
        settings: updatedDb.Setting_Sekolah,
      });
      return;
    }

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
      settings: getDb().Setting_Sekolah,
    });
  });

  app.get('/api/backup', requireRoles('Admin'), (_req, res) => {
    const db = getDb();
    syncDerivedKelas(db);
    res.json({
      exportedAt: new Date().toISOString(),
      Users: db.Users.map(toPublicUser),
      Siswa: db.Siswa,
      Guru: db.Guru,
      Kelas: db.Kelas,
      Presensi: db.Presensi,
      Izin: db.Izin,
      Setting_Sekolah: db.Setting_Sekolah,
      Pelanggaran: db.Pelanggaran,
    });
  });

  app.post('/api/restore', requireRoles('Admin'), (req, res) => {
    const body = req.body as {
      Users?: unknown[];
      Siswa?: unknown[];
      Guru?: unknown[];
      Kelas?: unknown[];
      Presensi?: unknown[];
      Izin?: unknown[];
      Setting_Sekolah?: unknown;
      Pelanggaran?: unknown[];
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
    void pushToAppsScript(
      updatedDb.Setting_Sekolah.Apps_Script_URL,
      'ensureAndSyncAll',
      'ALL',
      {
        Users: updatedDb.Users.map(toPublicUser),
        Siswa: updatedDb.Siswa,
        Guru: updatedDb.Guru,
        Kelas: updatedDb.Kelas,
        Presensi: updatedDb.Presensi,
        Izin: updatedDb.Izin,
        Setting_Sekolah: updatedDb.Setting_Sekolah,
        Pelanggaran: updatedDb.Pelanggaran,
      },
      updatedDb.Setting_Sekolah.Spreadsheet_URL
    );
    res.json({
      message: 'Database STAR berhasil direstore dari cadangan.',
      restoredCounts,
      settings: updatedDb.Setting_Sekolah,
    });
  });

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
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`STAR Attendance server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start STAR server:', err);
  process.exit(1);
});
