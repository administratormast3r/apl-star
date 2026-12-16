import React from 'react';
import { Calendar, MapPin, ShieldCheck, Sparkles } from 'lucide-react';
import {
  DEFAULT_BANNER_PATH,
  DEFAULT_LOGO_PATH,
  resolveAssetImageUrl,
  withBasePath,
} from '../../lib/base-path';
import type { SheetSettingSekolah, UserRole } from '../../types/star';

const ROLE_SUBTITLE: Record<UserRole, string> = {
  Admin: 'Pusat Kendali Operator TU & Infrastruktur Data',
  Kepsek: 'Panel Eksekutif Kepala Sekolah & Evaluasi Kehadiran',
  WKS: 'Monitoring Kesiswaan, Kedisiplinan & Penanganan Cepat',
  Walas: 'Manajemen Kehadiran & Pembinaan Rombongan Belajar',
  Guru_Mapel: 'Presensi Cepat Mata Pelajaran & Scan Kartu QR',
  Siswa: 'Portal Presensi Area Sekolah (Lokasi & Barcode) & Portofolio Disiplin',
  Ortu: 'Pemantauan Kehadiran Putra-Putri Secara Real-Time',
};

interface SchoolBannerProps {
  settings: SheetSettingSekolah | null;
  userRole: UserRole;
  userName: string;
  quickStatText?: string;
}

export const SchoolBanner: React.FC<SchoolBannerProps> = ({
  settings,
  userRole,
  userName,
  quickStatText,
}) => {
  const logoSrc = resolveAssetImageUrl(settings?.Logo_Sekolah_URL, DEFAULT_LOGO_PATH);
  const bannerSrc = resolveAssetImageUrl(settings?.Banner_Sekolah_URL, DEFAULT_BANNER_PATH);
  const todayLabel = new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  }).format(new Date());

  return (
    <section className="relative overflow-hidden rounded-3xl border border-slate-200 dark:border-slate-800 bg-[#11295B] text-white shadow-md">
      <img
        src={bannerSrc}
        alt={`Banner ${settings?.Nama_Sekolah || 'School of Tarakanita'}`}
        onError={(e) => {
          e.currentTarget.onerror = null;
          e.currentTarget.src = withBasePath(DEFAULT_BANNER_PATH);
        }}
        className="absolute inset-0 h-full w-full object-cover opacity-35"
        referrerPolicy="no-referrer"
      />
      <div className="absolute inset-0 bg-gradient-to-r from-[#0F234E]/95 via-[#173573]/85 to-[#1E3A8A]/70" />

      <div className="relative z-10 flex flex-col gap-5 p-5 sm:p-7 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-col sm:flex-row sm:items-center gap-4 min-w-0">
          <div className="flex h-16 w-16 sm:h-20 sm:w-20 shrink-0 items-center justify-center rounded-full bg-white p-1.5 shadow-md overflow-hidden border border-[#D4AF37]/50">
            <img
              src={logoSrc}
              alt="Logo Sekolah"
              onError={(e) => {
                e.currentTarget.onerror = null;
                e.currentTarget.src = withBasePath(DEFAULT_LOGO_PATH);
              }}
              className="h-full w-full object-contain"
              referrerPolicy="no-referrer"
            />
          </div>
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-[#FCD34D]">
              <span className="inline-flex items-center gap-1 uppercase tracking-wider">
                <Sparkles className="h-3.5 w-3.5" />
                STAR — School of Tarakanita Attendance Record
              </span>
              <span className="inline-flex items-center rounded-md border border-[#D4AF37]/40 bg-white/10 px-2 py-0.5 text-[10px] font-bold text-amber-100">
                TP {settings?.Tahun_Ajaran || '2025/2026'} &middot; Semester {settings?.Semester || 'Gasal'}
              </span>
            </div>
            <h2 className="font-display text-lg sm:text-2xl font-extrabold tracking-tight text-white [text-wrap:balance]">
              {settings?.Nama_Sekolah || 'SMA Tarakanita Citra Raya'}
            </h2>
            <p className="text-xs sm:text-sm font-medium text-amber-200">
              &ldquo;Kedisiplinan yang Terdata dengan Presisi.&rdquo;
            </p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-[11px] text-slate-200">
              <span className="inline-flex items-center gap-1">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-300" />
                Halo, <strong className="text-white">{userName}</strong> &middot; {ROLE_SUBTITLE[userRole]}
              </span>
              {settings?.Alamat_Sekolah && (
                <span className="hidden md:inline-flex items-center gap-1 text-slate-300">
                  <MapPin className="h-3.5 w-3.5 text-[#D4AF37]" />
                  {settings.Alamat_Sekolah}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-start lg:items-end justify-between shrink-0">
          <div className="rounded-2xl border border-white/20 bg-white/10 px-4 py-2.5 backdrop-blur-sm text-left lg:text-right">
            <p className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-200">
              <Calendar className="h-3.5 w-3.5 text-[#D4AF37]" />
              <span>{todayLabel}</span>
            </p>
            {quickStatText && (
              <p className="mt-0.5 text-xs font-bold text-[#FCD34D] tabular-nums">{quickStatText}</p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
