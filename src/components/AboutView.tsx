import React from 'react';
import {
  Award,
  Code2,
  Database,
  FileBarChart2,
  Fingerprint,
  FolderArchive,
  Layers,
  MapPin,
  MessageSquare,
  QrCode,
  ShieldCheck,
  Smartphone,
  UserCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  DEFAULT_BANNER_PATH,
  DEFAULT_LOGO_PATH,
  resolveAssetImageUrl,
  withBasePath,
} from '../lib/base-path';

const ROLE_CAPABILITIES = [
  {
    role: 'Admin (Operator / TU)',
    summary: 'Pengelolaan master siswa/guru/kelas, import Excel, registrasi biometrik fingerprint, pengaturan GPS, logo/banner sekolah, 3 pejabat TTD Barcode, Link Spreadsheet, Backup & Restore, dan manajemen user & izin 7 role.',
  },
  {
    role: 'Kepala Sekolah (Kepsek)',
    summary: 'Dashboard eksekutif grafik kehadiran real-time, rekap per tingkat (X, XI, XII), siswa bermasalah, persetujuan izin guru, serta unduh laporan resmi PDF ber-TTD Barcode.',
  },
  {
    role: 'Wakil Kepala Sekolah (WKS)',
    summary: 'Monitoring siswa terlambat secara langsung, kirim teguran WhatsApp Fonnte ke orang tua, persetujuan izin panjang (>3 hari), dan cetak Surat Panggilan Orang Tua PDF.',
  },
  {
    role: 'Wali Kelas (Walas)',
    summary: 'Monitoring khusus kelas perwalian, persetujuan izin/sakit siswa kelasnya, absen manual bila HP siswa terkendala, dan pengiriman rekap kelas ke WhatsApp orang tua.',
  },
  {
    role: 'Guru Mata Pelajaran',
    summary: 'Presensi cepat per mata pelajaran melalui Scan QR Code Kartu Siswa serta akses laporan kehadiran kelas yang diampu.',
  },
  {
    role: 'Siswa',
    summary: 'Presensi Masuk & Pulang di area sekolah (Cek Lokasi GPS + Tunjukkan Barcode + Scan Petugas atau Fingerprint), pengajuan izin/sakit, riwayat & grafik kehadiran bulanan.',
  },
  {
    role: 'Orang Tua / Wali',
    summary: 'Pemantauan status kehadiran putra-putri secara real-time, riwayat notifikasi WhatsApp otomatis dari Fonnte, serta akses unduh laporan PDF ananda.',
  },
];

