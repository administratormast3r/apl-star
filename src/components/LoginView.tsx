import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  CloudDownload,
  CloudUpload,
  Database,
  Eye,
  EyeOff,
  Fingerprint,
  KeyRound,
  Lock,
  Moon,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Sun,
  User,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { isWebAuthnSupported } from '../lib/fingerprint-biometric';
import { DEFAULT_LOGO_PATH, resolveAssetImageUrl, withBasePath } from '../lib/base-path';

interface LoginDbSummary {
  Nama_Sekolah: string;
  Apps_Script_URL: string;
  Spreadsheet_URL: string;
  Auto_Sync_Interval_Min: number;
  Spreadsheet_Online: boolean;
  Last_Connectivity_Check_At: string;
  Last_Sync_At: string;
  Last_Sync_Status: 'Sukses' | 'Gagal' | 'Belum';
  Last_Sync_Message: string;
  Pending_Sheets_Sync: number;
  Fonnte_Configured: boolean;
  Admin_Passcode_Mode: string;
  counts: {
    Users: number;
    Siswa: number;
    Guru: number;
    Kelas: number;
    Presensi: number;
  };
}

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

export const LoginView: React.FC = () => {
  const { authStatus, login, bootstrapAdmin, refreshAuthStatus, setTokenAndUserDirect } = useAuth() as any;
  const { theme, toggleTheme } = useTheme();
  const needsBootstrap = Boolean(authStatus?.needsBootstrap);
  const logoSrc = resolveAssetImageUrl(authStatus?.logoUrl, DEFAULT_LOGO_PATH);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [namaLengkap, setNamaLengkap] = useState('');
  const [noHp, setNoHp] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [biometricLoading, setBiometricLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  // Hidden Database Settings Modal state (never exposed visibly on login screen)
  const [dbModalOpen, setDbModalOpen] = useState(false);
  const [setupToken, setSetupToken] = useState('');
  const [unlockUsername, setUnlockUsername] = useState('');
  const [unlockPassword, setUnlockPassword] = useState('');
  const [showUnlockPass, setShowUnlockPass] = useState(false);
  const [unlockBusy, setUnlockBusy] = useState(false);
  const [dbSummary, setDbSummary] = useState<LoginDbSummary | null>(null);
  const [dbScriptUrl, setDbScriptUrl] = useState('');
  const [dbSheetUrl, setDbSheetUrl] = useState('');
  const [dbAutoSyncMin, setDbAutoSyncMin] = useState<number>(5);
  const [dbFonnteToken, setDbFonnteToken] = useState('');
  const [dbNotice, setDbNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [dbActionBusy, setDbActionBusy] = useState<'' | 'save' | 'test' | 'pull' | 'push' | 'reset'>('');
  const [confirmResetUrls, setConfirmResetUrls] = useState(false);

  const secretTapCountRef = useRef(0);
  const secretTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const openHiddenDbModal = () => {
    setDbNotice(null);
    setConfirmResetUrls(false);
    setDbModalOpen(true);
  };

  const closeHiddenDbModal = () => {
    setDbModalOpen(false);
    setSetupToken('');
    setUnlockPassword('');
    setShowUnlockPass(false);
    setDbSummary(null);
    setDbFonnteToken('');
    setDbNotice(null);
    setConfirmResetUrls(false);
    void refreshAuthStatus();
  };

  const handleSecretTapTrigger = () => {
    secretTapCountRef.current += 1;
    if (secretTapTimerRef.current) {
      clearTimeout(secretTapTimerRef.current);
    }
    if (secretTapCountRef.current >= 5) {
      secretTapCountRef.current = 0;
      secretTapTimerRef.current = null;
      openHiddenDbModal();
      return;
    }
    secretTapTimerRef.current = setTimeout(() => {
      secretTapCountRef.current = 0;
      secretTapTimerRef.current = null;
    }, 2500);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        openHiddenDbModal();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (secretTapTimerRef.current) {
        clearTimeout(secretTapTimerRef.current);
      }
    };
  }, []);

  const syncDbFormFromSummary = (summary: LoginDbSummary) => {
    setDbSummary(summary);
    setDbScriptUrl(summary.Apps_Script_URL || '');
    setDbSheetUrl(summary.Spreadsheet_URL || '');
    setDbAutoSyncMin(summary.Auto_Sync_Interval_Min ?? 5);
  };

  const handleUnlockDbSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setDbNotice(null);
    setUnlockBusy(true);
    try {
      const res = await fetch(withBasePath('/api/auth/db-unlock'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'STAR-PWA' },
        body: JSON.stringify({
          username: unlockUsername.trim(),
          password: unlockPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Gagal membuka pengaturan database.');
      }
      setSetupToken(data.setupToken || '');
      setUnlockPassword('');
      if (data.database) {
        syncDbFormFromSummary(data.database);
      }
      setDbNotice({ type: 'ok', text: 'Akses pengaturan database dibuka.' });
    } catch (err) {
      setDbNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Verifikasi Admin gagal.',
      });
    } finally {
      setUnlockBusy(false);
    }
  };

  const callDbSetupApi = async <T,>(
    path: string,
    method: 'PUT' | 'POST',
    body: Record<string, unknown>
  ): Promise<T> => {
    const res = await fetch(withBasePath(path), {
      method,
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'STAR-PWA',
        Authorization: `Bearer ${setupToken}`,
      },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
      setSetupToken('');
      setDbSummary(null);
      throw new Error(data.error || 'Sesi pengaturan database berakhir. Silakan verifikasi ulang.');
    }
    if (!res.ok) {
      throw new Error(data.error || 'Permintaan gagal diproses.');
    }
    return data as T;
  };

  const handleSaveDbSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setDbNotice(null);
    setDbActionBusy('save');
    try {
      const data = await callDbSetupApi<{ message: string; database: LoginDbSummary }>(
        '/api/auth/db-settings',
        'PUT',
        {
          Apps_Script_URL: dbScriptUrl.trim(),
          Spreadsheet_URL: dbSheetUrl.trim(),
          Auto_Sync_Interval_Min: Number(dbAutoSyncMin) || 0,
          ...(dbFonnteToken.trim() ? { Fonnte_Token: dbFonnteToken.trim() } : {}),
        }
      );
      syncDbFormFromSummary(data.database);
      setDbFonnteToken('');
      setDbNotice({ type: 'ok', text: data.message });
      await refreshAuthStatus();
    } catch (err) {
      setDbNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menyimpan pengaturan database.',
      });
    } finally {
      setDbActionBusy('');
    }
  };

  const handleTestDbConnection = async () => {
    setDbNotice(null);
    setDbActionBusy('test');
    try {
      const data = await callDbSetupApi<{
        ok: boolean;
        message: string;
        spreadsheetUrl?: string;
        database: LoginDbSummary;
      }>('/api/auth/db-test', 'POST', {
        Apps_Script_URL: dbScriptUrl.trim(),
        Spreadsheet_URL: dbSheetUrl.trim(),
      });
      if (data.database) {
        setDbSummary(data.database);
      }
      if (data.spreadsheetUrl && !dbSheetUrl.trim()) {
        setDbSheetUrl(data.spreadsheetUrl);
      }
      setDbNotice({ type: 'ok', text: data.message });
    } catch (err) {
      setDbNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Tes koneksi gagal.',
      });
    } finally {
      setDbActionBusy('');
    }
  };

  const handleDbSync = async (direction: 'pull' | 'ensureAndPush') => {
    setDbNotice(null);
    setDbActionBusy(direction === 'pull' ? 'pull' : 'push');
    try {
      const data = await callDbSetupApi<{ message: string; database: LoginDbSummary }>(
        '/api/auth/db-sync',
        'POST',
        { direction }
      );
      syncDbFormFromSummary(data.database);
      setDbNotice({ type: 'ok', text: data.message });
      await refreshAuthStatus();
    } catch (err) {
      setDbNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Sinkronisasi database gagal.',
      });
    } finally {
      setDbActionBusy('');
    }
  };

  const handleResetDefaultDbUrls = async () => {
    setDbNotice(null);
    setDbActionBusy('reset');
    try {
      const data = await callDbSetupApi<{ message: string; database: LoginDbSummary }>(
        '/api/auth/db-settings',
        'PUT',
        { resetDefaultUrls: true }
      );
      syncDbFormFromSummary(data.database);
      setConfirmResetUrls(false);
      setDbNotice({ type: 'ok', text: data.message });
      await refreshAuthStatus();
    } catch (err) {
      setDbNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal memulihkan URL default.',
      });
    } finally {
      setDbActionBusy('');
    }
  };

  const handleClearFonnteToken = async () => {
    setDbNotice(null);
    setDbActionBusy('save');
    try {
      const data = await callDbSetupApi<{ message: string; database: LoginDbSummary }>(
        '/api/auth/db-settings',
        'PUT',
        { Clear_Fonnte_Token: true }
      );
      setDbSummary(data.database);
      setDbFonnteToken('');
      setDbNotice({ type: 'ok', text: 'Token Fonnte dihapus dari server.' });
    } catch (err) {
      setDbNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menghapus token Fonnte.',
      });
    } finally {
      setDbActionBusy('');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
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

  const handleBiometricLogin = async () => {
    const cleanUser = username.trim();
    if (!cleanUser) {
      setError('Masukkan Username terlebih dahulu sebelum login dengan FaceID / TouchID.');
      return;
    }
    setError('');
    setBiometricLoading(true);
    try {
      if (!isWebAuthnSupported()) {
        throw new Error('Peramban Anda tidak mendukung WebAuthn biometrik.');
      }

      // 1. Fetch challenge from server
      const chalRes = await fetch(withBasePath('/api/auth/webauthn/challenge'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'STAR-PWA' },
        body: JSON.stringify({ username: cleanUser }),
      });
      const chalData = await chalRes.json();
      if (!chalRes.ok) throw new Error(chalData.error || 'Gagal membuat challenge biometrik.');

      // 2. Prompt navigator.credentials.get
      const challengeBytes = base64UrlToUint8Array(chalData.challenge);
      const assertion = (await navigator.credentials.get({
        publicKey: {
          challenge: challengeBytes,
          userVerification: 'required',
          timeout: 45000,
        },
      })) as PublicKeyCredential | null;

      if (!assertion || !assertion.rawId) {
        throw new Error('Autentikasi FaceID/TouchID dibatalkan.');
      }

      const credentialId = arrayBufferToBase64Url(assertion.rawId);

      // 3. Verify on server and obtain token
      const loginRes = await fetch(withBasePath('/api/auth/webauthn/login'), {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'STAR-PWA' },
        body: JSON.stringify({
          username: cleanUser,
          challengeId: chalData.challengeId,
          credentialId,
        }),
      });
      const loginData = await loginRes.json();
      if (!loginRes.ok) throw new Error(loginData.error || 'Autentikasi biometrik ditolak.');

      if (setTokenAndUserDirect) {
        setTokenAndUserDirect(loginData.token, loginData.user);
      } else {
        window.location.reload();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login biometrik gagal.');
    } finally {
      setBiometricLoading(false);
    }
  };

  const handleRefreshDatabaseStatus = async () => {
    setRefreshing(true);
    try {
      await refreshAuthStatus();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#11295B] dark:bg-slate-950 text-white flex flex-col justify-between">
      <header className="flex items-center justify-between gap-2 px-4 py-3.5 sm:px-8 border-b border-white/10">
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-10 w-10 rounded-full bg-white p-1 shrink-0 overflow-hidden shadow">
            <img
              src={logoSrc}
              alt="Logo STAR"
              onError={(e) => {
                e.currentTarget.onerror = null;
                e.currentTarget.src = withBasePath(DEFAULT_LOGO_PATH);
              }}
              className="h-full w-full object-contain"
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
            <div className="mx-auto lg:mx-0 mb-6 inline-flex rounded-full bg-white p-2 shadow-lg overflow-hidden">
              <img
                src={logoSrc}
                alt="STAR - School of Tarakanita Attendance Record"
                onError={(e) => {
                  e.currentTarget.onerror = null;
                  e.currentTarget.src = withBasePath(DEFAULT_LOGO_PATH);
                }}
                className="h-28 w-28 sm:h-36 sm:w-36 object-contain"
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
              Sistem presensi siswa berbasis Progressive Web App dengan alur presensi di area sekolah
              (Cek GPS, Fingerprint Biometrik, Barcode, &amp; FaceID/TouchID WebAuthn Login) yang terhubung
              otomatis ke Google Spreadsheet dan notifikasi WhatsApp.
            </p>

            <div className="mt-6 grid grid-cols-3 gap-3 text-left max-w-md mx-auto lg:mx-0">
              <div className="rounded-xl border border-white/15 bg-white/5 p-3">
                <p className="text-xs font-semibold text-[#D4AF37]">7 Peran RBAC</p>
                <p className="mt-0.5 text-xs text-slate-200">Admin hingga Orang Tua</p>
              </div>
              <div className="rounded-xl border border-white/15 bg-white/5 p-3">
                <p className="text-xs font-semibold text-[#D4AF37]">FaceID/TouchID</p>
                <p className="mt-0.5 text-xs text-slate-200">WebAuthn Biometrik Cepat</p>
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
                    {needsBootstrap ? 'Buat Akun Admin Pertama' : 'Masuk ke Akun STAR'}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {needsBootstrap
                      ? 'Database sekolah sudah terhubung. Buat akun Operator / Admin pertama untuk memulai.'
                      : 'Gunakan username & password atau login cepat dengan FaceID / TouchID.'}
                  </p>
                </div>
              </div>

              {needsBootstrap && (
                <div className="mt-4 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-xs font-medium text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-2">
                  <span>Database sudah aktif. Jika akun sekolah sudah ada di server, muat ulang status.</span>
                  <button
                    type="button"
                    disabled={refreshing}
                    onClick={() => void handleRefreshDatabaseStatus()}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-bold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100/60 disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3 w-3 ${refreshing ? 'animate-spin' : ''}`} />
                    <span>Muat Ulang</span>
                  </button>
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
                        value={namaLengkap}
                        onChange={(e) => setNamaLengkap(e.target.value)}
                        placeholder="Contoh: Antonius Operator TU"
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:border-[#1E3A8A] dark:focus:border-[#D4AF37] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/20"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                        Nomor WhatsApp Admin (Opsional)
                      </label>
                      <input
                        type="tel"
                        value={noHp}
                        onChange={(e) => setNoHp(e.target.value)}
                        placeholder="62812xxxxxxxx"
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:border-[#1E3A8A] dark:focus:border-[#D4AF37] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/20"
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
                      autoComplete="username"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder={needsBootstrap ? 'admin' : 'Masukkan username'}
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 py-2.5 pl-10 pr-3.5 text-sm text-slate-900 dark:text-white focus:border-[#1E3A8A] dark:focus:border-[#D4AF37] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/20"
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
                      minLength={needsBootstrap ? 6 : undefined}
                      autoComplete={needsBootstrap ? 'new-password' : 'current-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={needsBootstrap ? 'Minimal 6 karakter' : 'Masukkan password'}
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 py-2.5 pl-10 pr-10 text-sm text-slate-900 dark:text-white focus:border-[#1E3A8A] dark:focus:border-[#D4AF37] focus:outline-none focus:ring-2 focus:ring-[#1E3A8A]/20"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                      aria-label={showPass ? 'Sembunyikan password' : 'Lihat password'}
                    >
                      {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div className="space-y-2 pt-1">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="flex w-full min-h-[46px] items-center justify-center gap-2 rounded-xl bg-[#1E3A8A] px-5 py-3 text-sm font-semibold text-white shadow-sm hover:bg-[#172e6e] disabled:opacity-50 transition"
                  >
                    <span>
                      {submitting
                        ? 'Memproses...'
                        : needsBootstrap
                          ? 'Buat Akun Admin & Masuk'
                          : 'Masuk dengan Password'}
                    </span>
                    <ArrowRight className="h-4 w-4" />
                  </button>

                  {!needsBrowserAuthnUnsupported && !needsBootstrap && (
                    <button
                      type="button"
                      disabled={biometricLoading}
                      onClick={() => void handleBiometricLogin()}
                      className="flex w-full min-h-[44px] items-center justify-center gap-2 rounded-xl border-2 border-[#1E3A8A] dark:border-[#D4AF37] bg-white dark:bg-slate-800 px-5 py-2.5 text-sm font-bold text-[#1E3A8A] dark:text-[#D4AF37] hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 transition shadow-sm"
                    >
                      <Fingerprint className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                      <span>{biometricLoading ? 'Memindai Biometrik...' : 'Masuk Cepat dengan FaceID / TouchID'}</span>
                    </button>
                  )}
                </div>
              </form>

              <div className="mt-5 pt-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
                <span
                  onClick={handleSecretTapTrigger}
                  className={`inline-flex items-center gap-1.5 text-[11px] font-medium select-none ${
                    authStatus?.databaseConnected === false
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {authStatus?.databaseConnected === false
                      ? 'Database Belum Terhubung'
                      : 'Database Sekolah Terhubung Otomatis'}
                  </span>
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  {authStatus?.schoolName || 'SMA Tarakanita Citra Raya'}
                </span>
              </div>
            </div>
          </div>
        </div>
      </main>

      <footer className="px-6 py-4 text-center text-xs text-slate-300 border-t border-white/10">
        <span onClick={handleSecretTapTrigger} className="select-none">
          STAR — School of Tarakanita Attendance Record &middot; v1.2.9 - 2026 &middot; Antonius Seno Pratomo
        </span>
      </footer>

      {/* Hidden Database Settings Modal (Opened via 5x tap on status/footer or Ctrl+Shift+D) */}
      {dbModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-xs">
          <div className="w-full max-w-xl max-h-[92vh] overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xl">
            <div className="sticky top-0 z-10 flex items-center justify-between bg-[#11295B] px-5 py-3.5 text-white">
              <div className="flex items-center gap-2.5">
                <Database className="h-5 w-5 text-[#D4AF37]" />
                <div>
                  <h3 className="text-sm font-bold">Pengaturan Database Sekolah</h3>
                  <p className="text-[11px] text-slate-200">
                    Koneksi Google Spreadsheet, Apps Script, Sinkronisasi &amp; Fonnte
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeHiddenDbModal}
                className="rounded-lg p-1 text-slate-300 hover:bg-white/10"
                aria-label="Tutup Pengaturan Database"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              {dbNotice && (
                <div
                  className={`rounded-xl border px-3.5 py-2.5 font-semibold ${
                    dbNotice.type === 'ok'
                      ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200'
                      : 'border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200'
                  }`}
                >
                  {dbNotice.text}
                </div>
              )}

              {!setupToken ? (
                <form onSubmit={handleUnlockDbSettings} className="space-y-4">
                  <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/30 p-3.5 text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
                    <KeyRound className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-[#D4AF37]" />
                    <p className="leading-relaxed">
                      Masukkan <strong>Password Admin</strong> atau <strong>Admin Passcode</strong> untuk membuka dan mengubah konfigurasi database sebelum login.
                    </p>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Username Admin (Opsional jika menggunakan Passcode)
                    </label>
                    <input
                      type="text"
                      value={unlockUsername}
                      onChange={(e) => setUnlockUsername(e.target.value)}
                      placeholder="admin"
                      autoComplete="username"
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-white"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Password Admin / Admin Passcode
                    </label>
                    <div className="relative">
                      <input
                        type={showUnlockPass ? 'text' : 'password'}
                        required
                        value={unlockPassword}
                        onChange={(e) => setUnlockPassword(e.target.value)}
                        placeholder="Masukkan password atau passcode Admin"
                        autoComplete="current-password"
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 py-2 pl-3 pr-9 text-xs text-slate-900 dark:text-white"
                      />
                      <button
                        type="button"
                        onClick={() => setShowUnlockPass((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                        aria-label={showUnlockPass ? 'Sembunyikan' : 'Tampilkan'}
                      >
                        {showUnlockPass ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      </button>
                    </div>
                  </div>

                  <div className="flex justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={closeHiddenDbModal}
                      className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 font-semibold"
                    >
                      Batal
                    </button>
                    <button
                      type="submit"
                      disabled={unlockBusy}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#1E3A8A] px-4 py-2 font-bold text-white hover:bg-[#172e6e] disabled:opacity-50"
                    >
                      <Lock className="h-3.5 w-3.5 text-[#D4AF37]" />
                      <span>{unlockBusy ? 'Memverifikasi...' : 'Buka Pengaturan Database'}</span>
                    </button>
                  </div>
                </form>
              ) : (
                <div className="space-y-4">
                  {/* Live Status & Counts */}
                  {dbSummary && (
                    <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-3.5 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-slate-900 dark:text-white">
                          {dbSummary.Nama_Sekolah}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                            dbSummary.Spreadsheet_Online
                              ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                          }`}
                        >
                          {dbSummary.Spreadsheet_Online ? (
                            <Wifi className="h-3 w-3" />
                          ) : (
                            <WifiOff className="h-3 w-3" />
                          )}
                          <span>{dbSummary.Spreadsheet_Online ? 'Online' : 'Offline'}</span>
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5 text-[11px]">
                        <span className="rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-2 py-0.5 tabular-nums">
                          {dbSummary.counts.Users} Akun
                        </span>
                        <span className="rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-2 py-0.5 tabular-nums">
                          {dbSummary.counts.Siswa} Siswa
                        </span>
                        <span className="rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-2 py-0.5 tabular-nums">
                          {dbSummary.counts.Guru} Guru
                        </span>
                        <span className="rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-2 py-0.5 tabular-nums">
                          {dbSummary.counts.Kelas} Kelas
                        </span>
                        <span className="rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-2 py-0.5 tabular-nums">
                          {dbSummary.counts.Presensi} Presensi
                        </span>
                      </div>
                      {dbSummary.Last_Sync_Message && (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Status Terakhir ({dbSummary.Last_Sync_Status}): {dbSummary.Last_Sync_Message}
                        </p>
                      )}
                    </div>
                  )}

                  <form onSubmit={handleSaveDbSettings} className="space-y-3">
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        URL Google Apps Script (Web App /exec)
                      </label>
                      <input
                        type="url"
                        value={dbScriptUrl}
                        onChange={(e) => setDbScriptUrl(e.target.value)}
                        placeholder="https://script.google.com/macros/s/.../exec"
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 font-mono text-[11px] text-slate-900 dark:text-white"
                      />
                    </div>

                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Link Google Spreadsheet (Opsional / Auto-Terisi)
                      </label>
                      <input
                        type="url"
                        value={dbSheetUrl}
                        onChange={(e) => setDbSheetUrl(e.target.value)}
                        placeholder="https://docs.google.com/spreadsheets/d/.../edit"
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 font-mono text-[11px] text-slate-900 dark:text-white"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          Interval Auto-Sync (Menit)
                        </label>
                        <select
                          value={dbAutoSyncMin}
                          onChange={(e) => setDbAutoSyncMin(Number(e.target.value))}
                          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-white"
                        >
                          <option value={0}>Nonaktif (Manual)</option>
                          <option value={1}>Setiap 1 Menit</option>
                          <option value={3}>Setiap 3 Menit</option>
                          <option value={5}>Setiap 5 Menit</option>
                          <option value={10}>Setiap 10 Menit</option>
                          <option value={15}>Setiap 15 Menit</option>
                          <option value={30}>Setiap 30 Menit</option>
                          <option value={60}>Setiap 60 Menit</option>
                        </select>
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="font-semibold text-slate-700 dark:text-slate-300">
                            Token Fonnte WA (Opsional)
                          </label>
                          {dbSummary?.Fonnte_Configured && (
                            <button
                              type="button"
                              disabled={dbActionBusy !== ''}
                              onClick={() => void handleClearFonnteToken()}
                              className="text-[10px] font-bold text-rose-600 hover:underline disabled:opacity-50"
                            >
                              Hapus Token
                            </button>
                          )}
                        </div>
                        <input
                          type="password"
                          value={dbFonnteToken}
                          onChange={(e) => setDbFonnteToken(e.target.value)}
                          placeholder={
                            dbSummary?.Fonnte_Configured
                              ? 'Sudah tersimpan (isi untuk ganti)'
                              : 'Masukkan token Fonnte baru'
                          }
                          className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-white"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="submit"
                        disabled={dbActionBusy !== ''}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#1E3A8A] px-4 py-2 font-bold text-white hover:bg-[#172e6e] disabled:opacity-50"
                      >
                        <Save className="h-3.5 w-3.5 text-[#D4AF37]" />
                        <span>{dbActionBusy === 'save' ? 'Menyimpan...' : 'Simpan Pengaturan'}</span>
                      </button>

                      <button
                        type="button"
                        disabled={dbActionBusy !== ''}
                        onClick={() => void handleTestDbConnection()}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 font-semibold hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${dbActionBusy === 'test' ? 'animate-spin' : ''}`} />
                        <span>{dbActionBusy === 'test' ? 'Menguji...' : 'Tes Koneksi'}</span>
                      </button>
                    </div>
                  </form>

                  <div className="border-t border-slate-200 dark:border-slate-800 pt-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={dbActionBusy !== ''}
                        onClick={() => void handleDbSync('pull')}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        <CloudDownload className="h-3.5 w-3.5" />
                        <span>{dbActionBusy === 'pull' ? 'Menarik Data...' : 'Tarik Data (Pull)'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={dbActionBusy !== ''}
                        onClick={() => void handleDbSync('ensureAndPush')}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#D4AF37] px-3.5 py-2 font-bold text-[#11295B] hover:brightness-105 disabled:opacity-50"
                      >
                        <CloudUpload className="h-3.5 w-3.5" />
                        <span>{dbActionBusy === 'push' ? 'Mengirim Data...' : 'Kirim Data (Push)'}</span>
                      </button>
                    </div>

                    {!confirmResetUrls ? (
                      <button
                        type="button"
                        disabled={dbActionBusy !== ''}
                        onClick={() => setConfirmResetUrls(true)}
                        className="inline-flex items-center gap-1 rounded-xl border border-amber-300 dark:border-amber-700 px-3 py-2 font-semibold text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 disabled:opacity-50"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>Pulihkan URL Default</span>
                      </button>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={dbActionBusy !== ''}
                          onClick={() => void handleResetDefaultDbUrls()}
                          className="rounded-lg bg-amber-600 px-2.5 py-1.5 font-bold text-white hover:bg-amber-700 disabled:opacity-50"
                        >
                          {dbActionBusy === 'reset' ? 'Memulihkan...' : 'Ya, Reset Default'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmResetUrls(false)}
                          className="rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 font-semibold"
                        >
                          Batal
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
const needsBrowserAuthnUnsupported = !isWebAuthnSupported();
