import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import type { SheetIzin, SheetPresensi, SheetSettingSekolah } from '../../types/star';

interface StudentValidationProps {
  mode: 'student';
  roleMode: 'Siswa' | 'Ortu';
  studentName: string;
  todayRecord: SheetPresensi | null;
  todayIzin: SheetIzin | null;
  settings: SheetSettingSekolah;
  onRefresh?: () => Promise<void> | void;
  onNavigate?: (tabId: string) => void;
}

interface OverviewValidationProps {
  mode: 'overview';
  scopeLabel: string;
  totalSiswa: number;
  hadirCount: number;
  terlambatCount: number;
  izinSakitCount: number;
  alpaCount: number;
  pendingIzinCount?: number;
  outsideRadiusCount?: number;
  reviewTab?: string;
  reviewLabel?: string;
  scanTab?: string;
  onRefresh?: () => Promise<void> | void;
  onNavigate?: (tabId: string) => void;
}

type AttendanceValidationNoticeProps = StudentValidationProps | OverviewValidationProps;

type ValidationTone = 'validated' | 'needs_review' | 'pending';

export const AttendanceValidationNotice: React.FC<AttendanceValidationNoticeProps> = (props) => {
  const [refreshing, setRefreshing] = useState(false);

  const handleRefresh = async () => {
    if (!props.onRefresh || refreshing) return;
    setRefreshing(true);
    try {
      await props.onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  let tone: ValidationTone = 'pending';
  let statusBadge = 'Menunggu Validasi';
  let title = '';
  let detail = '';
  let primaryActionLabel = '';
  let primaryActionTab = '';
  let secondaryActionLabel = '';
  let secondaryActionTab = '';

  if (props.mode === 'student') {
    const { roleMode, studentName, todayRecord, todayIzin, settings } = props;
    const subject = roleMode === 'Ortu' ? studentName : 'Anda';
    const radiusLimit = settings.Radius_Meter || 100;

    if (todayRecord) {
      const hasNumericDistance = Number.isFinite(todayRecord.Jarak_Meter);
      const isOutsideRadius =
        radiusLimit > 0 &&
        todayRecord.Status !== 'Izin' &&
        todayRecord.Status !== 'Sakit' &&
        todayRecord.Status !== 'Alpa' &&
        hasNumericDistance &&
        todayRecord.Jarak_Meter > radiusLimit;

      if (todayRecord.Status === 'Alpa') {
        tone = 'needs_review';
        statusBadge = 'Perlu Pengecekan';
        title = 'Absensi Hari Ini Memerlukan Pengecekan Lebih Lanjut';
        detail = `${subject} tercatat berstatus Alpa hari ini. Segera hubungi Wali Kelas atau ajukan keterangan jika berhalangan hadir.`;
        primaryActionLabel = roleMode === 'Siswa' ? 'Ajukan Izin / Sakit' : 'Lihat Riwayat';
        primaryActionTab = roleMode === 'Siswa' ? 'izin' : 'riwayat';
      } else if (todayRecord.Status === 'Izin' || todayRecord.Status === 'Sakit') {
        if (todayIzin?.Status_Approve === 'Pending') {
          tone = 'needs_review';
          statusBadge = 'Perlu Pengecekan';
          title = `Pengajuan ${todayIzin.Jenis} Menunggu Validasi`;
          detail = `Keterangan ${todayIzin.Jenis} untuk hari ini masih menunggu pemeriksaan dan persetujuan Wali Kelas / WKS.`;
          primaryActionLabel = roleMode === 'Siswa' ? 'Cek Status Izin' : 'Lihat Riwayat';
          primaryActionTab = roleMode === 'Siswa' ? 'izin' : 'riwayat';
        } else if (todayIzin?.Status_Approve === 'Ditolak') {
          tone = 'needs_review';
          statusBadge = 'Perlu Pengecekan';
          title = 'Pengajuan Izin Hari Ini Ditolak';
          detail = `Pengajuan ${todayIzin.Jenis} memerlukan konfirmasi ulang langsung kepada Wali Kelas.`;
          primaryActionLabel = roleMode === 'Siswa' ? 'Buka Menu Izin' : 'Lihat Riwayat';
          primaryActionTab = roleMode === 'Siswa' ? 'izin' : 'riwayat';
        } else {
          tone = 'validated';
          statusBadge = 'Tervalidasi';
          title = `Absensi Hari Ini Tervalidasi (${todayRecord.Status})`;
          detail = `Status ${todayRecord.Status} ${subject.toLowerCase()} untuk hari ini sudah tercatat dan tervalidasi${
            todayIzin?.Diapprove_Oleh ? ` oleh ${todayIzin.Diapprove_Oleh}` : ''
          }.`;
          primaryActionLabel = 'Lihat Riwayat';
          primaryActionTab = 'riwayat';
        }
      } else if (todayRecord.Status === 'Terlambat' || isOutsideRadius) {
        tone = 'needs_review';
        statusBadge = 'Perlu Pengecekan';
        title = 'Absensi Tercatat — Memerlukan Pengecekan Lebih Lanjut';
        const reasons: string[] = [];
        if (todayRecord.Status === 'Terlambat') {
          reasons.push(
            `Masuk pukul ${todayRecord.Jam_Masuk} WIB melewati batas ${settings.Jam_Batas_Terlambat} WIB${
              todayRecord.Alasan_Terlambat ? ` · Alasan: ${todayRecord.Alasan_Terlambat}` : ''
            }`
          );
        }
        if (isOutsideRadius) {
          reasons.push(
            `Jarak lokasi ${todayRecord.Jarak_Meter}m melebihi radius sekolah (${radiusLimit}m)`
          );
        }
        detail = `${subject} tercatat ${todayRecord.Status} (${reasons.join(' · ')}).`;
        primaryActionLabel = 'Lihat Detail Riwayat';
        primaryActionTab = 'riwayat';
      } else {
        tone = 'validated';
        statusBadge = 'Tervalidasi';
        title = 'Absensi Hari Ini Telah Tervalidasi';
        const pulangNote =
          todayRecord.Jam_Pulang && todayRecord.Jam_Pulang !== '-'
            ? ` · Pulang ${todayRecord.Jam_Pulang} WIB`
            : '';
        detail = `${subject} hadir pukul ${todayRecord.Jam_Masuk} WIB${pulangNote} · ${todayRecord.Metode} · Jarak ${todayRecord.Jarak_Meter}m dari titik sekolah.`;
        primaryActionLabel = 'Lihat Riwayat';
        primaryActionTab = 'riwayat';
      }
    } else if (todayIzin?.Status_Approve === 'Disetujui') {
      tone = 'validated';
      statusBadge = 'Tervalidasi';
      title = `Absensi Hari Ini Tervalidasi (${todayIzin.Jenis} Disetujui)`;
      detail = `Pengajuan ${todayIzin.Jenis} hari ini telah disetujui oleh ${todayIzin.Diapprove_Oleh || 'Wali Kelas'}.`;
      primaryActionLabel = roleMode === 'Siswa' ? 'Lihat Izin' : 'Lihat Riwayat';
      primaryActionTab = roleMode === 'Siswa' ? 'izin' : 'riwayat';
    } else if (todayIzin?.Status_Approve === 'Pending') {
      tone = 'needs_review';
      statusBadge = 'Perlu Pengecekan';
      title = `Pengajuan ${todayIzin.Jenis} Memerlukan Validasi Petugas`;
      detail = `Surat ${todayIzin.Jenis} hari ini berstatus Pending dan sedang menunggu pengecekan Wali Kelas / WKS.`;
      primaryActionLabel = roleMode === 'Siswa' ? 'Cek Status Izin' : 'Lihat Riwayat';
      primaryActionTab = roleMode === 'Siswa' ? 'izin' : 'riwayat';
    } else if (todayIzin?.Status_Approve === 'Ditolak') {
      tone = 'needs_review';
      statusBadge = 'Perlu Pengecekan';
      title = `Pengajuan ${todayIzin.Jenis} Hari Ini Ditolak`;
      detail = `Silakan konfirmasi ke Wali Kelas atau lakukan pemindaian presensi di sekolah.`;
      primaryActionLabel = roleMode === 'Siswa' ? 'Ajukan Ulang' : 'Lihat Riwayat';
      primaryActionTab = roleMode === 'Siswa' ? 'izin' : 'riwayat';
    } else {
      tone = 'pending';
      statusBadge = 'Belum Tervalidasi';
      title = 'Absensi Hari Ini Belum Tervalidasi';
      detail =
        roleMode === 'Siswa'
          ? 'Belum ada catatan presensi masuk hari ini. Tunjukkan barcode di bawah kepada petugas sekolah atau ajukan izin jika berhalangan.'
          : `${studentName} belum tercatat melakukan presensi di sekolah hari ini.`;
      primaryActionLabel = roleMode === 'Siswa' ? 'Ajukan Izin / Sakit' : 'Notifikasi WA';
      primaryActionTab = roleMode === 'Siswa' ? 'izin' : 'notifikasi';
    }
  } else {
    const {
      scopeLabel,
      totalSiswa,
      hadirCount,
      terlambatCount,
      izinSakitCount,
      alpaCount,
      pendingIzinCount = 0,
      outsideRadiusCount = 0,
      reviewTab,
      reviewLabel,
      scanTab,
    } = props;

    const validatedCount = Math.max(0, hadirCount - outsideRadiusCount) + izinSakitCount;
    const flaggedCount = terlambatCount + alpaCount + outsideRadiusCount + pendingIzinCount;
    const recordedTotal = hadirCount + terlambatCount + izinSakitCount + alpaCount;
    const unrecordedCount = Math.max(0, totalSiswa - recordedTotal);

    if (flaggedCount > 0) {
      tone = 'needs_review';
      statusBadge = `${flaggedCount} Perlu Pengecekan`;
      title = `Status Validasi Absensi Hari Ini · ${scopeLabel}`;
      const flags: string[] = [];
      if (terlambatCount > 0) flags.push(`${terlambatCount} terlambat`);
      if (alpaCount > 0) flags.push(`${alpaCount} alpa`);
      if (outsideRadiusCount > 0) flags.push(`${outsideRadiusCount} luar radius`);
      if (pendingIzinCount > 0) flags.push(`${pendingIzinCount} izin pending`);
      detail = `${validatedCount} tervalidasi · Perlu pengecekan: ${flags.join(', ')}${
        unrecordedCount > 0 ? ` · ${unrecordedCount} belum absen` : ''
      }.`;
      primaryActionLabel = reviewLabel || 'Periksa Detail';
      primaryActionTab = reviewTab || 'laporan';
      if (scanTab) {
        secondaryActionLabel = 'Scan Barcode & Fingerprint';
        secondaryActionTab = scanTab;
      }
    } else if (totalSiswa > 0 && unrecordedCount === 0) {
      tone = 'validated';
      statusBadge = 'Semua Tervalidasi';
      title = `Absensi Hari Ini Tervalidasi Penuh · ${scopeLabel}`;
      detail = `Seluruh ${totalSiswa} siswa telah tervalidasi hari ini (${hadirCount} hadir · ${izinSakitCount} izin/sakit).`;
      primaryActionLabel = 'Lihat Laporan';
      primaryActionTab = 'laporan';
    } else {
      tone = 'pending';
      statusBadge = 'Pemantauan Harian';
      title = `Status Validasi Absensi Hari Ini · ${scopeLabel}`;
      detail = `${validatedCount} dari ${totalSiswa} siswa sudah tervalidasi hari ini · ${unrecordedCount} siswa belum tercatat.`;
      primaryActionLabel = scanTab ? 'Scan Barcode & Fingerprint' : 'Pantau Kehadiran';
      primaryActionTab = scanTab || reviewTab || 'laporan';
    }
  }

  const toneStyles: Record<
    ValidationTone,
    {
      container: string;
      iconWrap: string;
      badge: string;
      btn: string;
    }
  > = {
    validated: {
      container:
        'border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/75 dark:bg-emerald-950/30',
      iconWrap: 'bg-emerald-600 text-white',
      badge: 'text-emerald-700 dark:text-emerald-300',
      btn: 'bg-emerald-700 hover:bg-emerald-800 text-white',
    },
    needs_review: {
      container:
        'border-amber-200 dark:border-amber-800/70 bg-amber-50/80 dark:bg-amber-950/30',
      iconWrap: 'bg-amber-500 text-white',
      badge: 'text-amber-700 dark:text-amber-300',
      btn: 'bg-[#1E3A8A] hover:bg-[#172e6e] text-white',
    },
    pending: {
      container:
        'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900',
      iconWrap: 'bg-[#1E3A8A] text-[#D4AF37]',
      badge: 'text-[#1E3A8A] dark:text-[#D4AF37]',
      btn: 'bg-[#1E3A8A] hover:bg-[#172e6e] text-white',
    },
  };

  const styles = toneStyles[tone];
  const StatusIcon =
    tone === 'validated'
      ? CheckCircle2
      : tone === 'needs_review'
        ? AlertTriangle
        : Clock;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`rounded-2xl border p-4 sm:px-5 sm:py-4 transition-colors ${styles.container}`}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3 min-w-0">
          <div
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${styles.iconWrap}`}
          >
            <StatusIcon className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-bold uppercase tracking-wide">
              <span className={`inline-flex items-center gap-1 ${styles.badge}`}>
                <ShieldCheck className="h-3.5 w-3.5" />
                {statusBadge}
              </span>
              <span className="text-slate-400 dark:text-slate-500" aria-hidden="true">
                &middot;
              </span>
              <span className="font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                {new Date().toLocaleDateString('id-ID', {
                  day: '2-digit',
                  month: 'short',
                  year: 'numeric',
                })}
              </span>
            </div>
            <h3 className="mt-0.5 text-sm font-bold text-slate-900 dark:text-white">
              {title}
            </h3>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed tabular-nums">
              {detail}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {props.onRefresh && (
            <button
              type="button"
              onClick={() => void handleRefresh()}
              disabled={refreshing}
              title="Perbarui status validasi hari ini"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 whitespace-nowrap transition-colors"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>Cek Status</span>
            </button>
          )}
          {secondaryActionLabel && secondaryActionTab && props.onNavigate && (
            <button
              type="button"
              onClick={() => props.onNavigate?.(secondaryActionTab)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 whitespace-nowrap transition-colors"
            >
              <span>{secondaryActionLabel}</span>
            </button>
          )}
          {primaryActionLabel && primaryActionTab && props.onNavigate && (
            <button
              type="button"
              onClick={() => props.onNavigate?.(primaryActionTab)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold whitespace-nowrap transition-colors ${styles.btn}`}
            >
              <span>{primaryActionLabel}</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
