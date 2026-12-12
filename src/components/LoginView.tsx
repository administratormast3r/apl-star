import React, { useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Fingerprint,
  Lock,
  Moon,
  RefreshCw,
  ShieldCheck,
  Sun,
  User,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { isWebAuthnSupported, checkPlatformFingerprintAvailability } from '../lib/fingerprint-biometric';
import { DEFAULT_LOGO_PATH, resolveAssetImageUrl, withBasePath } from '../lib/base-path';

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
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>Database Sekolah Terhubung Otomatis</span>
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
        STAR — School of Tarakanita Attendance Record &middot; v1.2.8 - 2026 &middot; Antonius Seno Pratomo
      </footer>
    </div>
  );
};
const needsBrowserAuthnUnsupported = !isWebAuthnSupported();
