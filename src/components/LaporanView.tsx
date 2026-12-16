import React, { useCallback, useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  ArrowUpDown,
  CalendarRange,
  CheckCircle2,
  Clock,
  Download,
  Edit3,
  FileSpreadsheet,
  FileText,
  Filter,
  QrCode,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { buildRekapRows, exportRekapExcel, exportRekapPDF } from '../lib/export-utils';
import { wibMonthISO, wibTodayISO } from '../lib/wib-date';
import type { AttendanceStatus, SheetGuru, SheetPresensi, SheetSiswa, SignatureMode, UserRole } from '../types/star';
import { TablePagination } from './ui/TablePagination';

interface LaporanViewProps {
  roleMode: UserRole;
}

export const LaporanView: React.FC<LaporanViewProps> = ({ roleMode }) => {
  const { user, guru, settings, apiFetch, hasPermission, runBlockingTask } = useAuth();
  const [siswaList, setSiswaList] = useState<SheetSiswa[]>([]);
  const [guruList, setGuruList] = useState<SheetGuru[]>([]);
  const [presensiList, setPresensiList] = useState<SheetPresensi[]>([]);
  const [loading, setLoading] = useState(true);

  const [selectedMonth, setSelectedMonth] = useState<string>(() => wibMonthISO());
  const [selectedKelas, setSelectedKelas] = useState<string>('ALL');
  const [selectedStatus, setSelectedStatus] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [viewMode, setViewMode] = useState<'rekap' | 'harian'>('rekap');
  const [rekapSortBy, setRekapSortBy] = useState<'nama' | 'nisn' | 'kelas' | 'hadir' | 'terlambat' | 'alpa' | 'persentase'>('nama');
  const [rekapSortDir, setRekapSortDir] = useState<'asc' | 'desc'>('asc');
  const [harianSortBy, setHarianSortBy] = useState<'Tanggal' | 'Nama' | 'Kelas' | 'Status'>('Tanggal');
  const [harianSortDir, setHarianSortDir] = useState<'asc' | 'desc'>('desc');
  const [rekapPage, setRekapPage] = useState(1);
  const [rekapPageSize, setRekapPageSize] = useState(10);
  const [harianPage, setHarianPage] = useState(1);
  const [harianPageSize, setHarianPageSize] = useState(10);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const canEditKehadiran = ['Admin', 'WKS', 'Kepsek', 'Walas'].includes(roleMode);
  const [editTarget, setEditTarget] = useState<{
    ID: string;
    Nama: string;
    Kelas: string;
    Tanggal: string;
    Status: AttendanceStatus;
    Jam_Masuk: string;
    Jam_Pulang: string;
    Metode: string;
    Alasan_Terlambat?: string;
  } | null>(null);
  const [editBusy, setEditBusy] = useState(false);

  const [qrSignatures, setQrSignatures] = useState<{ kepsek: string; wks: string; walas: string }>({
    kepsek: '',
    wks: '',
    walas: '',
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const canReadGuru = ['Admin', 'Kepsek', 'WKS', 'Walas', 'Guru_Mapel'].includes(roleMode);
      const [siswaData, presensiData, guruData] = await Promise.all([
        apiFetch<SheetSiswa[]>('/api/siswa'),
        apiFetch<SheetPresensi[]>(`/api/presensi?bulan=${encodeURIComponent(selectedMonth)}`),
        canReadGuru
          ? apiFetch<SheetGuru[]>('/api/guru')
          : apiFetch<
              Array<{
                NIP: string;
                Nama_Guru: string;
                Role_Guru: SheetGuru['Role_Guru'];
                Kelas_Wali: string;
                TTD_Mode?: SignatureMode;
                TTD_Image_URL?: string;
              }>
            >('/api/guru/signatures').then((rows) =>
              rows.map((r) => ({
                ...r,
                Mata_Pelajaran: '',
                No_HP_Guru: '',
              }))
            ),
      ]);
      setSiswaList(siswaData);
      setPresensiList(presensiData);
      setGuruList(guruData);
      if (roleMode === 'Walas' && guru?.Kelas_Wali) {
        setSelectedKelas(guru.Kelas_Wali);
      }
    } catch {
      // ignore error in partial offline mode
    } finally {
      setLoading(false);
    }
  }, [apiFetch, roleMode, guru, selectedMonth]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!feedback) return;
    const t = setTimeout(() => setFeedback(null), 5000);
    return () => clearTimeout(t);
  }, [feedback]);

  const classOptions = useMemo(() => {
    const set = new Set<string>(siswaList.map((s) => s.Kelas).filter(Boolean));
    return Array.from(set).sort();
  }, [siswaList]);



  const filteredSiswa = useMemo(() => {
    return siswaList.filter((s) => {
      if (selectedKelas !== 'ALL' && s.Kelas !== selectedKelas) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        if (!s.Nama.toLowerCase().includes(q) && !s.NISN.includes(q) && !s.Kelas.toLowerCase().includes(q)) {
          return false;
        }
      }
      return true;
    });
  }, [siswaList, selectedKelas, searchQuery]);

  const filteredPresensi = useMemo(() => {
    const allowedNisn = new Set(filteredSiswa.map((s) => s.NISN));
    const filtered = presensiList.filter((p) => {
      if ((siswaList.length > 0 || searchQuery.trim()) && !allowedNisn.has(p.NISN)) return false;
      if (selectedKelas !== 'ALL' && p.Kelas !== selectedKelas) return false;
      if (selectedStatus === 'IZIN_SAKIT') {
        if (p.Status !== 'Izin' && p.Status !== 'Sakit') return false;
      } else if (selectedStatus !== 'ALL' && p.Status !== selectedStatus) {
        return false;
      }
      return true;
    });
    const dir = harianSortDir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      const av = String(a[harianSortBy] || '');
      const bv = String(b[harianSortBy] || '');
      return av.localeCompare(bv, 'id') * dir;
    });
  }, [presensiList, filteredSiswa, siswaList.length, searchQuery, selectedKelas, selectedStatus, harianSortBy, harianSortDir]);

  const rekapRows = useMemo(() => {
    const rows = buildRekapRows(filteredSiswa, filteredPresensi);
    const dir = rekapSortDir === 'asc' ? 1 : -1;
    return [...rows].sort((a, b) => {
      if (rekapSortBy === 'hadir' || rekapSortBy === 'terlambat' || rekapSortBy === 'alpa' || rekapSortBy === 'persentase') {
        return (a[rekapSortBy] - b[rekapSortBy]) * dir;
      }
      return String(a[rekapSortBy] || '').localeCompare(String(b[rekapSortBy] || ''), 'id') * dir;
    });
  }, [filteredSiswa, filteredPresensi, rekapSortBy, rekapSortDir]);

  useEffect(() => {
    setRekapPage(1);
    setHarianPage(1);
  }, [selectedMonth, selectedKelas, selectedStatus, searchQuery]);

  const rekapTotalPages = Math.max(1, Math.ceil(rekapRows.length / rekapPageSize));
  const safeRekapPage = Math.min(rekapPage, rekapTotalPages);
  const paginatedRekapRows = rekapRows.slice(
    (safeRekapPage - 1) * rekapPageSize,
    safeRekapPage * rekapPageSize
  );

  const harianTotalPages = Math.max(1, Math.ceil(filteredPresensi.length / harianPageSize));
  const safeHarianPage = Math.min(harianPage, harianTotalPages);
  const paginatedPresensi = filteredPresensi.slice(
    (safeHarianPage - 1) * harianPageSize,
    safeHarianPage * harianPageSize
  );

  const summaryStats = useMemo(() => {
    const totalSiswa = filteredSiswa.length;
    const hadir = filteredPresensi.filter((p) => p.Status === 'Hadir').length;
    const terlambat = filteredPresensi.filter((p) => p.Status === 'Terlambat').length;
    const izinSakit = filteredPresensi.filter((p) => p.Status === 'Izin' || p.Status === 'Sakit').length;
    const alpa = filteredPresensi.filter((p) => p.Status === 'Alpa').length;
    const totalLog = hadir + terlambat + izinSakit + alpa;
    const pct = totalLog > 0 ? Math.round(((hadir + terlambat) / totalLog) * 100) : 100;
    return { totalSiswa, hadir, terlambat, izinSakit, alpa, pct };
  }, [filteredSiswa, filteredPresensi]);

  const isAllKelas = selectedKelas === 'ALL';

  const resolvedWalas = useMemo(() => {
    if (isAllKelas) {
      return {
        nama: '',
        nip: '',
        kelasLabel: 'Semua Kelas',
        ttdMode: 'barcode' as SignatureMode,
        ttdImage: '',
      };
    }
    const targetKelas = selectedKelas;
    const match =
      guruList.find((g) => g.Role_Guru === 'Walas' && g.Kelas_Wali === targetKelas) ||
      (roleMode === 'Walas' && guru?.Kelas_Wali === targetKelas ? guru : undefined);
    const ttdMode: SignatureMode =
      match?.TTD_Mode === 'image' && match?.TTD_Image_URL ? 'image' : 'barcode';
    return {
      nama: match?.Nama_Guru || (roleMode === 'Walas' ? user?.Nama_Lengkap : '') || 'Wali Kelas',
      nip: match?.NIP || '',
      kelasLabel: selectedKelas,
      ttdMode,
      ttdImage: match?.TTD_Image_URL || '',
    };
  }, [isAllKelas, selectedKelas, guru, guruList, roleMode, user]);

  // Generate QR Barcode previews for officials (2 for Semua Kelas, 3 for Per Kelas)
  useEffect(() => {
    if (!settings) return;
    let active = true;
    const stamp = wibTodayISO();
    const kepsekName = settings.Nama_Kepsek || 'Kepala Sekolah';
    const kepsekNip = settings.NIP_Kepsek || '';
    const wksName = settings.Nama_WKS || 'Wakil Kepala Sekolah';
    const wksNip = settings.NIP_WKS || '';

    void Promise.all([
      QRCode.toDataURL(`STAR-TTD|KEPSEK|${kepsekName}|NIP:${kepsekNip || '-'}|${resolvedWalas.kelasLabel}|${selectedMonth}|${stamp}`, { width: 120, margin: 1 }),
      QRCode.toDataURL(`STAR-TTD|WKS|${wksName}|NIP:${wksNip || '-'}|${resolvedWalas.kelasLabel}|${selectedMonth}|${stamp}`, { width: 120, margin: 1 }),
      !isAllKelas
        ? QRCode.toDataURL(`STAR-TTD|WALAS|${resolvedWalas.nama}|NIP:${resolvedWalas.nip || '-'}|${resolvedWalas.kelasLabel}|${selectedMonth}|${stamp}`, { width: 120, margin: 1 })
        : Promise.resolve(''),
    ]).then(([kepsek, wks, walas]) => {
      if (active) setQrSignatures({ kepsek, wks, walas });
    });

    return () => {
      active = false;
    };
  }, [settings, resolvedWalas, selectedMonth, isAllKelas]);

  const handleDownloadExcel = async () => {
    if (!settings) {
      setFeedback({ type: 'err', text: 'Pengaturan sekolah belum dimuat.' });
      return;
    }
    try {
      await runBlockingTask(
        'Membuat Laporan Excel (.xlsx)...',
        () => {
          const file = exportRekapExcel({
            setting: settings,
            kelas: resolvedWalas.kelasLabel,
            bulanLabel: selectedMonth,
            waliKelasNama: isAllKelas ? '' : resolvedWalas.nama,
            rows: rekapRows,
          });
          setFeedback({ type: 'ok', text: `File Excel ${file} berhasil diunduh.` });
        },
        `Menyiapkan rekapitulasi presensi Excel untuk ${resolvedWalas.kelasLabel} (${selectedMonth}).`
      );
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal membuat file Excel laporan.',
      });
    }
  };

  const handleDownloadPDF = async () => {
    if (!settings) {
      setFeedback({ type: 'err', text: 'Pengaturan sekolah belum dimuat.' });
      return;
    }
    try {
      await runBlockingTask(
        isAllKelas
          ? 'Membuat Laporan Resmi PDF (Kepsek & WKS)...'
          : 'Membuat Laporan Resmi PDF + TTD Wali Kelas...',
        async () => {
          const file = await exportRekapPDF({
            setting: settings,
            kelas: resolvedWalas.kelasLabel,
            bulanLabel: selectedMonth,
            waliKelasNama: isAllKelas ? '' : resolvedWalas.nama,
            waliKelasNip: isAllKelas ? '' : resolvedWalas.nip,
            waliKelasTTDMode: isAllKelas ? undefined : resolvedWalas.ttdMode,
            waliKelasTTDImage: isAllKelas ? undefined : resolvedWalas.ttdImage,
            rows: rekapRows,
          });
          setFeedback({
            type: 'ok',
            text: isAllKelas
              ? `Laporan PDF resmi (${file}) untuk Semua Kelas berhasil diunduh (TTD Kepsek & WKS).`
              : `Laporan PDF resmi (${file}) dengan TTD Wali Kelas ${resolvedWalas.kelasLabel} berhasil diunduh.`,
          });
        },
        `Menyusun dokumen PDF resmi dan tanda tangan untuk ${resolvedWalas.kelasLabel}.`
      );
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal membuat laporan PDF.',
      });
    }
  };

  const handleSaveEditKehadiran = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setEditBusy(true);
    try {
      const res = await apiFetch<{ presensi: SheetPresensi; message: string }>(
        `/api/presensi/${encodeURIComponent(editTarget.ID)}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            Status: editTarget.Status,
            Jam_Masuk: editTarget.Jam_Masuk,
            Jam_Pulang: editTarget.Jam_Pulang,
            Metode: editTarget.Metode,
            Alasan_Terlambat:
              editTarget.Status === 'Terlambat' ? editTarget.Alasan_Terlambat || '' : '',
          }),
        }
      );
      setPresensiList((prev) => prev.map((p) => (p.ID === res.presensi.ID ? res.presensi : p)));
      setFeedback({ type: 'ok', text: res.message });
      setEditTarget(null);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal memperbarui data kehadiran.',
      });
    } finally {
      setEditBusy(false);
    }
  };

  const canExport = roleMode === 'Admin' || hasPermission('export_reports');

  return (
    <div className="space-y-6">
      {/* Header & Filter Bar */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xs space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <FileText className="h-5 w-5 text-[#1E3A8A] dark:text-[#D4AF37]" />
                <span>Laporan Presensi &amp; Rekapitulasi Resmi</span>
              </h2>
              <span className="rounded-lg bg-[#1E3A8A]/10 dark:bg-[#D4AF37]/15 px-2.5 py-0.5 text-[11px] font-bold text-[#1E3A8A] dark:text-[#D4AF37]">
                TP {settings?.Tahun_Ajaran || '2025/2026'} &middot; Semester {settings?.Semester || 'Gasal'}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Filter periode bulanan, kelas, atau status kehadiran, muat ulang data, koreksi status kehadiran (Edit &amp; Dicatat_Oleh), serta unduh laporan resmi dengan logo sekolah &amp; TTD digital/gambar sesuai lingkup kelas.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadData()}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 transition whitespace-nowrap"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Muat Ulang</span>
            </button>
            {canExport && (
              <>
                <button
                  type="button"
                  onClick={handleDownloadExcel}
                  disabled={rekapRows.length === 0}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50 transition whitespace-nowrap"
                >
                  <FileSpreadsheet className="h-4 w-4" />
                  <span>Export Excel</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleDownloadPDF()}
                  disabled={rekapRows.length === 0}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#1E3A8A] px-4 py-2 text-xs font-bold text-white hover:bg-[#172e6e] disabled:opacity-50 transition whitespace-nowrap"
                >
                  <Download className="h-4 w-4 text-[#D4AF37]" />
                  <span>{isAllKelas ? 'Export PDF Resmi (2 TTD)' : 'Export PDF + 3 TTD'}</span>
                </button>
              </>
            )}
          </div>
        </div>

        {feedback && (
          <div
            className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs font-semibold ${
              feedback.type === 'ok'
                ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200'
                : 'border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200'
            }`}
          >
            <span>{feedback.text}</span>
            <button type="button" onClick={() => setFeedback(null)} className="underline shrink-0">
              Tutup
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Periode Bulan
            </label>
            <div className="relative">
              <CalendarRange className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="month"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 py-2 pl-9 pr-3 text-xs font-semibold text-slate-900 dark:text-white"
              />
            </div>
          </div>

          {roleMode !== 'Siswa' && roleMode !== 'Ortu' && (
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Kelas / Rombel
              </label>
              <select
                value={selectedKelas}
                disabled={roleMode === 'Walas' && Boolean(guru?.Kelas_Wali)}
                onChange={(e) => setSelectedKelas(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white disabled:opacity-70"
              >
                <option value="ALL">Semua Kelas ({classOptions.length})</option>
                {classOptions.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Status Kehadiran
            </label>
            <select
              value={selectedStatus}
              onChange={(e) => setSelectedStatus(e.target.value)}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white"
            >
              <option value="ALL">Semua Status</option>
              <option value="Hadir">Hadir</option>
              <option value="Terlambat">Terlambat</option>
              <option value="Izin">Izin</option>
              <option value="Sakit">Sakit</option>
              <option value="IZIN_SAKIT">Izin &amp; Sakit</option>
              <option value="Alpa">Alpa</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Cari Nama / NISN
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Ketik nama atau NISN..."
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 py-2 pl-9 pr-3 text-xs text-slate-900 dark:text-white"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Interactive Colorful Summary Metric Cards (Click to Filter Status) */}
      <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <button
          type="button"
          onClick={() => setSelectedStatus('ALL')}
          className={`text-left rounded-2xl p-4 transition border ${
            selectedStatus === 'ALL'
              ? 'border-blue-500 ring-2 ring-blue-500/30 bg-gradient-to-br from-blue-600 to-indigo-700 text-white'
              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-blue-300'
          }`}
        >
          <div className="flex items-center justify-between text-xs font-semibold opacity-90">
            <span>Total Siswa</span>
            <Users className="h-4 w-4" />
          </div>
          <p className="mt-2 text-2xl font-extrabold tabular-nums">{summaryStats.totalSiswa}</p>
        </button>

        <div className="rounded-2xl border border-indigo-200 dark:border-indigo-900 bg-gradient-to-br from-indigo-50 to-blue-50 dark:from-indigo-950/60 dark:to-slate-900 p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-indigo-700 dark:text-indigo-300">
            <span>Rasio Hadir</span>
            <ShieldCheck className="h-4 w-4" />
          </div>
          <p className="mt-2 text-2xl font-extrabold text-indigo-900 dark:text-white tabular-nums">
            {summaryStats.pct}%
          </p>
        </div>

        <button
          type="button"
          onClick={() => setSelectedStatus(selectedStatus === 'Hadir' ? 'ALL' : 'Hadir')}
          className={`text-left rounded-2xl p-4 transition border ${
            selectedStatus === 'Hadir'
              ? 'border-emerald-500 ring-2 ring-emerald-500/30 bg-emerald-600 text-white'
              : 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-100 hover:border-emerald-400'
          }`}
        >
          <div className="flex items-center justify-between text-xs font-semibold">
            <span>Hadir</span>
            <CheckCircle2 className="h-4 w-4" />
          </div>
          <p className="mt-2 text-2xl font-extrabold tabular-nums">{summaryStats.hadir}</p>
        </button>

        <button
          type="button"
          onClick={() => setSelectedStatus(selectedStatus === 'Terlambat' ? 'ALL' : 'Terlambat')}
          className={`text-left rounded-2xl p-4 transition border ${
            selectedStatus === 'Terlambat'
              ? 'border-amber-500 ring-2 ring-amber-500/30 bg-amber-500 text-white'
              : 'border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-100 hover:border-amber-400'
          }`}
        >
          <div className="flex items-center justify-between text-xs font-semibold">
            <span>Terlambat</span>
            <Clock className="h-4 w-4" />
          </div>
          <p className="mt-2 text-2xl font-extrabold tabular-nums">{summaryStats.terlambat}</p>
        </button>

        <button
          type="button"
          onClick={() => setSelectedStatus(selectedStatus === 'IZIN_SAKIT' ? 'ALL' : 'IZIN_SAKIT')}
          className={`text-left rounded-2xl p-4 transition border ${
            selectedStatus === 'IZIN_SAKIT'
              ? 'border-sky-500 ring-2 ring-sky-500/30 bg-sky-600 text-white'
              : 'border-sky-200 dark:border-sky-900/60 bg-sky-50 dark:bg-sky-950/30 text-sky-900 dark:text-sky-100 hover:border-sky-400'
          }`}
        >
          <div className="flex items-center justify-between text-xs font-semibold">
            <span>Izin / Sakit</span>
            <Filter className="h-4 w-4" />
          </div>
          <p className="mt-2 text-2xl font-extrabold tabular-nums">{summaryStats.izinSakit}</p>
        </button>

        <button
          type="button"
          onClick={() => setSelectedStatus(selectedStatus === 'Alpa' ? 'ALL' : 'Alpa')}
          className={`text-left rounded-2xl p-4 transition border ${
            selectedStatus === 'Alpa'
              ? 'border-rose-500 ring-2 ring-rose-500/30 bg-rose-600 text-white'
              : 'border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 text-rose-900 dark:text-rose-100 hover:border-rose-400'
          }`}
        >
          <div className="flex items-center justify-between text-xs font-semibold">
            <span>Alpa</span>
            <AlertTriangle className="h-4 w-4" />
          </div>
          <p className="mt-2 text-2xl font-extrabold tabular-nums">{summaryStats.alpa}</p>
        </button>
      </section>

      {/* Tab Mode Switch & Data Table */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
            <button
              type="button"
              onClick={() => setViewMode('rekap')}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${
                viewMode === 'rekap'
                  ? 'bg-[#1E3A8A] text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
              }`}
            >
              Rekap Per Siswa ({rekapRows.length})
            </button>
            <button
              type="button"
              onClick={() => setViewMode('harian')}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${
                viewMode === 'harian'
                  ? 'bg-[#1E3A8A] text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
              }`}
            >
              Log Presensi Harian ({filteredPresensi.length})
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {viewMode === 'rekap' ? (
              <>
                <select
                  value={rekapSortBy}
                  onChange={(e) => setRekapSortBy(e.target.value as typeof rekapSortBy)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-700 dark:text-slate-200"
                >
                  <option value="nama">Urut: Nama</option>
                  <option value="nisn">Urut: NISN</option>
                  <option value="kelas">Urut: Kelas</option>
                  <option value="hadir">Urut: Hadir</option>
                  <option value="terlambat">Urut: Terlambat</option>
                  <option value="alpa">Urut: Alpa</option>
                  <option value="persentase">Urut: % Hadir</option>
                </select>
                <button
                  type="button"
                  onClick={() => setRekapSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <ArrowUpDown className="h-3.5 w-3.5" />
                  <span>{rekapSortDir === 'asc' ? 'A-Z / Naik' : 'Z-A / Turun'}</span>
                </button>
              </>
            ) : (
              <>
                <select
                  value={harianSortBy}
                  onChange={(e) => setHarianSortBy(e.target.value as typeof harianSortBy)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-700 dark:text-slate-200"
                >
                  <option value="Tanggal">Urut: Tanggal</option>
                  <option value="Nama">Urut: Nama</option>
                  <option value="Kelas">Urut: Kelas</option>
                  <option value="Status">Urut: Status</option>
                </select>
                <button
                  type="button"
                  onClick={() => setHarianSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <ArrowUpDown className="h-3.5 w-3.5" />
                  <span>{harianSortDir === 'asc' ? 'Naik' : 'Terbaru'}</span>
                </button>
              </>
            )}

            {(selectedStatus !== 'ALL' || searchQuery.trim() !== '' || (selectedKelas !== 'ALL' && !(roleMode === 'Walas' && guru?.Kelas_Wali))) && (
              <button
                type="button"
                onClick={() => {
                  setSelectedStatus('ALL');
                  setSearchQuery('');
                  if (!(roleMode === 'Walas' && guru?.Kelas_Wali)) {
                    setSelectedKelas('ALL');
                  }
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-blue-200 dark:border-amber-700 px-2.5 py-1.5 text-xs font-semibold text-[#1E3A8A] dark:text-[#D4AF37] hover:bg-blue-50 dark:hover:bg-slate-800"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Reset Filter</span>
              </button>
            )}
          </div>
        </div>

        {selectedStatus !== 'ALL' && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/30 px-3.5 py-2 text-xs text-blue-900 dark:text-blue-200">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Filter className="h-3.5 w-3.5 text-[#1E3A8A] dark:text-[#D4AF37]" />
              <span>
                Filter status aktif:{' '}
                <strong>{selectedStatus === 'IZIN_SAKIT' ? 'Izin & Sakit' : selectedStatus}</strong> — menampilkan data
                presensi sesuai status terpilih.
              </span>
            </span>
            <button
              type="button"
              onClick={() => setSelectedStatus('ALL')}
              className="font-bold text-[#1E3A8A] dark:text-[#D4AF37] hover:underline whitespace-nowrap"
            >
              Tampilkan Semua Status
            </button>
          </div>
        )}

        {loading ? (
          <p className="py-8 text-center text-xs text-slate-500">Memuat data laporan presensi...</p>
        ) : viewMode === 'rekap' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 pr-3">No</th>
                  <th className="py-2.5 pr-3">NISN</th>
                  <th className="py-2.5 pr-3">Nama Siswa</th>
                  <th className="py-2.5 pr-3">Kelas</th>
                  <th className="py-2.5 pr-3 text-right">Hadir</th>
                  <th className="py-2.5 pr-3 text-right">Terlambat</th>
                  <th className="py-2.5 pr-3 text-right">Izin</th>
                  <th className="py-2.5 pr-3 text-right">Sakit</th>
                  <th className="py-2.5 pr-3 text-right">Alpa</th>
                  <th className="py-2.5 text-right">% Hadir</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {rekapRows.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="py-8 text-center text-slate-500">
                      Belum ada data siswa yang sesuai filter.
                    </td>
                  </tr>
                ) : (
                  paginatedRekapRows.map((row, idx) => (
                    <tr key={`${row.nisn}-${idx}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                      <td className="py-2.5 pr-3 tabular-nums text-slate-500">
                        {(safeRekapPage - 1) * rekapPageSize + idx + 1}
                      </td>
                      <td className="py-2.5 pr-3 font-mono tabular-nums">{row.nisn}</td>
                      <td className="py-2.5 pr-3 font-semibold text-slate-900 dark:text-white">{row.nama}</td>
                      <td className="py-2.5 pr-3">{row.kelas}</td>
                      <td className="py-2.5 pr-3 text-right font-semibold text-emerald-600 tabular-nums">{row.hadir}</td>
                      <td className="py-2.5 pr-3 text-right font-semibold text-amber-600 tabular-nums">{row.terlambat}</td>
                      <td className="py-2.5 pr-3 text-right font-semibold text-sky-600 tabular-nums">{row.izin}</td>
                      <td className="py-2.5 pr-3 text-right font-semibold text-indigo-600 tabular-nums">{row.sakit}</td>
                      <td className="py-2.5 pr-3 text-right font-semibold text-rose-600 tabular-nums">{row.alpa}</td>
                      <td className="py-2.5 text-right font-extrabold tabular-nums">{row.persentase}%</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
            <TablePagination
              currentPage={safeRekapPage}
              totalPages={rekapTotalPages}
              pageSize={rekapPageSize}
              totalItems={rekapRows.length}
              onPageChange={setRekapPage}
              onPageSizeChange={setRekapPageSize}
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 pr-3">Tanggal</th>
                  <th className="py-2.5 pr-3">NISN</th>
                  <th className="py-2.5 pr-3">Nama Siswa</th>
                  <th className="py-2.5 pr-3">Kelas</th>
                  <th className="py-2.5 pr-3">Masuk</th>
                  <th className="py-2.5 pr-3">Pulang</th>
                  <th className="py-2.5 pr-3">Status</th>
                  <th className="py-2.5 pr-3">Metode</th>
                  {canEditKehadiran && <th className="py-2.5 text-right">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredPresensi.length === 0 ? (
                  <tr>
                    <td colSpan={canEditKehadiran ? 9 : 8} className="py-8 text-center text-slate-500">
                      Belum ada catatan presensi pada periode ini.
                    </td>
                  </tr>
                ) : (
                  paginatedPresensi.map((p, idx) => (
                    <tr key={`${p.ID}-${idx}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                      <td className="py-2.5 pr-3 font-mono tabular-nums">{p.Tanggal}</td>
                      <td className="py-2.5 pr-3 font-mono tabular-nums">{p.NISN}</td>
                      <td className="py-2.5 pr-3 font-semibold text-slate-900 dark:text-white">{p.Nama}</td>
                      <td className="py-2.5 pr-3">{p.Kelas}</td>
                      <td className="py-2.5 pr-3 font-mono tabular-nums">{p.Jam_Masuk}</td>
                      <td className="py-2.5 pr-3 font-mono tabular-nums">{p.Jam_Pulang || '-'}</td>
                      <td className="py-2.5 pr-3 font-semibold">
                        <div>{p.Status}</div>
                        {p.Alasan_Terlambat && (
                          <div className="mt-0.5 text-[10px] font-normal text-amber-700 dark:text-amber-300">
                            Alasan: {p.Alasan_Terlambat}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 pr-3 text-slate-500">
                        <div>{p.Metode}</div>
                        {p.Mata_Pelajaran && (
                          <div className="text-[10px] text-indigo-600 dark:text-amber-300">
                            Mapel: {p.Mata_Pelajaran}
                          </div>
                        )}
                        {p.Dicatat_Oleh && (
                          <div className="text-[10px] text-slate-500 dark:text-slate-400">
                            Dicatat: {p.Dicatat_Oleh}
                          </div>
                        )}
                      </td>
                      {canEditKehadiran && (
                        <td className="py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              setEditTarget({
                                ID: p.ID,
                                Nama: p.Nama,
                                Kelas: p.Kelas,
                                Tanggal: p.Tanggal,
                                Status: p.Status,
                                Jam_Masuk: p.Jam_Masuk || '-',
                                Jam_Pulang: p.Jam_Pulang || '',
                                Metode: p.Metode || '',
                                Alasan_Terlambat: p.Alasan_Terlambat || '',
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-[11px] font-semibold text-[#1E3A8A] dark:text-[#D4AF37] hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                          >
                            <Edit3 className="h-3 w-3" />
                            <span>Edit</span>
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
            <TablePagination
              currentPage={safeHarianPage}
              totalPages={harianTotalPages}
              pageSize={harianPageSize}
              totalItems={filteredPresensi.length}
              onPageChange={setHarianPage}
              onPageSizeChange={setHarianPageSize}
            />
          </div>
        )}
      </section>

      {/* Official TTD Verification Block Preview (2 officials for Semua Kelas, 3 for Per Kelas) */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <QrCode className="h-5 w-5 text-[#1E3A8A] dark:text-[#D4AF37]" />
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {isAllKelas
                  ? 'Pratinjau Pengesahan TTD Resmi (Cetak Semua Kelas)'
                  : `Pratinjau Pengesahan 3 TTD Resmi (${resolvedWalas.kelasLabel})`}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {isAllKelas
                  ? 'Untuk cetak Semua Kelas, pengesahan menampilkan Kepala Sekolah dan Wakil Kepala Sekolah (tanpa Wali Kelas).'
                  : `Kepala Sekolah, Wakil Kepala Sekolah, dan Wali Kelas (${resolvedWalas.kelasLabel}) sesuai pengaturan tanda tangan di halaman Guru.`}
              </p>
            </div>
          </div>
          <span
            className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${
              settings?.TTD_Barcode_Aktif !== false
                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            {settings?.TTD_Barcode_Aktif !== false ? 'TTD Digital Aktif' : 'TTD Manual'}
          </span>
        </div>

        <div className={`grid grid-cols-1 gap-4 ${isAllKelas ? 'md:grid-cols-2' : 'md:grid-cols-3'}`}>
          {[
            {
              jabatan: 'Kepala Sekolah',
              nama: settings?.Nama_Kepsek || 'Kepala Sekolah',
              nip: settings?.NIP_Kepsek || '',
              mode:
                settings?.TTD_Kepsek_Mode === 'image' && settings?.TTD_Kepsek_Image_URL
                  ? ('image' as SignatureMode)
                  : ('barcode' as SignatureMode),
              imageUrl: settings?.TTD_Kepsek_Image_URL || '',
              qr: qrSignatures.kepsek,
              accent: 'from-blue-50 to-slate-50 dark:from-blue-950/40 dark:to-slate-800/60 border-blue-200 dark:border-blue-900',
            },
            {
              jabatan: 'Wakil Kepala Sekolah',
              nama: settings?.Nama_WKS || 'Wakil Kepala Sekolah',
              nip: settings?.NIP_WKS || '',
              mode:
                settings?.TTD_WKS_Mode === 'image' && settings?.TTD_WKS_Image_URL
                  ? ('image' as SignatureMode)
                  : ('barcode' as SignatureMode),
              imageUrl: settings?.TTD_WKS_Image_URL || '',
              qr: qrSignatures.wks,
              accent: 'from-amber-50 to-slate-50 dark:from-amber-950/30 dark:to-slate-800/60 border-amber-200 dark:border-amber-900',
            },
            ...(!isAllKelas
              ? [
                  {
                    jabatan: `Wali Kelas (${resolvedWalas.kelasLabel})`,
                    nama: resolvedWalas.nama,
                    nip: resolvedWalas.nip,
                    mode: resolvedWalas.ttdMode,
                    imageUrl: resolvedWalas.ttdImage,
                    qr: qrSignatures.walas,
                    accent:
                      'from-emerald-50 to-slate-50 dark:from-emerald-950/30 dark:to-slate-800/60 border-emerald-200 dark:border-emerald-900',
                  },
                ]
              : []),
          ].map((sig) => (
            <div
              key={sig.jabatan}
              className={`rounded-2xl border bg-gradient-to-b p-4 text-center flex flex-col items-center justify-between gap-2 ${sig.accent}`}
            >
              <p className="text-xs font-extrabold text-[#1E3A8A] dark:text-[#D4AF37]">{sig.jabatan}</p>
              {sig.mode === 'image' && sig.imageUrl ? (
                <div className="rounded-xl bg-white p-2 shadow-xs border border-slate-200 flex h-28 w-44 items-center justify-center">
                  <img src={sig.imageUrl} alt={`TTD ${sig.jabatan}`} className="max-h-24 max-w-full object-contain" />
                </div>
              ) : settings?.TTD_Barcode_Aktif !== false && sig.qr ? (
                <div className="rounded-xl bg-white p-2 shadow-xs border border-slate-200">
                  <img src={sig.qr} alt={`QR TTD ${sig.jabatan}`} className="h-24 w-24 object-contain" />
                </div>
              ) : (
                <div className="h-24 flex items-center justify-center text-[11px] text-slate-400 italic">
                  (Ruang Tanda Tangan Basah)
                </div>
              )}
              <div>
                <p className="text-xs font-bold text-slate-900 dark:text-white">{sig.nama}</p>
                {sig.nip && sig.nip !== '-' && (
                  <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">NIP. {sig.nip}</p>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>

      {editTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleSaveEditKehadiran}
            className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between bg-[#11295B] px-5 py-3.5 text-white">
              <div>
                <h3 className="text-sm font-bold">Edit Data Kehadiran Siswa</h3>
                <p className="text-[11px] text-[#FCD34D]">
                  {editTarget.Nama} ({editTarget.Kelas}) · {editTarget.Tanggal}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="rounded-lg p-1 text-slate-300 hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Status Kehadiran
                </label>
                <select
                  value={editTarget.Status}
                  onChange={(e) =>
                    setEditTarget({ ...editTarget, Status: e.target.value as AttendanceStatus })
                  }
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-slate-900 dark:text-white"
                >
                  <option value="Hadir">Hadir</option>
                  <option value="Terlambat">Terlambat</option>
                  <option value="Izin">Izin</option>
                  <option value="Sakit">Sakit</option>
                  <option value="Alpa">Alpa</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Jam Masuk (HH:MM / -)
                  </label>
                  <input
                    value={editTarget.Jam_Masuk}
                    onChange={(e) => setEditTarget({ ...editTarget, Jam_Masuk: e.target.value })}
                    placeholder="06:55"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 font-mono text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Jam Pulang (HH:MM / -)
                  </label>
                  <input
                    value={editTarget.Jam_Pulang}
                    onChange={(e) => setEditTarget({ ...editTarget, Jam_Pulang: e.target.value })}
                    placeholder="15:00"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 font-mono text-slate-900 dark:text-white"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Keterangan / Metode
                </label>
                <input
                  value={editTarget.Metode}
                  onChange={(e) => setEditTarget({ ...editTarget, Metode: e.target.value })}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-slate-900 dark:text-white"
                />
              </div>
              {editTarget.Status === 'Terlambat' && (
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Alasan Keterlambatan
                  </label>
                  <input
                    value={editTarget.Alasan_Terlambat || ''}
                    onChange={(e) =>
                      setEditTarget({ ...editTarget, Alasan_Terlambat: e.target.value })
                    }
                    placeholder="Contoh: Macet, hujan, kendala transportasi..."
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-slate-900 dark:text-white"
                  />
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditTarget(null)}
                  className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={editBusy}
                  className="rounded-xl bg-[#1E3A8A] px-4 py-2 font-bold text-white hover:bg-[#172e6e] disabled:opacity-50"
                >
                  {editBusy ? 'Menyimpan...' : 'Simpan Perubahan'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
