import React from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Cloud,
  CloudOff,
  Database,
  Download,
  Eye,
  FileSpreadsheet,
  Fingerprint,
  FolderArchive,
  KeyRound,
  Lock,
  MapPin,
  Menu,
  MessageSquare,
  Moon,
  Pencil,
  QrCode,
  RefreshCw,
  ScanLine,
  Search,
  ShieldCheck,
  Smartphone,
  Upload,
  UserCircle2,
  Users,
} from 'lucide-react';
import type { UserRole } from '../../types/star';

export type GuideScreenshotVariant =
  | 'login'
  | 'header_sync'
  | 'master_siswa'
  | 'fingerprint_absen'
  | 'laporan_ttd'
  | 'dashboard_eksekutif'
  | 'backup_users'
  | 'pengaturan_peta'
  | 'database_sync'
  | 'mobile_pwa'
  | 'walas_kelas'
  | 'guru_mapel_scan'
  | 'siswa_dashboard_chart';

interface GuideScreenshotCardProps {
  variant: GuideScreenshotVariant;
  caption: string;
  role?: UserRole;
  roleLabel?: string;
}

const WindowFrame: React.FC<{
  url: string;
  badge?: string;
  children: React.ReactNode;
}> = ({ url, badge, children }) => (
  <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 shadow-inner">
    {/* Browser Chrome */}
    <div className="flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 px-3 py-2">
      <div className="flex items-center gap-1.5">
        <span className="h-2.5 w-2.5 rounded-full bg-rose-400" />
        <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
        <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
      </div>
      <div className="flex-1 truncate rounded-md bg-white dark:bg-slate-800 px-2.5 py-0.5 text-[10px] font-mono text-slate-500 dark:text-slate-400 border border-slate-200/70 dark:border-slate-700">
        {url}
      </div>
      {badge && (
        <span className="shrink-0 rounded bg-[#1E3A8A]/10 dark:bg-[#D4AF37]/20 px-1.5 py-0.5 text-[9px] font-bold text-[#1E3A8A] dark:text-[#D4AF37]">
          {badge}
        </span>
      )}
    </div>
    <div className="p-3">{children}</div>
  </div>
);