export const AboutView: React.FC = () => {
  const { settings } = useAuth();
  const logoSrc = resolveAssetImageUrl(settings?.Logo_Sekolah_URL, DEFAULT_LOGO_PATH);
  const bannerSrc = resolveAssetImageUrl(settings?.Banner_Sekolah_URL, DEFAULT_BANNER_PATH);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-sm">
        {/* Hero with School Banner & Custom Logo */}
        <div className="relative bg-[#11295B] px-6 py-9 text-white overflow-hidden">
          <img
            src={bannerSrc}
            alt="Banner Sekolah Tarakanita"
            onError={(e) => {
              e.currentTarget.onerror = null;
              e.currentTarget.src = withBasePath(DEFAULT_BANNER_PATH);
            }}
            className="absolute inset-0 h-full w-full object-cover opacity-30"
            referrerPolicy="no-referrer"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#0F234E]/95 via-[#173573]/85 to-[#1E3A8A]/75" />

          <div className="relative z-10 flex flex-col sm:flex-row items-center gap-6">
            <div className="h-24 w-24 shrink-0 rounded-full bg-white p-1.5 shadow-md overflow-hidden border border-[#D4AF37]/50">
              <img
                src={logoSrc}
                alt="Logo STAR - School of Tarakanita Attendance Record"
                onError={(e) => {
                  e.currentTarget.onerror = null;
                  e.currentTarget.src = withBasePath(DEFAULT_LOGO_PATH);
                }}
                className="h-full w-full object-contain"
                referrerPolicy="no-referrer"
              />
            </div>
            <div className="text-center sm:text-left">
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                <span className="inline-block rounded-lg bg-[#D4AF37]/20 border border-[#D4AF37]/50 px-3 py-1 text-xs font-bold text-[#FCD34D]">
                  Versi Aplikasi 1.3.0 - 2026
                </span>
                <span className="inline-block rounded-lg bg-white/10 border border-white/25 px-3 py-1 text-xs font-bold text-white">
                  TP {settings?.Tahun_Ajaran || '2025/2026'} &middot; Semester {settings?.Semester || 'Gasal'}
                </span>
              </div>
              <h2 className="mt-2 font-display text-2xl sm:text-3xl font-extrabold tracking-tight">
                STAR — School of Tarakanita Attendance Record
              </h2>
              <p className="mt-1 text-sm font-medium text-amber-200">
                &ldquo;Kedisiplinan yang Terdata dengan Presisi.&rdquo;
              </p>
              <p className="mt-1.5 text-xs text-slate-200">
                {settings?.Nama_Sekolah || 'SMA Tarakanita Citra Raya'} &middot;{' '}
                {settings?.Alamat_Sekolah || 'Kawasan Citra Raya, Tangerang, Banten'}
              </p>
            </div>
          </div>
        </div>

        <div className="p-6 sm:p-8 space-y-7">
          {/* Creator & Release Info */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-2xl border border-blue-200 dark:border-blue-900/60 bg-gradient-to-br from-blue-50/80 to-white dark:from-blue-950/40 dark:to-slate-900 p-5">
              <div className="flex items-center gap-2.5 text-[#1E3A8A] dark:text-[#D4AF37]">
                <UserCheck className="h-5 w-5 shrink-0" />
                <h3 className="text-sm font-bold">Pembuat &amp; Pengembang Aplikasi</h3>
              </div>
              <p className="mt-2 text-xl font-extrabold text-slate-900 dark:text-white">
                Antonius Seno Pratomo
              </p>
              <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                Perancang arsitektur sistem informasi presensi sekolah terpadu berbasis Progressive Web App (PWA),
                database &amp; 13-Sheet Google Spreadsheet terpisah per Tahun Ajaran &amp; Semester (Code.gs v1.3.0) dengan akun Admin lintas tahun,
                generate akun massal idempoten, TTD digital barcode/gambar, ubah nomor WhatsApp orang tua mandiri, audit log aktivitas &amp; WhatsApp, validasi biometrik fingerprint, geofencing peta presisi, pelaporan digital kondisional, serta akses lokal &amp; IP publik port <code>7410</code> (<code>/star/</code>).
              </p>
            </div>

            <div className="rounded-2xl border border-amber-200 dark:border-amber-900/60 bg-gradient-to-br from-amber-50/70 to-white dark:from-amber-950/30 dark:to-slate-900 p-5">
              <div className="flex items-center gap-2.5 text-[#1E3A8A] dark:text-[#D4AF37]">
                <Award className="h-5 w-5 shrink-0" />
                <h3 className="text-sm font-bold">Spesifikasi Rilis &amp; Arsitektur</h3>
              </div>
              <dl className="mt-2.5 space-y-2 text-xs">
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500 dark:text-slate-400">Versi Aplikasi</dt>
                  <dd className="font-mono font-bold text-slate-900 dark:text-white">1.3.0 - 2026</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500 dark:text-slate-400">Perangkat Didukung</dt>
                  <dd className="font-semibold text-slate-900 dark:text-white">HP Android (PWA &amp; APK), iPhone, Tablet &amp; Desktop</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500 dark:text-slate-400">Mesin Database</dt>
                  <dd className="font-semibold text-slate-900 dark:text-white">Google Sheets 13-Sheet Terpisah per TP/Semester (v1.3.0) + JSON/Excel</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-500 dark:text-slate-400">URL &amp; Port Server</dt>
                  <dd className="font-semibold text-slate-900 dark:text-white text-right">Port 7410 (Lokal &amp; IP Publik: <code>http://tarakanita.ddns.net:7410/star/</code>)</dd>
                </div>
              </dl>
            </div>
          </div>

          {/* 6 Feature Modules */}
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3">
              Pilar Kemampuan &amp; Modul Unggulan STAR
            </h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 text-xs">
              {[
                {
                  icon: Fingerprint,
                  title: 'Presensi 3 Lapis Biometrik & QR',
                  desc: 'Menggabungkan verifikasi titik GPS sekolah (anti Fake GPS), pemindaian QR Kartu/Layar Siswa (html5-qrcode), dan biometrik sidik jari (WebAuthn Fingerprint & USB Reader).',
                },
                {
                  icon: MapPin,
                  title: 'Geofencing Peta & Pencarian Lokasi',
                  desc: 'Perhitungan jarak Haversine akurat dengan pencarian alamat peta Leaflet, default SMA Tarakanita Citra Raya (radius 100m, batas 06:55, pulang 14:35).',
                },
                {
                  icon: FileBarChart2,
                  title: 'Laporan Terpadu & 3 TTD Barcode',
                  desc: 'Filter periode, kelas, status, dan sortir tabel; ekspor Excel & PDF resmi berkop logo sekolah beserta QR Barcode TTD Kepsek, WKS, dan Wali Kelas.',
                },
                {
                  icon: Database,
                  title: 'Database Terpisah Per TP/Sem & Admin Lintas Tahun (v1.3.0)',
                  desc: 'Terhubung otomatis ke Google Spreadsheet 13-Sheet yang dipisahkan per Tahun Ajaran & Semester (*_<TA>_<Sem>) sementara akun Admin tetap aktif lintas tahun ajaran, lengkap dengan Code.gs v1.3.0 dan preservasi angka 0 di depan NISN.',
                },
                {
                  icon: FolderArchive,
                  title: 'Backup, Data Percobaan & Reset Aman',
                  desc: 'Cadangkan/pulihkan 13-Sheet (.json / .xlsx), Muat Data Percobaan sekolah tanpa akun otomatis, serta Reset Data ke 0 yang membersihkan seluruh data & akun non-Admin.',
                },
                {
                  icon: MessageSquare,
                  title: 'Notifikasi WhatsApp Fonnte Otomatis',
                  desc: 'Laporan kehadiran/keterlambatan, pemeriksaan Alpa pukul 08:00, serta pengiriman surat teguran & panggilan orang tua otomatis.',
                },
              ].map((mod) => {
                const Icon = mod.icon;
                return (
                  <div
                    key={mod.title}
                    className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 p-4 space-y-1.5"
                  >
                    <div className="flex items-center gap-2 font-bold text-[#1E3A8A] dark:text-[#D4AF37]">
                      <Icon className="h-4 w-4 shrink-0" />
                      <span>{mod.title}</span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-300 leading-relaxed">{mod.desc}</p>
                  </div>
                );
              })}
            </div>
          </div>

          {/* 7 Role Breakdown */}
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3 flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#1E3A8A] dark:text-[#D4AF37]" />
              <span>Ekosistem 7 Peran Terintegrasi (Role-Based Access Control)</span>
            </h3>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 text-xs">
              {ROLE_CAPABILITIES.map((item) => (
                <div
                  key={item.role}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/50 p-3.5"
                >
                  <p className="font-bold text-[#1E3A8A] dark:text-[#D4AF37]">{item.role}</p>
                  <p className="mt-1 text-slate-600 dark:text-slate-300 leading-relaxed">{item.summary}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Technology & PWA Summary */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 text-xs">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-700 p-4 space-y-1.5">
              <div className="flex items-center gap-2 font-bold text-[#1E3A8A] dark:text-[#D4AF37]">
                <Smartphone className="h-4 w-4" />
                <span>PWA Installable &amp; Offline-Ready</span>
              </div>
              <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                Dapat dipasang di layar utama HP Android &amp; iPhone/iPad, mendukung antrean absen offline, tema Terang/Gelap, serta auto-resume aksi terakhir.
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-700 p-4 space-y-1.5">
              <div className="flex items-center gap-2 font-bold text-[#1E3A8A] dark:text-[#D4AF37]">
                <QrCode className="h-4 w-4" />
                <span>Verifikasi QR &amp; Tanda Tangan Digital</span>
              </div>
              <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                Pencetakan kartu siswa massal dan dokumen PDF berkop surat sekolah lengkap dengan verifikasi 3 QR Barcode pengesahan pimpinan sekolah.
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-700 p-4 space-y-1.5">
              <div className="flex items-center gap-2 font-bold text-[#1E3A8A] dark:text-[#D4AF37]">
                <Layers className="h-4 w-4" />
                <span>Teknologi Inti Modern</span>
              </div>
              <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                React 19, TypeScript, Tailwind CSS v4, Express, WebAuthn Fingerprint Biometrics, html5-qrcode, Leaflet, SheetJS XLSX, jsPDF AutoTable, dan Google Apps Script.
              </p>
            </div>
          </div>

          {/* Footer Credit */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 dark:border-slate-800 pt-4 text-xs text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300">
              <Code2 className="h-4 w-4 text-[#1E3A8A] dark:text-[#D4AF37]" />
              Dibuat &amp; dikembangkan oleh <strong>Antonius Seno Pratomo</strong>
            </span>
            <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
              STAR Versi 1.3.0 - 2026
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
