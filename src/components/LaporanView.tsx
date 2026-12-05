import React, { useCallback, useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  CalendarRange,
  CheckCircle2,
  Clock,
  Download,
  Edit3,
  FileSpreadsheet,
  FileText,
  Filter,
  QrCode,
  Search,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { buildRekapRows, exportRekapExcel, exportRekapPDF } from '../lib/export-utils';
import type { AttendanceStatus, SheetGuru, SheetPresensi, SheetSiswa, UserRole } from '../types/star';

interface LaporanViewProps {
  roleMode: UserRole;
}

export const LaporanView: React.FC<LaporanViewProps> = ({ roleMode }) => {
  const { user, guru, settings, apiFetch, hasPermission } = useAuth();
  const [siswaList, setSiswaList] = useState<SheetSiswa[]>([]);
  const [guruList, setGuruList] = useState<SheetGuru[]>([]);
  const [presensiList, setPresensiList] = useState<SheetPresensi[]>([]);
  const [loading, setLoading] = useState(true);

  const [selectedMonth, setSelectedMonth] = useState<string>(new Date().toISOString().slice(0, 7));
  const [selectedKelas, setSelectedKelas] = useState<string>('ALL');
  const [selectedStatus, setSelectedStatus] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [viewMode, setViewMode] = useState<'rekap' | 'harian'>('rekap');
  const [feedback, setFeedback] = useState('');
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
        canReadGuru ? apiFetch<SheetGuru[]>('/api/guru') : Promise.resolve([]),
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
    return presensiList.filter((p) => {
      if ((siswaList.length > 0 || searchQuery.trim()) && !allowedNisn.has(p.NISN)) return false;
      if (selectedKelas !== 'ALL' && p.Kelas !== selectedKelas) return false;
      if (selectedStatus === 'IZIN_SAKIT') {
        if (p.Status !== 'Izin' && p.Status !== 'Sakit') return false;
      } else if (selectedStatus !== 'ALL' && p.Status !== selectedStatus) {
        return false;
      }
      return true;
    });
  }, [presensiList, filteredSiswa, siswaList.length, searchQuery, selectedKelas, selectedStatus]);

  const rekapRows = useMemo(
    () => buildRekapRows(filteredSiswa, filteredPresensi),
    [filteredSiswa, filteredPresensi]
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

  const resolvedWalas = useMemo(() => {
    const targetKelas = selectedKelas !== 'ALL' ? selectedKelas : guru?.Kelas_Wali || '';
    const match = targetKelas
      ? guruList.find((g) => g.Role_Guru === 'Walas' && g.Kelas_Wali === targetKelas)
      : undefined;
    return {
      nama: match?.Nama_Guru || (roleMode === 'Walas' ? user?.Nama_Lengkap : '') || 'Wali Kelas',
      nip: match?.NIP || '',
      kelasLabel: selectedKelas === 'ALL' ? 'Semua Kelas' : selectedKelas,
    };
  }, [selectedKelas, guru, guruList, roleMode, user]);

  // Generate QR Barcode previews for the 3 officials
  useEffect(() => {
    if (!settings) return;
    let active = true;
    const stamp = new Date().toISOString().slice(0, 10);
    const kepsekName = settings.Nama_Kepsek || 'Kepala Sekolah';
    const kepsekNip = settings.NIP_Kepsek || '';
    const wksName = settings.Nama_WKS || 'Wakil Kepala Sekolah';
    const wksNip = settings.NIP_WKS || '';

    void Promise.all([
      QRCode.toDataURL(`STAR-TTD|KEPSEK|${kepsekName}|NIP:${kepsekNip || '-'}|${resolvedWalas.kelasLabel}|${selectedMonth}|${stamp}`, { width: 120, margin: 1 }),
      QRCode.toDataURL(`STAR-TTD|WKS|${wksName}|NIP:${wksNip || '-'}|${resolvedWalas.kelasLabel}|${selectedMonth}|${stamp}`, { width: 120, margin: 1 }),
      QRCode.toDataURL(`STAR-TTD|WALAS|${resolvedWalas.nama}|NIP:${resolvedWalas.nip || '-'}|${resolvedWalas.kelasLabel}|${selectedMonth}|${stamp}`, { width: 120, margin: 1 }),
    ]).then(([kepsek, wks, walas]) => {
      if (active) setQrSignatures({ kepsek, wks, walas });
    });

    return () => {
      active = false;
    };
  }, [settings, resolvedWalas, selectedMonth]);

  const handleDownloadExcel = () => {
    if (!settings) return;
    const file = exportRekapExcel({
      setting: settings,
      kelas: resolvedWalas.kelasLabel,
      bulanLabel: selectedMonth,
      waliKelasNama: resolvedWalas.nama,
      rows: rekapRows,
    });
    setFeedback(`File Excel ${file} berhasil diunduh.`);
  };

  const handleDownloadPDF = async () => {
    if (!settings) return;
    const file = await exportRekapPDF({
      setting: settings,
      kelas: resolvedWalas.kelasLabel,
      bulanLabel: selectedMonth,
      waliKelasNama: resolvedWalas.nama,
      waliKelasNip: resolvedWalas.nip,
      rows: rekapRows,
    });
    setFeedback(`Laporan PDF resmi (${file}) dengan 3 TTD Barcode berhasil diunduh.`);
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
          }),
        }
      );
      setPresensiList((prev) => prev.map((p) => (p.ID === res.presensi.ID ? res.presensi : p)));
      setFeedback(res.message);
      setEditTarget(null);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Gagal memperbarui data kehadiran.');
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
            <h2 className="text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <FileText className="h-5 w-5 text-[#1E3A8A] dark:text-[#D4AF37]" />
              <span>Laporan Presensi &amp; Rekapitulasi Resmi</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Filter periode bulanan, kelas, atau status kehadiran dan unduh laporan resmi dengan logo sekolah &amp; 3 TTD Barcode.
            </p>
          </div>
          {canExport && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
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
                <span>Export PDF + 3 TTD Barcode</span>
              </button>
            </div>
          )}
        </div>

        {feedback && (
          <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-2.5 text-xs font-semibold text-emerald-800 dark:text-emerald-200">
            {feedback}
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
          {selectedStatus !== 'ALL' && (
            <button
              type="button"
              onClick={() => setSelectedStatus('ALL')}
              className="text-xs font-semibold text-blue-600 dark:text-amber-300 hover:underline"
            >
              Reset Filter Status ({selectedStatus})
            </button>
          )}
        </div>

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
                  rekapRows.map((row, idx) => (
                    <tr key={`${row.nisn}-${idx}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                      <td className="py-2.5 pr-3 tabular-nums text-slate-500">{idx + 1}</td>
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
                  filteredPresensi.slice(0, 120).map((p, idx) => (
                    <tr key={`${p.ID}-${idx}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                      <td className="py-2.5 pr-3 font-mono tabular-nums">{p.Tanggal}</td>
                      <td className="py-2.5 pr-3 font-mono tabular-nums">{p.NISN}</td>
                      <td className="py-2.5 pr-3 font-semibold text-slate-900 dark:text-white">{p.Nama}</td>
                      <td className="py-2.5 pr-3">{p.Kelas}</td>
                      <td className="py-2.5 pr-3 font-mono tabular-nums">{p.Jam_Masuk}</td>
                      <td className="py-2.5 pr-3 font-mono tabular-nums">{p.Jam_Pulang || '-'}</td>
                      <td className="py-2.5 pr-3 font-semibold">{p.Status}</td>
                      <td className="py-2.5 pr-3 text-slate-500">{p.Metode}</td>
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
          </div>
        )}
      </section>

      {/* Official 3 TTD Barcode Verification Block Preview */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <QrCode className="h-5 w-5 text-[#1E3A8A] dark:text-[#D4AF37]" />
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Pratinjau Pengesahan 3 TTD Barcode Resmi (Masuk ke PDF Laporan)
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Kepala Sekolah, Wakil Kepala Sekolah, dan Wali Kelas ({resolvedWalas.kelasLabel}) diverifikasi lewat QR digital.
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
            {settings?.TTD_Barcode_Aktif !== false ? 'TTD Barcode Aktif' : 'TTD Manual'}
          </span>
        </div>

        <div className={`grid grid-cols-1 md:grid-cols-${selectedKelas === 'ALL' ? '2' : '3'} gap-4`}>
          {(selectedKelas === 'ALL'
            ? [
                {
                  jabatan: 'Kepala Sekolah',
                  nama: settings?.Nama_Kepsek || 'Kepala Sekolah',
                  nip: settings?.NIP_Kepsek || '',
                  qr: qrSignatures.kepsek,
                  accent: 'from-blue-50 to-slate-50 dark:from-blue-950/40 dark:to-slate-800/60 border-blue-200 dark:border-blue-900',
                },
                {
                  jabatan: 'Wakil Kepala Sekolah',
                  nama: settings?.Nama_WKS || 'Wakil Kepala Sekolah',
                  nip: settings?.NIP_WKS || '',
                  qr: qrSignatures.wks,
                  accent: 'from-amber-50 to-slate-50 dark:from-amber-950/30 dark:to-slate-800/60 border-amber-200 dark:border-amber-900',
                },
              ]
            : [
                {
                  jabatan: 'Kepala Sekolah',
                  nama: settings?.Nama_Kepsek || 'Kepala Sekolah',
                  nip: settings?.NIP_Kepsek || '',
                  qr: qrSignatures.kepsek,
                  accent: 'from-blue-50 to-slate-50 dark:from-blue-950/40 dark:to-slate-800/60 border-blue-200 dark:border-blue-900',
                },
                {
                  jabatan: 'Wakil Kepala Sekolah',
                  nama: settings?.Nama_WKS || 'Wakil Kepala Sekolah',
                  nip: settings?.NIP_WKS || '',
                  qr: qrSignatures.wks,
                  accent: 'from-amber-50 to-slate-50 dark:from-amber-950/30 dark:to-slate-800/60 border-amber-200 dark:border-amber-900',
                },
                {
                  jabatan: `Wali Kelas (${resolvedWalas.kelasLabel})`,
                  nama: resolvedWalas.nama,
                  nip: resolvedWalas.nip,
                  qr: qrSignatures.walas,
                  accent: 'from-emerald-50 to-slate-50 dark:from-emerald-950/30 dark:to-slate-800/60 border-emerald-200 dark:border-emerald-900',
                },
              ]
          ).map((sig) => (
            <div
              key={sig.jabatan}
              className={`rounded-2xl border bg-gradient-to-b p-4 text-center flex flex-col items-center justify-between gap-2 ${sig.accent}`}
            >
              <p className="text-xs font-extrabold text-[#1E3A8A] dark:text-[#D4AF37]">{sig.jabatan}</p>
              {settings?.TTD_Barcode_Aktif !== false && sig.qr ? (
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