export const GuideScreenshotCard: React.FC<GuideScreenshotCardProps> = ({
  variant,
  caption,
  role = 'Siswa',
  roleLabel = 'Siswa',
}) => {
  return (
    <figure className="overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-sm">
      <div className="p-3 bg-slate-100/70 dark:bg-slate-950/60">
        {variant === 'login' && (
          <WindowFrame url="tarakanita.ddns.net:7410/star/login" badge="Auto-DB 13-Sheet · TP Aktif">
            <div className="mx-auto max-w-[330px] rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 shadow-sm space-y-2.5">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#1E3A8A] text-[#D4AF37] font-bold text-xs">
                  STAR
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-extrabold text-slate-900 dark:text-white truncate">
                    SMA Tarakanita Citra Raya
                  </p>
                  <p className="text-[9px] text-slate-500 dark:text-slate-400">
                    School of Tarakanita Attendance Record
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1.5 text-[9px] font-semibold text-emerald-700 dark:text-emerald-300">
                <span className="inline-flex items-center gap-1">
                  <Cloud className="h-3 w-3" />
                  Database Terpusat &amp; Sheets (v1.3.0)
                </span>
                <span className="rounded bg-emerald-600 px-1.5 py-0.5 text-[8px] text-white">Online</span>
              </div>

              <div className="space-y-1.5">
                <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-[10px] text-slate-700 dark:text-slate-200 font-mono">
                  {role === 'Admin' ? 'admin' : role === 'Siswa' ? '0012345678' : `${role.toLowerCase()}_01`}
                </div>
                <div className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-[10px] text-slate-500">
                  <span className="inline-flex items-center gap-1">
                    <Lock className="h-3 w-3" /> ••••••••
                  </span>
                  <Eye className="h-3 w-3 text-slate-400" />
                </div>
              </div>

              <div className="rounded-lg bg-[#1E3A8A] dark:bg-[#D4AF37] py-1.5 text-center text-[10px] font-bold text-white dark:text-[#11295B]">
                Masuk sebagai {roleLabel}
              </div>
            </div>
          </WindowFrame>
        )}

        {variant === 'header_sync' && (
          <WindowFrame url="tarakanita.ddns.net:7410/star/dashboard" badge={roleLabel}>
            <div className="grid grid-cols-12 gap-2.5">
              {/* Mini Sidebar */}
              <div className="col-span-4 rounded-xl bg-[#0F2454] p-2.5 text-white space-y-2">
                <div className="flex items-center justify-between border-b border-white/10 pb-2">
                  <span className="text-[9px] font-extrabold text-[#D4AF37] truncate">STAR TARAKANITA</span>
                  <Menu className="h-3 w-3 text-white/70" />
                </div>
                <div className="space-y-1 text-[9px]">
                  <div className="rounded-md bg-white/15 px-2 py-1 font-semibold">Dashboard</div>
                  {role !== 'Siswa' && role !== 'Ortu' && (
                    <div className="rounded-md px-2 py-1 text-white/75 flex items-center gap-1">
                      <Fingerprint className="h-2.5 w-2.5 text-[#D4AF37]" />
                      <span className="truncate">Scan Barcode &amp; FP</span>
                    </div>
                  )}
                  <div className="rounded-md px-2 py-1 text-white/75">Riwayat / Laporan</div>
                  <div className="rounded-md px-2 py-1 text-white/75">Buku Panduan</div>
                </div>
              </div>

              {/* Header + Reset Password Preview */}
              <div className="col-span-8 space-y-2.5">
                {/* Top Header */}
                <div className="flex items-center justify-between gap-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-2">
                  <div className="min-w-0">
                    <p className="text-[9px] font-bold text-slate-900 dark:text-white truncate">Dashboard</p>
                    <p className="text-[8px] text-slate-500 truncate">{roleLabel}</p>
                  </div>
                  <div className="flex items-center gap-1">
                    {/* Sync Indicator Toggle Showcase */}
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[8px] font-bold text-emerald-700">
                      <Cloud className="h-2.5 w-2.5" />
                      Online
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[8px] font-bold text-rose-700">
                      <CloudOff className="h-2.5 w-2.5" />
                      Offline
                    </span>
                    <span className="flex h-5 w-5 items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 text-slate-500">
                      <Moon className="h-2.5 w-2.5" />
                    </span>
                    <span className="flex h-5 w-5 items-center justify-center rounded-md bg-[#1E3A8A] text-[#D4AF37]">
                      <UserCircle2 className="h-3 w-3" />
                    </span>
                  </div>
                </div>

                {/* Reset Password Modal Card */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2.5 shadow-sm space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1 text-[9px] font-bold text-slate-900 dark:text-white">
                      <KeyRound className="h-3 w-3 text-[#1E3A8A] dark:text-[#D4AF37]" />
                      Profil &amp; Reset Password ({roleLabel})
                    </span>
                    <span className="text-[8px] text-emerald-600 font-semibold">Tanpa Sandi Lama</span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <div className="flex items-center justify-between rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1 text-[8px] text-slate-500">
                      <span>Password Baru</span>
                      <Eye className="h-2.5 w-2.5" />
                    </div>
                    <div className="flex items-center justify-between rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1 text-[8px] text-slate-500">
                      <span>Konfirmasi</span>
                      <Eye className="h-2.5 w-2.5" />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </WindowFrame>
        )}

        {variant === 'master_siswa' && (
          <WindowFrame url="tarakanita.ddns.net:7410/star/data-siswa" badge="Biometrik & Excel">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex items-center gap-1.5">
                  <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-[9px] font-semibold text-slate-700 dark:text-slate-200">
                    <Download className="h-2.5 w-2.5 text-emerald-600" /> Template .xlsx
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-md bg-[#1E3A8A] px-2 py-1 text-[9px] font-semibold text-white">
                    <Upload className="h-2.5 w-2.5" /> Import Excel
                  </span>
                </div>
                <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/15 border border-amber-400/40 px-2 py-1 text-[9px] font-bold text-amber-700 dark:text-amber-300">
                  <Users className="h-2.5 w-2.5" /> Generate Akun Massal
                </span>
              </div>

              <div className="overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[9px]">
                <div className="grid grid-cols-12 bg-slate-50 dark:bg-slate-800 px-2 py-1.5 font-bold text-slate-600 dark:text-slate-300">
                  <span className="col-span-3">NISN (Teks 0)</span>
                  <span className="col-span-4">Nama Siswa</span>
                  <span className="col-span-3">Fingerprint_ID</span>
                  <span className="col-span-2 text-right">Aksi</span>
                </div>
                {[
                  { nisn: '0012345678', nama: 'Clarissa Aurelia', fp: 'FP-91A8C', ok: true },
                  { nisn: '0012345679', nama: 'Rafael Pratama', fp: 'FP-44D2B', ok: true },
                  { nisn: '0012345680', nama: 'Nadia Kusuma', fp: 'Belum Daftar', ok: false },
                ].map((row) => (
                  <div
                    key={row.nisn}
                    className="grid grid-cols-12 items-center border-t border-slate-100 dark:border-slate-800 px-2 py-1.5"
                  >
                    <span className="col-span-3 font-mono text-slate-700 dark:text-slate-300">{row.nisn}</span>
                    <span className="col-span-4 font-medium text-slate-900 dark:text-white truncate">{row.nama}</span>
                    <span className="col-span-3">
                      <span
                        className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[8px] font-semibold ${
                          row.ok
                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                            : 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
                        }`}
                      >
                        <Fingerprint className="h-2.5 w-2.5" />
                        {row.fp}
                      </span>
                    </span>
                    <span className="col-span-2 flex justify-end gap-1 text-slate-500">
                      <Fingerprint className="h-3 w-3 text-[#1E3A8A] dark:text-[#D4AF37]" />
                      <Pencil className="h-3 w-3" />
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </WindowFrame>
        )}

        {variant === 'fingerprint_absen' && (
          <WindowFrame url="tarakanita.ddns.net:7410/star/dashboard" badge="Hardware Sensor + Barcode">
            <div className="grid grid-cols-12 gap-2.5">
              {/* Left: Dark Hardware Fingerprint Attendance Scanner */}
              <div className="col-span-7 rounded-xl bg-[#0B1528] p-3 text-white border border-slate-800 space-y-2.5">
                <div className="flex items-center justify-between border-b border-white/10 pb-1.5">
                  <div>
                    <p className="text-[8px] font-bold uppercase tracking-wider text-[#D4AF37]">
                      Fingerprint Attendance
                    </p>
                    <p className="font-mono text-xs font-bold tabular-nums text-white">06:48:15</p>
                  </div>
                  <span className="rounded bg-emerald-500/20 border border-emerald-400/40 px-1.5 py-0.5 text-[8px] font-bold text-emerald-300">
                    TERVALIDASI
                  </span>
                </div>

                {/* Mode Tabs + GPS */}
                <div className="flex items-center justify-between text-[8px]">
                  <div className="flex rounded bg-slate-900 p-0.5 border border-white/10">
                    <span className="rounded bg-[#D4AF37] px-1.5 py-0.5 font-bold text-[#0B1528]">Absen Masuk</span>
                    <span className="px-1.5 py-0.5 text-slate-400">Pulang</span>
                  </div>
                  <span className="inline-flex items-center gap-0.5 text-emerald-300 font-mono">
                    <MapPin className="h-2.5 w-2.5" /> 38m / 100m
                  </span>
                </div>

                {/* Central Sensor Pad */}
                <div className="flex flex-col items-center justify-center py-1">
                  <div className="relative flex h-16 w-16 items-center justify-center rounded-full border-2 border-emerald-400/60 bg-emerald-500/10 shadow-[0_0_20px_rgba(16,185,129,0.25)]">
                    <span className="absolute inset-1 rounded-full border border-emerald-300/40" />
                    <Fingerprint className="h-8 w-8 text-emerald-300" />
                  </div>
                  <p className="mt-1.5 text-[9px] font-semibold text-emerald-300">
                    Sidik Jari Terverifikasi · Hadir (06:48)
                  </p>
                </div>

                {/* LCD Status + Alasan Terlambat */}
                <div className="rounded-lg border border-amber-400/30 bg-slate-900/90 px-2 py-1.5 text-[8px] text-slate-300">
                  <span className="font-bold text-amber-300">Alasan Keterlambatan:</span> Muncul otomatis jika jam &gt; 06:55
                </div>
              </div>

              {/* Right: Barcode Pendamping + Petugas Scan */}
              <div className="col-span-5 flex flex-col justify-between gap-2">
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2.5 text-center space-y-1">
                  <p className="text-[9px] font-bold text-[#1E3A8A] dark:text-[#D4AF37]">Barcode Presensi Siswa</p>
                  <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
                    <QrCode className="h-10 w-10 text-slate-800 dark:text-slate-100" />
                  </div>
                  <p className="text-[8px] text-slate-500">Dipindai Petugas Gerbang</p>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2 text-[8px] space-y-1">
                  <p className="inline-flex items-center gap-1 font-bold text-slate-900 dark:text-white">
                    <ScanLine className="h-3 w-3 text-[#1E3A8A] dark:text-[#D4AF37]" />
                    Scan Petugas
                  </p>
                  <p className="text-slate-500 dark:text-slate-400 leading-snug">
                    Sensor WebAuthn, USB Reader, atau QR Kamera.
                  </p>
                </div>
              </div>
            </div>
          </WindowFrame>
        )}

        {variant === 'laporan_ttd' && (
          <WindowFrame url="tarakanita.ddns.net:7410/star/laporan" badge="Export + 3 TTD Barcode">
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex items-center gap-1 text-[9px]">
                  <span className="rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-0.5 text-slate-700 dark:text-slate-200">
                    Bulan: Des 2026
                  </span>
                  <span className="rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-0.5 text-slate-700 dark:text-slate-200">
                    Kelas: X-1
                  </span>
                </div>
                <div className="flex items-center gap-1 text-[9px]">
                  <span className="rounded bg-emerald-600 px-2 py-0.5 font-bold text-white">Excel</span>
                  <span className="rounded bg-[#1E3A8A] px-2 py-0.5 font-bold text-white">PDF + 3 TTD</span>
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[9px]">
                <div className="grid grid-cols-12 bg-slate-50 dark:bg-slate-800 px-2 py-1 font-bold text-slate-600 dark:text-slate-300">
                  <span className="col-span-3">Siswa</span>
                  <span className="col-span-3">Metode</span>
                  <span className="col-span-4">Status &amp; Alasan</span>
                  <span className="col-span-2 text-right">Edit</span>
                </div>
                <div className="grid grid-cols-12 items-center border-t border-slate-100 dark:border-slate-800 px-2 py-1.5">
                  <span className="col-span-3 font-medium text-slate-900 dark:text-white truncate">Clarissa A.</span>
                  <span className="col-span-3 text-slate-600 dark:text-slate-300 truncate">GPS+Fingerprint</span>
                  <span className="col-span-4 text-emerald-700 dark:text-emerald-400 font-semibold">Hadir (06:48)</span>
                  <span className="col-span-2 text-right text-[#1E3A8A] dark:text-[#D4AF37] font-bold">Edit</span>
                </div>
                <div className="grid grid-cols-12 items-center border-t border-slate-100 dark:border-slate-800 px-2 py-1.5">
                  <span className="col-span-3 font-medium text-slate-900 dark:text-white truncate">Rafael P.</span>
                  <span className="col-span-3 text-slate-600 dark:text-slate-300 truncate">Scan Fingerprint</span>
                  <span className="col-span-4 text-amber-600 dark:text-amber-400 truncate">Terlambat: Ban bocor</span>
                  <span className="col-span-2 text-right text-[#1E3A8A] dark:text-[#D4AF37] font-bold">Edit</span>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2 text-center text-[8px]">
                {['Kepala Sekolah', 'WKS Kesiswaan', 'Wali Kelas'].map((jab) => (
                  <div key={jab} className="flex flex-col items-center gap-0.5">
                    <span className="font-semibold text-slate-600 dark:text-slate-300">{jab}</span>
                    <QrCode className="h-6 w-6 text-[#1E3A8A] dark:text-[#D4AF37]" />
                    <span className="text-[7px] text-slate-400">TTD Barcode Sah</span>
                  </div>
                ))}
              </div>
            </div>
          </WindowFrame>
        )}

        {variant === 'dashboard_eksekutif' && (
          <WindowFrame url="tarakanita.ddns.net:7410/star/dashboard" badge="Rekap Tingkat & Disiplin">
            <div className="space-y-2.5">
              <div className="grid grid-cols-4 gap-1.5 text-center">
                {[
                  { label: 'Hadir', val: '94%', cls: 'text-emerald-600' },
                  { label: 'Terlambat', val: '12', cls: 'text-amber-600' },
                  { label: 'Izin/Sakit', val: '8', cls: 'text-sky-600' },
                  { label: 'Alpa', val: '2', cls: 'text-rose-600' },
                ].map((k) => (
                  <div
                    key={k.label}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-1.5"
                  >
                    <p className={`text-xs font-extrabold ${k.cls}`}>{k.val}</p>
                    <p className="text-[8px] text-slate-500">{k.label}</p>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-12 gap-2">
                <div className="col-span-6 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2 space-y-1.5">
                  <p className="inline-flex items-center gap-1 text-[9px] font-bold text-slate-800 dark:text-white">
                    <BarChart3 className="h-3 w-3 text-[#1E3A8A] dark:text-[#D4AF37]" />
                    Per Tingkat (X, XI, XII)
                  </p>
                  {[
                    { kls: 'Kelas X', pct: 96 },
                    { kls: 'Kelas XI', pct: 93 },
                    { kls: 'Kelas XII', pct: 95 },
                  ].map((t) => (
                    <div key={t.kls} className="space-y-0.5 text-[8px]">
                      <div className="flex justify-between text-slate-600 dark:text-slate-300">
                        <span>{t.kls}</span>
                        <span className="font-bold">{t.pct}%</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800">
                        <div className="h-1.5 rounded-full bg-[#1E3A8A] dark:bg-[#D4AF37]" style={{ width: `${t.pct}%` }} />
                      </div>
                    </div>
                  ))}
                </div>

                <div className="col-span-6 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-white dark:bg-slate-900 p-2 space-y-1 text-[8px]">
                  <p className="inline-flex items-center gap-1 text-[9px] font-bold text-rose-700 dark:text-rose-400">
                    <AlertTriangle className="h-3 w-3" />
                    Siswa Bermasalah
                  </p>
                  <div className="rounded bg-slate-50 dark:bg-slate-800 p-1.5">
                    <p className="font-bold text-slate-800 dark:text-white">Dimas H. (XI-2)</p>
                    <p className="text-amber-600">Terlambat 3x · Alasan: Macet</p>
                  </div>
                  <div className="rounded bg-slate-50 dark:bg-slate-800 p-1.5">
                    <p className="font-bold text-slate-800 dark:text-white">Bagas P. (XII-1)</p>
                    <p className="text-rose-600">Alpa 2x · Kirim Teguran WA</p>
                  </div>
                </div>
              </div>
            </div>
          </WindowFrame>
        )}

        {variant === 'backup_users' && (
          <WindowFrame url="tarakanita.ddns.net:7410/star/backup-restore" badge="13-Sheet & 7 Role">
            <div className="space-y-2">
              <div className="grid grid-cols-3 gap-1.5 text-[9px]">
                <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2">
                  <FolderArchive className="h-3.5 w-3.5 text-[#1E3A8A] dark:text-[#D4AF37]" />
                  <p className="mt-1 font-bold text-slate-900 dark:text-white">Export .json / .xlsx</p>
                  <p className="text-[8px] text-slate-500">13 Sheet Lengkap</p>
                </div>
                <div className="rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 p-2">
                  <Database className="h-3.5 w-3.5 text-emerald-600" />
                  <p className="mt-1 font-bold text-emerald-800 dark:text-emerald-300">Data Percobaan</p>
                  <p className="text-[8px] text-emerald-700 dark:text-emerald-400">Tanpa Buat Akun</p>
                </div>
                <div className="rounded-lg border border-rose-200 dark:border-rose-800 bg-rose-50/70 dark:bg-rose-950/30 p-2">
                  <ShieldCheck className="h-3.5 w-3.5 text-rose-600" />
                  <p className="mt-1 font-bold text-rose-800 dark:text-rose-300">Reset Data ke 0</p>
                  <p className="text-[8px] text-rose-700 dark:text-rose-400">Pertahankan Admin</p>
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2 text-[8px] flex flex-wrap gap-1">
                {['Admin', 'Kepsek', 'WKS', 'Walas', 'Guru_Mapel', 'Siswa', 'Ortu'].map((r) => (
                  <span
                    key={r}
                    className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 font-semibold text-slate-700 dark:text-slate-300"
                  >
                    {r}
                  </span>
                ))}
              </div>
            </div>
          </WindowFrame>
        )}

        {variant === 'pengaturan_peta' && (
          <WindowFrame url="tarakanita.ddns.net:7410/star/pengaturan-sekolah" badge="Geofencing 100m">
            <div className="grid grid-cols-12 gap-2.5 text-[9px]">
              <div className="col-span-6 space-y-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2">
                <p className="font-bold text-slate-900 dark:text-white">SMA Tarakanita Citra Raya</p>
                <div className="grid grid-cols-2 gap-1 text-[8px]">
                  <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-1">Radius: 100m</span>
                  <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-1">Terlambat: 06:55</span>
                  <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-1">Pulang: 14:35</span>
                  <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-1">TTD Barcode: Aktif</span>
                </div>
                <div className="rounded bg-[#1E3A8A] py-1 text-center font-bold text-white text-[8px]">
                  Simpan Seluruh Pengaturan
                </div>
              </div>
              <div className="col-span-6 rounded-lg border border-slate-200 dark:border-slate-700 bg-sky-50 dark:bg-slate-800 p-2 flex flex-col justify-between">
                <div className="flex items-center gap-1 rounded bg-white dark:bg-slate-900 px-1.5 py-1 text-[8px] text-slate-500 border border-slate-200 dark:border-slate-700">
                  <Search className="h-2.5 w-2.5" /> Cari lokasi sekolah...
                </div>
                <div className="flex flex-col items-center justify-center py-2">
                  <div className="flex h-10 w-10 items-center justify-center rounded-full border-2 border-dashed border-[#1E3A8A] dark:border-[#D4AF37] bg-[#1E3A8A]/10">
                    <MapPin className="h-4 w-4 text-[#1E3A8A] dark:text-[#D4AF37]" />
                  </div>
                  <span className="mt-1 text-[8px] font-mono text-slate-600 dark:text-slate-300">Radius 100m</span>
                </div>
              </div>
            </div>
          </WindowFrame>
        )}

        {variant === 'database_sync' && (
          <WindowFrame url="tarakanita.ddns.net:7410/star/database-fonnte" badge="Code.gs v1.3.0 · Sheet Per TP">
            <div className="space-y-2 text-[9px]">
              <div className="flex items-center justify-between rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1.5">
                <div className="flex items-center gap-1.5 font-bold text-emerald-800 dark:text-emerald-300">
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  <span>Online (Cek 1m) · 13 Sheet / Periode</span>
                </div>
                <div className="flex gap-1 text-[8px]">
                  <span className="inline-flex items-center gap-0.5 rounded bg-emerald-600 px-1.5 py-0.5 font-bold text-white">
                    <RefreshCw className="h-2.5 w-2.5" /> Kirim
                  </span>
                  <span className="rounded bg-[#1E3A8A] px-1.5 py-0.5 font-bold text-white">Tarik</span>
                  <span className="rounded bg-rose-600 px-1.5 py-0.5 font-bold text-white">Bersihkan Log</span>
                </div>
              </div>

              <div className="grid grid-cols-4 sm:grid-cols-5 gap-1 text-[8px]">
                {[
                  'Users',
                  'Siswa (FP)',
                  'Guru',
                  'Kelas',
                  'Presensi',
                  'Izin',
                  'Setting',
                  'Pelanggaran',
                  'Log_WA',
                  'Log_Aktivitas',
                  'Users_Siswa',
                  'Users_Ortu',
                  'Users_Guru',
                ].map((s) => (
                  <span
                    key={s}
                    className="truncate rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-1.5 py-0.5 font-mono text-slate-700 dark:text-slate-300"
                  >
                    {s}
                  </span>
                ))}
              </div>

              <div className="flex items-center justify-between rounded-lg bg-slate-900 px-2.5 py-1.5 font-mono text-[8px] text-emerald-300">
                <span>Code.gs v1.3.0 · Sheet Terpisah Per TP/Sem</span>
                <span className="rounded bg-[#D4AF37] px-1.5 py-0.5 font-sans font-bold text-[#11295B]">
                  Salin Script
                </span>
              </div>
            </div>
          </WindowFrame>
        )}

        {variant === 'mobile_pwa' && (
          <WindowFrame url="tarakanita.ddns.net:7410/star (Mobile HP)" badge="Responsif + PDF">
            <div className="mx-auto max-w-[210px] rounded-2xl border-2 border-slate-700 bg-white dark:bg-slate-900 p-2.5 shadow-md space-y-2">
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-1.5">
                <Menu className="h-3.5 w-3.5 text-slate-700 dark:text-slate-200" />
                <span className="text-[9px] font-bold text-[#1E3A8A] dark:text-[#D4AF37]">STAR Mobile</span>
                <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-100 px-1.5 py-0.5 text-[7px] font-bold text-emerald-700">
                  <Cloud className="h-2 w-2" /> Online
                </span>
              </div>
              <div className="rounded-xl bg-[#0B1528] p-2 text-center text-white space-y-1">
                <Fingerprint className="mx-auto h-6 w-6 text-emerald-300" />
                <p className="text-[8px] font-bold">Fingerprint Attendance</p>
                <p className="text-[7px] text-slate-300">Tap sensor di layar HP</p>
              </div>
              <div className="flex items-center justify-between rounded-lg border border-slate-200 dark:border-slate-700 px-2 py-1 text-[8px]">
                <span className="inline-flex items-center gap-1 font-semibold text-slate-700 dark:text-slate-200">
                  <Smartphone className="h-2.5 w-2.5" /> Panduan PDF
                </span>
                <Download className="h-2.5 w-2.5 text-[#1E3A8A] dark:text-[#D4AF37]" />
              </div>
            </div>
          </WindowFrame>
        )}

        {variant === 'walas_kelas' && (
          <WindowFrame url="tarakanita.ddns.net:7410/star/absensi-kelas" badge="Khusus Kelas Perwalian">
            <div className="space-y-2 text-[9px]">
              <div className="flex items-center justify-between gap-1.5">
                <div className="flex gap-1 text-[8px]">
                  <span className="rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-0.5">
                    Tanggal: Hari Ini
                  </span>
                  <span className="rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-0.5">
                    Absen Manual
                  </span>
                </div>
                <span className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2 py-0.5 text-[8px] font-bold text-white">
                  <MessageSquare className="h-2.5 w-2.5" /> Kirim Rekap WA
                </span>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[8px]">
                {[
                  { nama: 'Aulia Putri', jam: '06:45', status: 'Hadir (Fingerprint)', cls: 'text-emerald-600' },
                  { nama: 'Bima Pratama', jam: '07:04', status: 'Terlambat: Macet', cls: 'text-amber-600' },
                ].map((row) => (
                  <div
                    key={row.nama}
                    className="flex items-center justify-between border-b last:border-b-0 border-slate-100 dark:border-slate-800 px-2.5 py-1.5"
                  >
                    <div>
                      <p className="font-bold text-slate-900 dark:text-white">{row.nama}</p>
                      <p className={row.cls}>{row.status}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-slate-500">{row.jam}</span>
                      <span className="rounded bg-[#1E3A8A]/10 px-1.5 py-0.5 font-bold text-[#1E3A8A] dark:text-[#D4AF37]">
                        Edit
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </WindowFrame>
        )}

        {variant === 'guru_mapel_scan' && (
          <WindowFrame url="tarakanita.ddns.net:7410/star/absensi-mapel" badge="Scan Gerbang & Mapel">
            <div className="grid grid-cols-12 gap-2 text-[9px]">
              <div className="col-span-5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2 text-center space-y-1.5">
                <p className="font-bold text-slate-900 dark:text-white text-[8px]">Scan QR / Barcode Mapel</p>
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-lg bg-[#0B1528] text-[#D4AF37]">
                  <ScanLine className="h-6 w-6" />
                </div>
                <p className="text-[8px] text-slate-500">Kelas X-1 · Matematika</p>
              </div>
              <div className="col-span-7 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2 space-y-1.5 text-[8px]">
                <p className="font-bold text-slate-900 dark:text-white">Daftar Siswa Kelas (Status Cepat)</p>
                {['Clarissa A.', 'Rafael P.'].map((s) => (
                  <div key={s} className="flex items-center justify-between rounded bg-slate-50 dark:bg-slate-800 px-2 py-1">
                    <span className="font-medium text-slate-800 dark:text-slate-200">{s}</span>
                    <div className="flex gap-1 font-bold">
                      <span className="rounded bg-emerald-600 px-1.5 py-0.5 text-white">H</span>
                      <span className="rounded bg-amber-500 px-1.5 py-0.5 text-white">T</span>
                      <span className="rounded bg-sky-500 px-1.5 py-0.5 text-white">I</span>
                      <span className="rounded bg-rose-500 px-1.5 py-0.5 text-white">S</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </WindowFrame>
        )}

        {variant === 'siswa_dashboard_chart' && (
          <WindowFrame url="tarakanita.ddns.net:7410/star/dashboard" badge="Validasi & Grafik Bulanan">
            <div className="space-y-2 text-[9px]">
              {/* Instant Daily Validation Alert */}
              <div className="flex items-center justify-between rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1.5">
                <span className="inline-flex items-center gap-1.5 font-bold text-emerald-800 dark:text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                  Absensi Hari Ini Tervalidasi (Fingerprint · 06:48)
                </span>
                <span className="rounded bg-emerald-600 px-1.5 py-0.5 text-[8px] font-bold text-white">Valid</span>
              </div>

              {/* Monthly Attendance Percentage Chart (Recharts-style visual) */}
              <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2.5 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-900 dark:text-white text-[9px]">
                    Grafik Persentase Kehadiran Bulanan
                  </span>
                  <span className="text-[8px] font-bold text-[#1E3A8A] dark:text-[#D4AF37]">96.5% Hadir</span>
                </div>
                <div className="flex items-end gap-2 h-14 pt-2 border-b border-slate-200 dark:border-slate-800">
                  {[
                    { m: 'Jul', h: 78 },
                    { m: 'Agu', h: 88 },
                    { m: 'Sep', h: 92 },
                    { m: 'Okt', h: 85 },
                    { m: 'Nov', h: 95 },
                    { m: 'Des', h: 97 },
                  ].map((b) => (
                    <div key={b.m} className="flex-1 flex flex-col items-center gap-0.5">
                      <div
                        className="w-full rounded-t bg-[#1E3A8A] dark:bg-[#D4AF37]"
                        style={{ height: `${Math.round((b.h / 100) * 38)}px` }}
                      />
                      <span className="text-[7px] text-slate-500">{b.m}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </WindowFrame>
        )}
      </div>

      <figcaption className="border-t border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
        {caption}
      </figcaption>
    </figure>
  );
};
