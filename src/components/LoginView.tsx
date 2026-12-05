import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Database,
  ExternalLink,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Link2,
  Lock,
  Moon,
  RefreshCw,
  ShieldCheck,
  Sun,
  Unlink,
  User,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { FULL_GOOGLE_APPS_SCRIPT } from '../lib/apps-script-source';
import { exportDatabaseExcelWorkbook } from '../lib/export-utils';
import { DEFAULT_ROLE_PERMISSIONS } from '../types/star';

const DEFAULT_LOGO = '/assets/aistudio/Gemini_Generated_Image_grui3grui3grui3g_b56b68ad.jpg';

export const LoginView: React.FC = () => {
  const { authStatus, login, bootstrapAdmin, refreshAuthStatus } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const needsBootstrap = Boolean(authStatus?.needsBootstrap);
  const hasUsers = Boolean(authStatus?.hasUsers);
  const databaseConnected = Boolean(authStatus?.databaseConnected);
  const canLogin = databaseConnected || hasUsers;
  const showInitialDbSetup = !canLogin || needsBootstrap;
  const logoSrc = authStatus?.logoUrl?.trim() || DEFAULT_LOGO;

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [namaLengkap, setNamaLengkap] = useState('');
  const [noHp, setNoHp] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Database Configuration Modal State (Admin-only when Admin exists)
  const [dbModalOpen, setDbModalOpen] = useState(false);
  const [adminUnlocked, setAdminUnlocked] = useState(false);
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [showScriptCode, setShowScriptCode] = useState(false);
  const [scriptCopied, setScriptCopied] = useState(false);
  const [spreadsheetUrl, setSpreadsheetUrl] = useState('');
  const [appsScriptUrl, setAppsScriptUrl] = useState('');
  const [adminUserVerify, setAdminUserVerify] = useState('');
  const [adminPassVerify, setAdminPassVerify] = useState('');
  const [pullAfterSave, setPullAfterSave] = useState(true);
  const [dbBusy, setDbBusy] = useState(false);
  const [disconnectConfirmOpen, setDisconnectConfirmOpen] = useState(false);
  const [disconnectBusy, setDisconnectBusy] = useState(false);
  const [dbFeedback, setDbFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (!dbModalOpen) {
      setAdminUnlocked(false);
      setAdminPassVerify('');
      setShowScriptCode(false);
      setDisconnectConfirmOpen(false);
      setDbFeedback(null);
      return;
    }
    setDbFeedback(null);
    if (!needsBootstrap) return;
    void (async () => {
      try {
        const res = await fetch('/api/setup/database', { credentials: 'include' });
        if (res.ok) {
          const data = (await res.json()) as {
            spreadsheetUrl?: string;
            appsScriptUrl?: string;
          };
          setSpreadsheetUrl(data.spreadsheetUrl || '');
          setAppsScriptUrl(data.appsScriptUrl || '');
        }
      } catch {
        // ignore offline error
      }
    })();
  }, [dbModalOpen, needsBootstrap]);

  const handleVerifyAdminForDb = async (e: React.FormEvent) => {
    e.preventDefault();
    setDbFeedback(null);
    setVerifyBusy(true);
    try {
      const res = await fetch('/api/setup/database/verify', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'STAR-PWA',
        },
        body: JSON.stringify({
          adminUsername: adminUserVerify.trim(),
          adminPassword: adminPassVerify,
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        verified?: boolean;
        spreadsheetUrl?: string;
        appsScriptUrl?: string;
      };
      if (!res.ok || !json.verified) {
        throw new Error(json.error || 'Verifikasi Admin gagal.');
      }
      setSpreadsheetUrl(json.spreadsheetUrl || '');
      setAppsScriptUrl(json.appsScriptUrl || '');
      setAdminUnlocked(true);
    } catch (err) {
      setDbFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Verifikasi Admin gagal.',
      });
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleCopyAppsScript = async () => {
    await navigator.clipboard.writeText(FULL_GOOGLE_APPS_SCRIPT);
    setScriptCopied(true);
    setTimeout(() => setScriptCopied(false), 2200);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canLogin) {
      setError('Database belum terkoneksi dan belum ada akun terdaftar. Silakan hubungi Admin untuk menghubungkan database terlebih dahulu.');
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      if (needsBootstrap) {
        await bootstrapAdmin({ username, password, namaLengkap, noHp });
      } else {
        await login(username, password);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Terjadi kesalahan.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveDatabaseSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setDbFeedback(null);
    setDbBusy(true);
    try {
      const res = await fetch('/api/setup/database', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'STAR-PWA',
        },
        body: JSON.stringify({
          Spreadsheet_URL: spreadsheetUrl.trim(),
          Apps_Script_URL: appsScriptUrl.trim(),
          pullAfterSave,
          adminUsername: adminUserVerify.trim() || undefined,
          adminPassword: adminPassVerify || undefined,
        }),
      });
      const json = (await res.json()) as { error?: string; message?: string };
      if (!res.ok) {
        throw new Error(json.error || 'Gagal menyimpan konfigurasi database.');
      }
      setDbFeedback({
        type: 'ok',
        text: json.message || 'Konfigurasi database Google Spreadsheet berhasil disimpan.',
      });
      await refreshAuthStatus();
    } catch (err) {
      setDbFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menyimpan pengaturan database.',
      });
    } finally {
      setDbBusy(false);
    }
  };

  const handleDisconnectDatabaseSetup = async () => {
    setDbFeedback(null);
    setDisconnectBusy(true);
    try {
      const res = await fetch('/api/setup/database/disconnect', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'STAR-PWA',
        },
        body: JSON.stringify({
          adminUsername: adminUserVerify.trim() || undefined,
          adminPassword: adminPassVerify || undefined,
        }),
      });
      const json = (await res.json()) as { error?: string; message?: string };
      if (!res.ok) {
        throw new Error(json.error || 'Gagal memutuskan koneksi database.');
      }
      setSpreadsheetUrl('');
      setAppsScriptUrl('');
      setDisconnectConfirmOpen(false);
      setDbFeedback({
        type: 'ok',
        text: json.message || 'Koneksi ke database Google Spreadsheet berhasil diputuskan.',
      });
      await refreshAuthStatus();
    } catch (err) {
      setDbFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal memutuskan koneksi database.',
      });
    } finally {
      setDisconnectBusy(false);
    }
  };

  const handleDownloadStarterExcel = () => {
    exportDatabaseExcelWorkbook({
      Users: [],
      Siswa: [],
      Guru: [],
      Presensi: [],
      Izin: [],
      Pelanggaran: [],
      Setting_Sekolah: {
        Nama_Sekolah: authStatus?.schoolName || 'SMA Tarakanita — School of Tarakanita',
        Alamat_Sekolah: 'Jl. Pulo Raya IV No. 17, Jakarta Selatan',
        Latitude_Sekolah: -6.24468,
        Longitude_Sekolah: 106.79856,
        Radius_Meter: 150,
        Jam_Batas_Terlambat: '07:00',
        Jam_Pulang_Min: '15:00',
        Auto_Sync_Interval_Min: 5,
        Spreadsheet_URL: spreadsheetUrl,
        Apps_Script_URL: '',
        Logo_Sekolah_URL: logoSrc,
        Banner_Sekolah_URL: '',
        Nama_Kepsek: 'Dr. Yohanes Adi Wijaya, M.Pd.',
        NIP_Kepsek: '197504122001121003',
        Nama_WKS: 'Maria Magdalena Sari, S.Pd.',
        NIP_WKS: '198108202006042011',
        Nama_Walas_Default: 'Ignatius Budi Santoso, S.Si.',
        NIP_Walas_Default: '198703152010011008',
        TTD_Barcode_Aktif: true,
        Fonnte_Configured: false,
        Last_Sync_At: '',
        Last_Sync_Status: 'Belum',
        Last_Sync_Message: '',
        Role_Permissions: DEFAULT_ROLE_PERMISSIONS,
      },
    });
  };

  return (
    <div className="min-h-screen bg-[#11295B] dark:bg-slate-950 text-white flex flex-col justify-between">
      <header className="flex items-center justify-between gap-2 px-4 py-3.5 sm:px-8 border-b border-white/10">
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-10 w-10 rounded-full bg-white p-[2px] shrink-0 overflow-hidden shadow-xs">
            <img
              src={logoSrc}
              alt="Logo STAR School of Tarakanita"
              className="h-full w-full rounded-full object-cover"
              referrerPolicy="no-referrer"
            />
          </div>
          <div className="min-w-0">
            <span className="block font-display text-sm sm:text-base font-bold tracking-tight truncate">
              STAR (School of Tarakanita Attendance Record)
            </span>
            <span className="block text-[11px] text-[#D4AF37] truncate">
              Kedisiplinan yang Terdata dengan Presisi.
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {showInitialDbSetup && (
            <button
              type="button"
              onClick={() => setDbModalOpen(true)}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-white/25 bg-white/10 px-3 text-xs font-semibold text-white hover:bg-white/20 transition whitespace-nowrap"
            >
              <Database className="h-4 w-4 text-[#D4AF37]" />
              <span className="hidden sm:inline">Aktivasi Database (Admin)</span>
            </button>
          )}
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Ubah ke Tema Terang' : 'Ubah ke Tema Gelap'}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-white/25 bg-white/10 px-3 text-xs font-semibold text-white hover:bg-white/20 transition whitespace-nowrap"
          >
            {theme === 'dark' ? (
              <Sun className="h-4 w-4 text-[#D4AF37]" />
            ) : (
              <Moon className="h-4 w-4 text-[#D4AF37]" />
            )}
            <span className="hidden sm:inline">{theme === 'dark' ? 'Terang' : 'Gelap'}</span>
          </button>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-1 items-center px-4 py-8 sm:px-8">
        <div className="grid w-full grid-cols-1 items-center gap-8 lg:grid-cols-12">
          {/* Left Branding Showcase */}
          <div className="lg:col-span-6 text-center lg:text-left">
            <div className="mx-auto lg:mx-0 mb-6 inline-flex rounded-full bg-white p-[2px] shadow-lg overflow-hidden">
              <img
                src={logoSrc}
                alt="STAR - School of Tarakanita Attendance Record"
                className="h-28 w-28 sm:h-36 sm:w-36 rounded-full object-cover"
                referrerPolicy="no-referrer"
              />
            </div>

            <h1 className="font-display text-2xl sm:text-4xl font-extrabold tracking-tight text-white [text-wrap:balance]">
              STAR (School of Tarakanita Attendance Record)
            </h1>
            <p className="mt-3 text-base sm:text-lg font-medium text-[#D4AF37]">
              &ldquo;Kedisiplinan yang Terdata dengan Presisi.&rdquo;
            </p>
            <p className="mt-4 max-w-xl mx-auto lg:mx-0 text-sm leading-relaxed text-slate-200">
              Sistem presensi siswa berbasis Progressive Web App dengan verifikasi 3 langkah
              (GPS Geofencing, Scan QR Kartu Pelajar, dan Pengenalan Wajah) yang terhubung ke
              Google Spreadsheet serta notifikasi WhatsApp otomatis ke orang tua.
            </p>

            <div className="mt-6 grid grid-cols-3 gap-3 text-left max-w-md mx-auto lg:mx-0">
              <div className="rounded-xl border border-white/15 bg-white/5 p-3">
                <p className="text-xs font-semibold text-[#D4AF37]">7 Peran RBAC</p>
                <p className="mt-0.5 text-xs text-slate-200">Admin hingga Orang Tua</p>
              </div>
              <div className="rounded-xl border border-white/15 bg-white/5 p-3">
                <p className="text-xs font-semibold text-[#D4AF37]">3 Verifikasi</p>
                <p className="mt-0.5 text-xs text-slate-200">GPS, QR &amp; Wajah</p>
              </div>
              <div className="rounded-xl border border-white/15 bg-white/5 p-3">
                <p className="text-xs font-semibold text-[#D4AF37]">Mode Offline</p>
                <p className="mt-0.5 text-xs text-slate-200">Auto-Sync Saat Online</p>
              </div>
            </div>
          </div>

          {/* Right Auth Form */}
          <div className="lg:col-span-6">
            <div className="mx-auto w-full max-w-md rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 text-slate-900 dark:text-slate-100 shadow-2xl">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#1E3A8A] text-[#D4AF37] shrink-0">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                    {!canLogin
                      ? 'Hubungkan Database Terlebih Dahulu'
                      : needsBootstrap
                        ? 'Buat Akun Admin Pertama'
                        : 'Masuk ke Akun STAR'}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {!canLogin
                      ? 'Tombol login dinonaktifkan hingga koneksi database Google Spreadsheet diatur.'
                      : needsBootstrap
                        ? 'Database sudah terkoneksi. Buat akun Operator / Admin pertama untuk memulai.'
                        : 'Gunakan username & password yang terdaftar di sistem sekolah.'}
                  </p>
                </div>
              </div>

              {!canLogin && (
                <div className="mt-4 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 text-xs space-y-2 text-amber-900 dark:text-amber-200">
                  <p className="font-semibold">
                    Aktivasi Awal Sekolah: Hubungkan Spreadsheet &amp; Google Script (Khusus Admin)
                  </p>
                  <p className="text-[11px] leading-relaxed">
                    Admin cukup mengatur koneksi Spreadsheet &amp; Apps Script <strong>satu kali di sini</strong>. Setelah aktif atau akun pengguna tersedia, seluruh <strong>Siswa, Orang Tua &amp; Guru</strong> langsung login otomatis tanpa perlu setting apa pun.
                  </p>
                  <button
                    type="button"
                    onClick={() => setDbModalOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#1E3A8A] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#172e6e] transition"
                  >
                    <Database className="h-3.5 w-3.5 text-[#D4AF37]" />
                    <span>Setting Spreadsheet &amp; Script Google (Admin)</span>
                  </button>
                </div>
              )}

              {canLogin && needsBootstrap && (
                <div className="mt-4 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-xs font-medium text-emerald-800 dark:text-emerald-200">
                  Database terkoneksi! Belum ada pengguna Admin pada sistem — silakan buat akun Admin terlebih dahulu di form bawah ini.
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="mt-4 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs font-medium text-rose-700 dark:text-rose-200"
                >
                  {error}
                </div>
              )}

              <form onSubmit={handleSubmit} className="mt-6 space-y-4">
                {needsBootstrap && (
                  <>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                        Nama Lengkap Operator / Admin
                      </label>
                      <input
                        type="text"
                        required
                        disabled={!canLogin}
                        value={namaLengkap}
                        onChange={(e) => setNamaLengkap(e.target.value)}
                        placeholder="Contoh: Antonius Operator TU"
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white disabled:opacity-50 focus:border-[#1E3A8A] dark:focus:border-[#D4AF37] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/20"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                        Nomor WhatsApp Admin (Opsional)
                      </label>
                      <input
                        type="tel"
                        disabled={!canLogin}
                        value={noHp}
                        onChange={(e) => setNoHp(e.target.value)}
                        placeholder="62812xxxxxxxx"
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white disabled:opacity-50 focus:border-[#1E3A8A] dark:focus:border-[#D4AF37] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/20"
                      />
                    </div>
                  </>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Username / NISN / NIP
                  </label>
                  <div className="relative">
                    <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      required
                      disabled={!canLogin}
                      autoComplete="username"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder={needsBootstrap ? 'admin' : 'Masukkan username'}
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 py-2.5 pl-10 pr-3.5 text-sm text-slate-900 dark:text-white disabled:opacity-50 focus:border-[#1E3A8A] dark:focus:border-[#D4AF37] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/20"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    Password
                  </label>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type={showPass ? 'text' : 'password'}
                      required
                      disabled={!canLogin}
                      minLength={6}
                      autoComplete={needsBootstrap ? 'new-password' : 'current-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Minimal 6 karakter"
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 py-2.5 pl-10 pr-10 text-sm text-slate-900 dark:text-white disabled:opacity-50 focus:border-[#1E3A8A] dark:focus:border-[#D4AF37] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/20"
                    />
                    <button
                      type="button"
                      disabled={!canLogin}
                      onClick={() => setShowPass((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 disabled:opacity-40"
                      aria-label={showPass ? 'Sembunyikan password' : 'Lihat password'}
                    >
                      {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={!canLogin || submitting}
                  className="flex w-full min-h-[46px] items-center justify-center gap-2 rounded-xl bg-[#1E3A8A] px-5 py-3 text-sm font-semibold text-white shadow-sm hover:bg-[#172e6e] disabled:bg-slate-300 disabled:text-slate-500 dark:disabled:bg-slate-800 dark:disabled:text-slate-500 disabled:cursor-not-allowed transition"
                >
                  <span>
                    {submitting
                      ? 'Memproses...'
                      : !canLogin
                        ? 'Login Nonaktif (Hubungkan Database)'
                        : needsBootstrap
                          ? 'Buat Akun Admin & Masuk'
                          : 'Masuk ke Sistem STAR'}
                  </span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </form>

              <div className="mt-5 pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                {showInitialDbSetup ? (
                  <button
                    type="button"
                    onClick={() => setDbModalOpen(true)}
                    className="inline-flex items-center gap-1.5 font-semibold text-[#1E3A8A] dark:text-[#D4AF37] hover:underline"
                  >
                    <Database className="h-3.5 w-3.5" />
                    <span>Setting Spreadsheet &amp; Script (Admin)</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setDbModalOpen(true)}
                    className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:text-[#1E3A8A] dark:hover:text-[#D4AF37] transition"
                  >
                    <Lock className="h-3.5 w-3.5" />
                    <span>Setting DB (Khusus Admin)</span>
                  </button>
                )}
                <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                  <CheckCircle2
                    className={`h-3.5 w-3.5 ${
                      canLogin ? 'text-emerald-600' : 'text-amber-500'
                    }`}
                  />
                  <span>
                    {databaseConnected
                      ? 'Database Sekolah Aktif (Siap Login)'
                      : hasUsers
                        ? 'Server Sekolah Aktif (Siap Login)'
                        : 'Menunggu Aktivasi Admin'}
                  </span>
                </span>
              </div>

              {needsBootstrap && databaseConnected && (
                <p className="mt-3 text-center text-[11px] text-slate-500 dark:text-slate-400">
                  Setelah membuat akun Admin, Anda dapat memuat Data Percobaan seluruh halaman di menu Pengaturan.
                </p>
              )}
            </div>
          </div>
        </div>
      </main>

      <footer className="px-6 py-4 text-center text-xs text-slate-300 border-t border-white/10">
        STAR — School of Tarakanita Attendance Record &middot; v1.0.0 - 2026 &middot; Antonius Seno Pratomo
      </footer>

      {/* Database & Google Script Settings Modal on Login Page (Protected for Admin) */}
      {dbModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs">
          <div className="w-full max-w-xl rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 bg-[#11295B] px-5 py-4 text-white">
              <div className="flex items-center gap-2.5">
                <Database className="h-5 w-5 text-[#D4AF37]" />
                <div>
                  <h3 className="text-sm font-bold">
                    {!needsBootstrap && !adminUnlocked
                      ? 'Verifikasi Admin — Pengaturan Database Sekolah'
                      : 'Pengaturan Database Spreadsheet & Google Script'}
                  </h3>
                  <p className="text-[11px] text-slate-300">
                    {!needsBootstrap && !adminUnlocked
                      ? 'Non-admin (Siswa/Ortu/Guru) langsung login di halaman utama tanpa mengakses bagian ini.'
                      : 'Siapkan Spreadsheet, salin Script Google (Code.gs), dan tempel URL /exec.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDbModalOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-200 hover:bg-white/15"
                aria-label="Tutup dialog"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {!needsBootstrap && !adminUnlocked ? (
              <form onSubmit={handleVerifyAdminForDb} className="p-5 space-y-4">
                {dbFeedback && (
                  <div
                    className={`rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
                      dbFeedback.type === 'ok'
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200'
                        : 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200'
                    }`}
                  >
                    {dbFeedback.text}
                  </div>
                )}

                <div className="rounded-2xl border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 p-4 text-xs text-amber-900 dark:text-amber-200 space-y-1">
                  <p className="font-bold flex items-center gap-1.5">
                    <Lock className="h-4 w-4 shrink-0" />
                    <span>Area Terkunci Khusus Admin Sekolah</span>
                  </p>
                  <p className="leading-relaxed">
                    Link Google Spreadsheet dan Google Apps Script disembunyikan demi privasi data sekolah. Jika Anda Siswa, Orang Tua, atau Guru, silakan tutup jendela ini dan langsung masuk menggunakan form Login utama.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Username Admin
                    </label>
                    <input
                      type="text"
                      required
                      value={adminUserVerify}
                      onChange={(e) => setAdminUserVerify(e.target.value)}
                      placeholder="Masukkan username Admin"
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Password Admin
                    </label>
                    <input
                      type="password"
                      required
                      value={adminPassVerify}
                      onChange={(e) => setAdminPassVerify(e.target.value)}
                      placeholder="Masukkan password Admin"
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setDbModalOpen(false)}
                    className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    Kembali ke Login
                  </button>
                  <button
                    type="submit"
                    disabled={verifyBusy}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#1E3A8A] px-4 py-2 text-xs font-bold text-white hover:bg-[#172e6e] disabled:opacity-50"
                  >
                    <ShieldCheck className="h-4 w-4 text-[#D4AF37]" />
                    <span>{verifyBusy ? 'Memverifikasi...' : 'Verifikasi & Buka Pengaturan DB'}</span>
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleSaveDatabaseSetup} className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
                {dbFeedback && (
                  <div
                    className={`rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
                      dbFeedback.type === 'ok'
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200'
                        : 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200'
                    }`}
                  >
                    {dbFeedback.text}
                  </div>
                )}

                {/* Panduan singkat 3 langkah untuk Admin pertama kali */}
                <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-3.5 text-[11px] space-y-1.5 text-slate-700 dark:text-slate-300">
                  <p className="font-bold text-[#1E3A8A] dark:text-[#D4AF37]">
                    Alur Cepat Aktivasi Awal Database (Sekali Saja oleh Admin):
                  </p>
                  <ol className="list-decimal pl-4 space-y-1">
                    <li>Buat Google Spreadsheet baru (atau unggah <strong>Template Excel 7 Sheet</strong> ke Google Drive lalu simpan sebagai Google Sheets), salin tautannya ke kolom pertama.</li>
                    <li>Di Spreadsheet pilih <strong>Extensions &rarr; Apps Script</strong>, salin <strong>Script Google (Code.gs)</strong> di bawah ini, jalankan fungsi <code>setupSheets</code> sekali, lalu klik <strong>Deploy &rarr; New deployment &rarr; Web app</strong> (akses: <em>Anyone</em>).</li>
                    <li>Tempel URL <code>/exec</code> hasil deploy ke kolom kedua dan klik <strong>Simpan Koneksi DB</strong>. Setelah terhubung, semua non-admin langsung bisa login sesuai database sekolah.</li>
                  </ol>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    1. Link Google Spreadsheet / Shortlink s.id (Opsional jika auto-buat via setupSheets)
                  </label>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <Link2 className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                      <input
                        type="url"
                        value={spreadsheetUrl}
                        onChange={(e) => setSpreadsheetUrl(e.target.value)}
                        placeholder="https://docs.google.com/spreadsheets/d/... atau https://s.id/..."
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 py-2 pl-9 pr-3 text-xs text-slate-900 dark:text-white"
                      />
                    </div>
                    {spreadsheetUrl && (
                      <a
                        href={spreadsheetUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Buka Google Spreadsheet"
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-300 dark:border-slate-700 px-3 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    )}
                  </div>
                </div>

                {/* Copyable Google Apps Script Code.gs directly on Login Setup */}
                <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Code2 className="h-4 w-4 text-[#1E3A8A] dark:text-[#D4AF37]" />
                      <span className="text-xs font-bold text-slate-800 dark:text-white">
                        2. Script Google Apps Script (Code.gs)
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setShowScriptCode((v) => !v)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        {showScriptCode ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                        <span>{showScriptCode ? 'Sembunyikan' : 'Lihat Script'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCopyAppsScript()}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#1E3A8A] px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-[#172e6e] dark:bg-[#D4AF37] dark:text-[#11295B]"
                      >
                        {scriptCopied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                        <span>{scriptCopied ? 'Tersalin!' : 'Salin Script'}</span>
                      </button>
                    </div>
                  </div>
                  {showScriptCode && (
                    <pre className="max-h-48 overflow-auto rounded-xl bg-slate-950 p-3 text-[11px] text-emerald-300 font-mono leading-relaxed">
                      {FULL_GOOGLE_APPS_SCRIPT}
                    </pre>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    3. URL Google Apps Script (/exec) atau Shortlink s.id *
                  </label>
                  <input
                    type="url"
                    required
                    value={appsScriptUrl}
                    onChange={(e) => setAppsScriptUrl(e.target.value)}
                    placeholder="https://script.google.com/macros/s/.../exec atau https://s.id/..."
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-xs text-slate-900 dark:text-white"
                  />
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    Mendukung link asli Google maupun tautan pendek HTTPS seperti s.id, bit.ly, atau tinyurl.com.
                  </p>
                </div>

                <label className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 px-3.5 py-2.5 text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={pullAfterSave}
                    onChange={(e) => setPullAfterSave(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span>Langsung tarik data Users, Siswa, Guru &amp; Pengaturan dari Google Sheets</span>
                </label>

                {(spreadsheetUrl || appsScriptUrl || databaseConnected) && (
                  <div className="pt-1">
                    {!disconnectConfirmOpen ? (
                      <button
                        type="button"
                        onClick={() => setDisconnectConfirmOpen(true)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/50 transition"
                      >
                        <Unlink className="h-3.5 w-3.5 shrink-0" />
                        <span>Putuskan Koneksi ke Database</span>
                      </button>
                    ) : (
                      <div className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 p-3 text-xs space-y-2 text-rose-900 dark:text-rose-200">
                        <p className="font-bold">Putuskan koneksi Google Spreadsheet &amp; Apps Script?</p>
                        <p className="text-[11px] leading-relaxed">
                          Data akun &amp; sekolah di server tetap aman, hanya link Google Sheets yang dikosongkan.
                        </p>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={disconnectBusy}
                            onClick={() => void handleDisconnectDatabaseSetup()}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-rose-700 disabled:opacity-50"
                          >
                            <Unlink className="h-3.5 w-3.5" />
                            <span>{disconnectBusy ? 'Memutuskan...' : 'Ya, Putuskan Koneksi'}</span>
                          </button>
                          <button
                            type="button"
                            disabled={disconnectBusy}
                            onClick={() => setDisconnectConfirmOpen(false)}
                            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200"
                          >
                            Batal
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={handleDownloadStarterExcel}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100"
                  >
                    <FileSpreadsheet className="h-4 w-4" />
                    <span>Template Excel 7 Sheet</span>
                  </button>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setDbModalOpen(false)}
                      className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      Tutup
                    </button>
                    <button
                      type="submit"
                      disabled={dbBusy}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#1E3A8A] px-4 py-2 text-xs font-bold text-white hover:bg-[#172e6e] disabled:opacity-50"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${dbBusy ? 'animate-spin' : ''}`} />
                      <span>{dbBusy ? 'Menyimpan...' : 'Simpan Koneksi DB'}</span>
                    </button>
                  </div>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
