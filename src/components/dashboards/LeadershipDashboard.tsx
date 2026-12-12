import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Edit3,
  FileDown,
  MessageSquare,
  PenTool,
  QrCode,
  Search,
  ShieldAlert,
  X,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import {
  buildRekapRows,
  exportRekapPDF,
  exportSuratPanggilanPDF,
} from '../../lib/export-utils';
import { sendWhatsAppViaServer } from '../../lib/fonnte';
import { wibMonthISO, wibTodayISO } from '../../lib/wib-date';
import type {
  AttendanceStatus,
  SheetIzin,
  SheetPelanggaran,
  SheetPresensi,
  SheetSettingSekolah,
  SheetSiswa,
  WeeklyChartDay,
} from '../../types/star';
import { AttendanceValidationNotice } from '../ui/AttendanceValidationNotice';
import { SchoolBanner } from '../ui/SchoolBanner';
import { SignatureModal } from '../ui/SignatureBuilder';
import { TablePagination } from '../ui/TablePagination';
import { WeeklyAttendanceChart } from '../ui/WeeklyAttendanceChart';

interface LeadershipDashboardProps {
  activeTab: string;
  roleMode: 'Kepsek' | 'WKS';
  onNavigate?: (tabId: string) => void;
}

export const LeadershipDashboard: React.FC<LeadershipDashboardProps> = ({
  activeTab,
  roleMode,
  onNavigate,
}) => {
  const { apiFetch, token, user, guru, hasPermission, runBlockingTask, refreshMe } = useAuth();
  const [signatureModalOpen, setSignatureModalOpen] = useState(false);
  const [signatureSaving, setSignatureSaving] = useState(false);
  const [summary, setSummary] = useState<{
    totalSiswa: number;
    hadirHariIni: number;
    terlambatHariIni: number;
    izinSakitHariIni: number;
    alpaHariIni: number;
    weeklyChart: WeeklyChartDay[];
    terlambatLive: SheetPresensi[];
    siswaBermasalah: Array<{
      nisn: string;
      nama: string;
      kelas: string;
      alpa: number;
      terlambat: number;
    }>;
  } | null>(null);
  const [siswaList, setSiswaList] = useState<SheetSiswa[]>([]);
  const [presensiList, setPresensiList] = useState<SheetPresensi[]>([]);
  const [izinList, setIzinList] = useState<SheetIzin[]>([]);
  const [pelanggaranList, setPelanggaranList] = useState<SheetPelanggaran[]>([]);
  const [setting, setSetting] = useState<SheetSettingSekolah | null>(null);

  const monthKey = `star_leader_month_${user?.Username || roleMode}`;
  const [selectedMonth, setSelectedMonth] = useState(() => {
    try {
      const saved = localStorage.getItem(monthKey);
      if (saved) return saved;
    } catch {
      // ignore
    }
    return wibMonthISO();
  });

  useEffect(() => {
    try {
      localStorage.setItem(monthKey, selectedMonth);
    } catch {
      // ignore
    }
  }, [monthKey, selectedMonth]);

  const [notice, setNotice] = useState('');
  const todayISO = wibTodayISO();

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(''), 5000);
    return () => clearTimeout(t);
  }, [notice]);

  // Filters: Siswa Bermasalah & Terlambat
  const [problemQuery, setProblemQuery] = useState('');
  const [problemKelasFilter, setProblemKelasFilter] = useState('ALL');
  const [problemKategoriFilter, setProblemKategoriFilter] = useState<'ALL' | 'ALPA3' | 'TERLAMBAT3'>('ALL');
  const [lateQuery, setLateQuery] = useState('');
  const [lateKelasFilter, setLateKelasFilter] = useState('ALL');
  const [lateDateFilter, setLateDateFilter] = useState(todayISO);
  const [latePage, setLatePage] = useState(1);
  const [latePageSize, setLatePageSize] = useState(10);

  // Filters: Izin Guru & Staf / Rekap Izin Panjang
  const [izinQuery, setIzinQuery] = useState('');
  const [izinStatusFilter, setIzinStatusFilter] = useState('ALL');
  const [izinJenisFilter, setIzinJenisFilter] = useState('ALL');
  const [izinDateFilter, setIzinDateFilter] = useState('');

  // Form Pelanggaran Kedisiplinan (WKS)
  const [plgQuery, setPlgQuery] = useState('');
  const [plgPage, setPlgPage] = useState(1);
  const [plgPageSize, setPlgPageSize] = useState(10);
  const [newPlg, setNewPlg] = useState({
    NISN: '',
    Jenis_Pelanggaran: 'Terlambat Berulang',
    Keterangan: '',
    Tindak_Lanjut: 'Pembinaan & Peringatan Lisan',
  });
  const [plgBusy, setPlgBusy] = useState(false);
  const [editingPlgId, setEditingPlgId] = useState<string | null>(null);
  const [editingPlgTindak, setEditingPlgTindak] = useState('');

  // Edit Kehadiran (Kepsek & WKS)
  const [editPresensiTarget, setEditPresensiTarget] = useState<{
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
  const [editPresensiBusy, setEditPresensiBusy] = useState(false);

  const loadData = useCallback(async () => {
    const [sum, sis, pres, izn, plg, setg] = await Promise.all([
      apiFetch<typeof summary>('/api/dashboard/summary'),
      apiFetch<SheetSiswa[]>('/api/siswa'),
      apiFetch<SheetPresensi[]>('/api/presensi'),
      apiFetch<SheetIzin[]>('/api/izin'),
      apiFetch<SheetPelanggaran[]>('/api/pelanggaran'),
      apiFetch<SheetSettingSekolah>('/api/settings'),
    ]);
    setSummary(sum);
    setSiswaList(sis);
    setPresensiList(pres);
    setIzinList(izn);
    setPelanggaranList(plg);
    setSetting(setg);
  }, [apiFetch]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const monthPresensi = presensiList.filter((p) => p.Tanggal.startsWith(selectedMonth));
  const rekapRows = buildRekapRows(siswaList, monthPresensi);

  const tingkatList = ['X', 'XI', 'XII'] as const;
  const tingkatStats = tingkatList.map((tingkat) => {
    const tingkSiswa = siswaList.filter((s) => {
      const k = (s.Kelas || '').trim();
      if (tingkat === 'XII') return k.startsWith('XII');
      if (tingkat === 'XI') return k.startsWith('XI');
      return k.startsWith('X') && !k.startsWith('XI') && !k.startsWith('XII');
    });
    const tingkPres = monthPresensi.filter((p) => tingkSiswa.some((s) => s.NISN === p.NISN));
    const hadir = tingkPres.filter((p) => p.Status === 'Hadir').length;
    const terlambat = tingkPres.filter((p) => p.Status === 'Terlambat').length;
    const alpa = tingkPres.filter((p) => p.Status === 'Alpa').length;
    return { tingkat, jumlahSiswa: tingkSiswa.length, hadir, terlambat, alpa };
  });

  const classOptions = useMemo(
    () => Array.from(new Set(siswaList.map((s) => s.Kelas).filter(Boolean))).sort(),
    [siswaList]
  );

  const filteredSiswaBermasalah = useMemo(() => {
    const q = problemQuery.trim().toLowerCase();
    return (summary?.siswaBermasalah || []).filter((s) => {
      if (problemKelasFilter !== 'ALL' && s.kelas !== problemKelasFilter) return false;
      if (problemKategoriFilter === 'ALPA3' && s.alpa < 3) return false;
      if (problemKategoriFilter === 'TERLAMBAT3' && s.terlambat < 3) return false;
      if (q && !s.nama.toLowerCase().includes(q) && !s.nisn.toLowerCase().includes(q) && !s.kelas.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [summary?.siswaBermasalah, problemQuery, problemKelasFilter, problemKategoriFilter]);

  const filteredTerlambatRows = useMemo(() => {
    const source =
      lateDateFilter === todayISO && summary?.terlambatLive
        ? summary.terlambatLive
        : presensiList.filter(
            (p) => p.Status === 'Terlambat' && (!lateDateFilter || p.Tanggal === lateDateFilter)
          );
    const q = lateQuery.trim().toLowerCase();
    return source.filter((p) => {
      if (lateKelasFilter !== 'ALL' && p.Kelas !== lateKelasFilter) return false;
      if (q && !p.Nama.toLowerCase().includes(q) && !p.NISN.toLowerCase().includes(q) && !p.Kelas.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [lateDateFilter, todayISO, summary?.terlambatLive, presensiList, lateQuery, lateKelasFilter]);

  useEffect(() => {
    setLatePage(1);
  }, [lateQuery, lateKelasFilter, lateDateFilter]);

  const lateTotalPages = Math.max(1, Math.ceil(filteredTerlambatRows.length / latePageSize));
  const safeLatePage = Math.min(latePage, lateTotalPages);
  const paginatedTerlambatRows = filteredTerlambatRows.slice(
    (safeLatePage - 1) * latePageSize,
    safeLatePage * latePageSize
  );

  const filteredIzinScope = useMemo(() => {
    const q = izinQuery.trim().toLowerCase();
    return izinList
      .filter((i) => (roleMode === 'Kepsek' ? i.Tipe_Pemohon === 'Guru' : i.Tipe_Pemohon !== 'Guru'))
      .filter((i) => {
        if (izinStatusFilter !== 'ALL' && i.Status_Approve !== izinStatusFilter) return false;
        if (izinJenisFilter !== 'ALL' && i.Jenis !== izinJenisFilter) return false;
        if (izinDateFilter && i.Tanggal !== izinDateFilter) return false;
        if (q) {
          const hay = `${i.Nama} ${i.NISN} ${i.Kelas} ${i.Alasan}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
  }, [izinList, roleMode, izinQuery, izinStatusFilter, izinJenisFilter, izinDateFilter]);

  const handleSaveEditKehadiran = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editPresensiTarget) return;
    setEditPresensiBusy(true);
    try {
      const res = await apiFetch<{ presensi: SheetPresensi; message: string }>(
        `/api/presensi/${encodeURIComponent(editPresensiTarget.ID)}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            Status: editPresensiTarget.Status,
            Jam_Masuk: editPresensiTarget.Jam_Masuk,
            Jam_Pulang: editPresensiTarget.Jam_Pulang,
            Metode: editPresensiTarget.Metode,
            Alasan_Terlambat:
              editPresensiTarget.Status === 'Terlambat'
                ? editPresensiTarget.Alasan_Terlambat || ''
                : '',
          }),
        }
      );
      setNotice(res.message);
      setEditPresensiTarget(null);
      await loadData();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Gagal memperbarui kehadiran.');
    } finally {
      setEditPresensiBusy(false);
    }
  };

  const handleApproveIzin = async (id: string, statusApprove: 'Disetujui' | 'Ditolak') => {
    try {
      await apiFetch(`/api/izin/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ statusApprove }),
      });
      setNotice(`Pengajuan izin ${id} diperbarui menjadi ${statusApprove}.`);
      await loadData();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Gagal memperbarui pengajuan izin.');
    }
  };

  const handleTeguranWa = async (nisn: string, nama: string) => {
    if (!token) return;
    try {
      const log = await sendWhatsAppViaServer(token, {
        mode: 'teguran_terlambat',
        nisn,
        jenis: 'Teguran Keterlambatan WKS',
      });
      setNotice(`Teguran WA untuk orang tua ${nama}: ${log.Status} (${log.Detail})`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Gagal mengirim teguran WA.');
    }
  };

  const handleDownloadSuratPanggilan = async (nisn: string, alasan: string) => {
    if (!setting) {
      setNotice('Pengaturan sekolah belum dimuat.');
      return;
    }
    const siswa = siswaList.find((s) => s.NISN === nisn);
    if (!siswa) {
      setNotice(`Data siswa NISN ${nisn} tidak ditemukan.`);
      return;
    }
    try {
      await runBlockingTask(
        'Membuat Surat Panggilan Orang Tua (PDF)...',
        async () => {
          await exportSuratPanggilanPDF({
            setting,
            siswa,
            alasan,
            jadwalHadir: 'Besok pukul 09:00 WIB',
          });
          setNotice(`Surat panggilan PDF untuk ${siswa.Nama} berhasil diunduh.`);
        },
        `Menyiapkan surat panggilan resmi untuk ${siswa.Nama} (${siswa.Kelas}).`
      );
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Gagal membuat surat panggilan PDF.');
    }
  };

  const handleAddPelanggaran = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetNisn = newPlg.NISN || siswaList[0]?.NISN || '';
    if (!targetNisn || !newPlg.Jenis_Pelanggaran.trim()) return;
    setPlgBusy(true);
    try {
      await apiFetch('/api/pelanggaran', {
        method: 'POST',
        body: JSON.stringify({
          NISN: targetNisn,
          Jenis_Pelanggaran: newPlg.Jenis_Pelanggaran.trim(),
          Keterangan: newPlg.Keterangan.trim() || 'Pelanggaran kedisiplinan di area sekolah',
          Tindak_Lanjut: newPlg.Tindak_Lanjut.trim() || 'Pembinaan',
        }),
      });
      setNotice('Catatan pelanggaran kedisiplinan berhasil disimpan.');
      setNewPlg((prev) => ({ ...prev, Keterangan: '' }));
      await loadData();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Gagal menyimpan pelanggaran.');
    } finally {
      setPlgBusy(false);
    }
  };

  const handleUpdateTindakLanjut = async (id: string) => {
    if (!editingPlgTindak.trim()) return;
    try {
      await apiFetch(`/api/pelanggaran/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ Tindak_Lanjut: editingPlgTindak.trim() }),
      });
      setNotice('Tindak lanjut pelanggaran berhasil diperbarui.');
      setEditingPlgId(null);
      setEditingPlgTindak('');
      await loadData();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Gagal memperbarui tindak lanjut.');
    }
  };

  const filteredPelanggaran = useMemo(() => {
    const q = plgQuery.trim().toLowerCase();
    if (!q) return pelanggaranList;
    return pelanggaranList.filter((p) => {
      const hay = `${p.Nama} ${p.NISN} ${p.Kelas} ${p.Jenis_Pelanggaran} ${p.Keterangan} ${p.Tindak_Lanjut}`.toLowerCase();
      return hay.includes(q);
    });
  }, [pelanggaranList, plgQuery]);

  useEffect(() => {
    setPlgPage(1);
  }, [plgQuery]);

  const plgTotalPages = Math.max(1, Math.ceil(filteredPelanggaran.length / plgPageSize));
  const safePlgPage = Math.min(plgPage, plgTotalPages);
  const paginatedPelanggaran = filteredPelanggaran.slice(
    (safePlgPage - 1) * plgPageSize,
    safePlgPage * plgPageSize
  );

  const inputCls =
    'rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-slate-100';

  const cardCls =
    'rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5';
  const tableShellCls =
    'rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden';

  return (
    <div className="space-y-6">
      {notice && (
        <div className="flex items-center justify-between rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 px-4 py-3 text-xs font-medium text-emerald-800 dark:text-emerald-200">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice('')} className="underline ml-3 shrink-0">
            Tutup
          </button>
        </div>
      )}

      {/* Executive / Kesiswaan Overview */}
      {(activeTab === 'dashboard' || activeTab === 'laporan-kehadiran') && (
        <div className="space-y-6">
          {activeTab === 'dashboard' && (
            <>
              <SchoolBanner
                settings={setting}
                userRole={roleMode}
                userName={user?.Nama_Lengkap || roleMode}
                quickStatText={`${summary?.hadirHariIni ?? 0} / ${summary?.totalSiswa ?? 0} Siswa Hadir`}
              />

              <AttendanceValidationNotice
                mode="overview"
                scopeLabel="Seluruh Sekolah"
                totalSiswa={summary?.totalSiswa ?? siswaList.length}
                hadirCount={summary?.hadirHariIni ?? 0}
                terlambatCount={summary?.terlambatHariIni ?? 0}
                izinSakitCount={summary?.izinSakitHariIni ?? 0}
                alpaCount={summary?.alpaHariIni ?? 0}
                pendingIzinCount={
                  izinList.filter((i) => i.Tipe_Pemohon !== 'Guru' && i.Status_Approve === 'Pending').length
                }
                outsideRadiusCount={
                  setting?.Radius_Meter
                    ? presensiList.filter(
                        (p) =>
                          p.Tanggal === todayISO &&
                          !p.Mata_Pelajaran &&
                          p.Status === 'Hadir' &&
                          Number.isFinite(p.Jarak_Meter) &&
                          p.Jarak_Meter > setting.Radius_Meter
                      ).length
                    : 0
                }
                reviewTab={roleMode === 'Kepsek' ? 'laporan-keterlambatan' : 'monitoring-terlambat'}
                reviewLabel={roleMode === 'Kepsek' ? 'Cek Siswa Bermasalah' : 'Monitoring Terlambat'}
                scanTab={roleMode === 'WKS' ? 'scan-gerbang' : undefined}
                onRefresh={loadData}
                onNavigate={onNavigate}
              />
            </>
          )}

          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <button
              type="button"
              onClick={() => onNavigate?.('laporan')}
              className="text-left rounded-2xl border border-blue-200 dark:border-blue-900/60 bg-gradient-to-br from-blue-600 to-indigo-700 p-5 text-white shadow-sm hover:shadow-md transition"
            >
              <p className="text-xs font-semibold text-blue-100">Total Siswa Sekolah</p>
              <p className="mt-1.5 text-3xl font-extrabold tabular-nums">{summary?.totalSiswa ?? 0}</p>
              <p className="mt-1 text-[11px] text-blue-100">Lihat Laporan &rarr;</p>
            </button>
            <button
              type="button"
              onClick={() => onNavigate?.('laporan')}
              className="text-left rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-gradient-to-br from-emerald-50 to-teal-50 dark:from-emerald-950/50 dark:to-slate-900 p-5 hover:border-emerald-400 transition"
            >
              <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">Hadir Hari Ini</p>
              <p className="mt-1.5 text-3xl font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums">
                {summary?.hadirHariIni ?? 0}
              </p>
              <p className="mt-1 text-[11px] text-emerald-600 dark:text-emerald-300">Pantau Rekap &rarr;</p>
            </button>
            <button
              type="button"
              onClick={() =>
                onNavigate?.(roleMode === 'Kepsek' ? 'laporan-keterlambatan' : 'monitoring-terlambat')
              }
              className="text-left rounded-2xl border border-amber-200 dark:border-amber-900/60 bg-gradient-to-br from-amber-50 to-orange-50 dark:from-amber-950/40 dark:to-slate-900 p-5 hover:border-amber-400 transition"
            >
              <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">Terlambat Hari Ini</p>
              <p className="mt-1.5 text-3xl font-extrabold text-amber-600 dark:text-amber-400 tabular-nums">
                {summary?.terlambatHariIni ?? 0}
              </p>
              <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">Monitoring Live &rarr;</p>
            </button>
            <button
              type="button"
              onClick={() =>
                onNavigate?.(roleMode === 'Kepsek' ? 'laporan-keterlambatan' : 'pelanggaran')
              }
              className="text-left rounded-2xl border border-rose-200 dark:border-rose-900/60 bg-gradient-to-br from-rose-50 to-pink-50 dark:from-rose-950/40 dark:to-slate-900 p-5 hover:border-rose-400 transition"
            >
              <p className="text-xs font-semibold text-rose-700 dark:text-rose-300">Perlu Pembinaan</p>
              <p className="mt-1.5 text-3xl font-extrabold text-rose-600 dark:text-rose-400 tabular-nums">
                {summary?.siswaBermasalah.length ?? 0}
              </p>
              <p className="mt-1 text-[11px] text-rose-600 dark:text-rose-300">Tindak Lanjut &rarr;</p>
            </button>
          </div>

          {summary && <WeeklyAttendanceChart days={summary.weeklyChart} />}

          {roleMode === 'WKS' && (
            <div className="rounded-2xl border border-[#1E3A8A]/20 bg-gradient-to-r from-[#1E3A8A]/10 via-[#D4AF37]/15 to-emerald-500/10 p-5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Piket / Pengawasan Presensi Area Sekolah
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                  Sebagai WKS Kesiswaan, Anda dapat langsung membuka scanner sekolah untuk memindai barcode siswa yang telah tiba di area sekolah.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate?.('scan-gerbang')}
                className="inline-flex items-center gap-2 rounded-xl bg-[#1E3A8A] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#172e6e] shadow-sm transition"
              >
                <QrCode className="h-4 w-4 text-[#D4AF37]" />
                <span>Buka Scan Barcode Sekolah &rarr;</span>
              </button>
            </div>
          )}

          {/* Kepsek PDF Download & Problem Students */}
          {roleMode === 'Kepsek' && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <div className={`${cardCls} space-y-4`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      Laporan Resmi Bulanan Sekolah
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Dilengkapi TTD Digital Kepala Sekolah &amp; QR Validasi
                    </p>
                  </div>
                  <input
                    type="month"
                    value={selectedMonth}
                    onChange={(e) => setSelectedMonth(e.target.value)}
                    className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  {hasPermission('export_reports') && (
                    <button
                      type="button"
                      onClick={() => {
                        if (setting) {
                          void runBlockingTask(
                            'Membuat Laporan Bulanan PDF (TTD Kepsek)...',
                            async () => {
                              await exportRekapPDF({
                                setting,
                                kelas: 'Seluruh Sekolah',
                                bulanLabel: selectedMonth,
                                waliKelasNama: 'Wakil Kepala Sekolah',
                                rows: rekapRows,
                              });
                            },
                            `Menyiapkan laporan bulanan sekolah periode ${selectedMonth}.`
                          );
                        }
                      }}
                      className="inline-flex items-center gap-2 rounded-xl bg-[#1E3A8A] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#172e6e]"
                    >
                      <FileDown className="h-4 w-4 text-[#D4AF37]" />
                      Download Laporan PDF Bulanan (TTD Kepsek)
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSignatureModalOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#1E3A8A]/30 dark:border-[#D4AF37]/40 bg-[#1E3A8A]/5 dark:bg-[#D4AF37]/10 px-3.5 py-2.5 text-xs font-bold text-[#1E3A8A] dark:text-[#D4AF37] hover:bg-[#1E3A8A]/10"
                  >
                    <PenTool className="h-4 w-4" />
                    <span>Atur TTD Barcode / Gambar &amp; Pratinjau</span>
                  </button>
                </div>
              </div>

              <div className={`${cardCls} space-y-3`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Siswa Bermasalah (Alpa / Terlambat &ge; 3x)
                  </h3>
                  {(problemQuery || problemKelasFilter !== 'ALL' || problemKategoriFilter !== 'ALL') && (
                    <button
                      type="button"
                      onClick={() => {
                        setProblemQuery('');
                        setProblemKelasFilter('ALL');
                        setProblemKategoriFilter('ALL');
                      }}
                      className="text-[11px] font-semibold text-[#1E3A8A] dark:text-[#D4AF37] hover:underline"
                    >
                      Reset Filter
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                    <input
                      type="text"
                      value={problemQuery}
                      onChange={(e) => setProblemQuery(e.target.value)}
                      placeholder="Cari nama / NISN..."
                      className={`w-full ${inputCls} pl-9`}
                    />
                  </div>
                  <select
                    value={problemKelasFilter}
                    onChange={(e) => setProblemKelasFilter(e.target.value)}
                    aria-label="Filter Kelas Siswa Bermasalah"
                    className={inputCls}
                  >
                    <option value="ALL">Semua Kelas</option>
                    {classOptions.map((k) => (
                      <option key={k} value={k}>
                        {k}
                      </option>
                    ))}
                  </select>
                  <select
                    value={problemKategoriFilter}
                    onChange={(e) =>
                      setProblemKategoriFilter(e.target.value as 'ALL' | 'ALPA3' | 'TERLAMBAT3')
                    }
                    aria-label="Filter Kategori Masalah"
                    className={inputCls}
                  >
                    <option value="ALL">Semua Kategori</option>
                    <option value="ALPA3">Alpa &ge; 3x</option>
                    <option value="TERLAMBAT3">Terlambat &ge; 3x</option>
                  </select>
                </div>

                <div className="space-y-2 max-h-72 overflow-y-auto">
                  {filteredSiswaBermasalah.map((s, idx) => (
                    <div
                      key={`${s.nisn}-${idx}`}
                      className="flex items-center justify-between rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50/50 dark:bg-rose-950/30 px-3.5 py-2.5 text-xs"
                    >
                      <div>
                        <p className="font-bold text-slate-900 dark:text-white">{s.nama}</p>
                        <p className="text-slate-600 dark:text-slate-300">
                          {s.kelas} · NISN {s.nisn}
                        </p>
                      </div>
                      <span className="font-bold text-rose-700 dark:text-rose-300 tabular-nums">
                        {s.alpa} Alpa · {s.terlambat} Terlambat
                      </span>
                    </div>
                  ))}
                  {filteredSiswaBermasalah.length === 0 && (
                    <p className="py-4 text-center text-xs text-slate-500 dark:text-slate-400">
                      Tidak ada siswa bermasalah yang cocok dengan filter.
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* KEPSEK: Rekap Per Tingkat */}
      {(activeTab === 'rekap-tingkat' || activeTab === 'rekap-jurusan') && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {tingkatStats.map((j) => (
            <div key={j.tingkat} className={`${cardCls} space-y-2`}>
              <h3 className="text-lg font-extrabold text-[#1E3A8A] dark:text-[#D4AF37]">
                Tingkat {j.tingkat}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">{j.jumlahSiswa} Siswa Terdaftar</p>
              <div className="pt-2 grid grid-cols-3 gap-2 text-center text-xs">
                <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 p-2">
                  <p className="font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">{j.hadir}</p>
                  <p className="text-slate-600 dark:text-slate-300">Hadir</p>
                </div>
                <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 p-2">
                  <p className="font-bold text-amber-700 dark:text-amber-400 tabular-nums">{j.terlambat}</p>
                  <p className="text-slate-600 dark:text-slate-300">Terlambat</p>
                </div>
                <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 p-2">
                  <p className="font-bold text-rose-700 dark:text-rose-400 tabular-nums">{j.alpa}</p>
                  <p className="text-slate-600 dark:text-slate-300">Alpa</p>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* KEPSEK & WKS: Monitoring Keterlambatan & Siswa Bermasalah + Filter + Edit Kehadiran */}
      {(activeTab === 'monitoring-terlambat' || activeTab === 'laporan-keterlambatan') && (
        <div className="space-y-5">
          <div className={`${cardCls} space-y-3`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Daftar Siswa Terlambat ({lateDateFilter || 'Semua Tanggal'})
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  {filteredTerlambatRows.length} siswa terlambat ditemukan
                </p>
              </div>
              {(lateQuery || lateKelasFilter !== 'ALL' || lateDateFilter !== todayISO) && (
                <button
                  type="button"
                  onClick={() => {
                    setLateQuery('');
                    setLateKelasFilter('ALL');
                    setLateDateFilter(todayISO);
                  }}
                  className="text-xs font-semibold text-[#1E3A8A] dark:text-[#D4AF37] hover:underline"
                >
                  Reset Filter
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={lateQuery}
                  onChange={(e) => setLateQuery(e.target.value)}
                  placeholder="Cari nama atau NISN..."
                  className={`w-full ${inputCls} pl-9`}
                />
              </div>
              <select
                value={lateKelasFilter}
                onChange={(e) => setLateKelasFilter(e.target.value)}
                aria-label="Filter Kelas Terlambat"
                className={inputCls}
              >
                <option value="ALL">Semua Kelas</option>
                {classOptions.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
              <input
                type="date"
                value={lateDateFilter}
                onChange={(e) => setLateDateFilter(e.target.value)}
                aria-label="Filter Tanggal Terlambat"
                className={inputCls}
              />
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">NISN</th>
                    <th className="px-4 py-2.5 font-semibold">Nama</th>
                    <th className="px-4 py-2.5 font-semibold">Kelas</th>
                    <th className="px-4 py-2.5 font-semibold">Jam Masuk</th>
                    <th className="px-4 py-2.5 font-semibold">Jarak</th>
                    <th className="px-4 py-2.5 font-semibold">Alasan Keterlambatan</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {paginatedTerlambatRows.map((p, idx) => (
                    <tr key={`${p.ID}-${idx}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                      <td className="px-4 py-2.5 font-mono tabular-nums">{p.NISN}</td>
                      <td className="px-4 py-2.5 font-semibold text-slate-900 dark:text-white">{p.Nama}</td>
                      <td className="px-4 py-2.5">{p.Kelas}</td>
                      <td className="px-4 py-2.5 font-mono font-bold text-amber-600 dark:text-amber-400 tabular-nums">
                        {p.Jam_Masuk}
                      </td>
                      <td className="px-4 py-2.5 font-mono tabular-nums">{p.Jarak_Meter}m</td>
                      <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">
                        {p.Alasan_Terlambat ? (
                          <span>{p.Alasan_Terlambat}</span>
                        ) : (
                          <span className="text-slate-400 dark:text-slate-500 italic">Belum diisi</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            setEditPresensiTarget({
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
                    </tr>
                  ))}
                  {filteredTerlambatRows.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-4 py-6 text-center text-slate-500 dark:text-slate-400">
                        Tidak ada siswa terlambat yang cocok dengan filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <TablePagination
              currentPage={safeLatePage}
              totalPages={lateTotalPages}
              pageSize={latePageSize}
              totalItems={filteredTerlambatRows.length}
              onPageChange={setLatePage}
              onPageSizeChange={setLatePageSize}
            />
          </div>

          <div className={`${cardCls} space-y-3`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Siswa Bermasalah: Terlambat / Alpa Berulang (&ge; 3x)
              </h3>
              {(problemQuery || problemKelasFilter !== 'ALL' || problemKategoriFilter !== 'ALL') && (
                <button
                  type="button"
                  onClick={() => {
                    setProblemQuery('');
                    setProblemKelasFilter('ALL');
                    setProblemKategoriFilter('ALL');
                  }}
                  className="text-xs font-semibold text-[#1E3A8A] dark:text-[#D4AF37] hover:underline"
                >
                  Reset Filter
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={problemQuery}
                  onChange={(e) => setProblemQuery(e.target.value)}
                  placeholder="Cari nama / NISN siswa bermasalah..."
                  className={`w-full ${inputCls} pl-9`}
                />
              </div>
              <select
                value={problemKelasFilter}
                onChange={(e) => setProblemKelasFilter(e.target.value)}
                aria-label="Filter Kelas Bermasalah"
                className={inputCls}
              >
                <option value="ALL">Semua Kelas</option>
                {classOptions.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
              <select
                value={problemKategoriFilter}
                onChange={(e) =>
                  setProblemKategoriFilter(e.target.value as 'ALL' | 'ALPA3' | 'TERLAMBAT3')
                }
                aria-label="Filter Kategori Bermasalah"
                className={inputCls}
              >
                <option value="ALL">Semua Kategori</option>
                <option value="ALPA3">Alpa &ge; 3x</option>
                <option value="TERLAMBAT3">Terlambat &ge; 3x</option>
              </select>
            </div>

            <div className="space-y-2.5">
              {filteredSiswaBermasalah.map((s, idx) => (
                <div
                  key={`${s.nisn}-${idx}`}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-700 p-3.5 text-xs"
                >
                  <div>
                    <p className="font-bold text-slate-900 dark:text-white">
                      {s.nama} ({s.kelas})
                    </p>
                    <p className="text-slate-500 dark:text-slate-400 tabular-nums">
                      NISN {s.nisn} · Terlambat: {s.terlambat}x · Alpa: {s.alpa}x
                    </p>
                  </div>
                  {roleMode === 'WKS' && (
                    <div className="flex flex-wrap gap-2">
                      {hasPermission('send_whatsapp') && (
                        <button
                          type="button"
                          onClick={() => void handleTeguranWa(s.nisn, s.nama)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 font-semibold text-white hover:bg-amber-600"
                        >
                          <MessageSquare className="h-3.5 w-3.5" /> Kirim Teguran WA Ortu
                        </button>
                      )}
                      {hasPermission('export_reports') && (
                        <button
                          type="button"
                          onClick={() =>
                            void handleDownloadSuratPanggilan(
                              s.nisn,
                              `Tercatat terlambat ${s.terlambat} kali dan alpa ${s.alpa} kali.`
                            )
                          }
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[#1E3A8A] px-3.5 py-2 font-semibold text-white hover:bg-[#172e6e]"
                        >
                          <FileDown className="h-3.5 w-3.5" /> Surat Panggilan Ortu (PDF)
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))}
              {filteredSiswaBermasalah.length === 0 && (
                <p className="py-5 text-center text-xs text-slate-500 dark:text-slate-400">
                  Tidak ada siswa bermasalah yang cocok dengan filter.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* WKS: Data Pelanggaran */}
      {activeTab === 'pelanggaran' && (
        <div className="space-y-5">
          {hasPermission('manage_pelanggaran') && (
            <form onSubmit={handleAddPelanggaran} className={`${cardCls} space-y-3`}>
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-5 w-5 text-rose-600" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Catat Pelanggaran Kedisiplinan Siswa
                </h3>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <select
                  value={newPlg.NISN || siswaList[0]?.NISN || ''}
                  onChange={(e) => setNewPlg({ ...newPlg, NISN: e.target.value })}
                  className={inputCls}
                >
                  {siswaList.map((s, idx) => (
                    <option key={`${s.NISN}-${idx}`} value={s.NISN}>
                      {s.Nama} ({s.Kelas})
                    </option>
                  ))}
                </select>
                <input
                  required
                  value={newPlg.Jenis_Pelanggaran}
                  onChange={(e) => setNewPlg({ ...newPlg, Jenis_Pelanggaran: e.target.value })}
                  placeholder="Jenis Pelanggaran (mis. Terlambat / Atribut)"
                  className={inputCls}
                />
                <input
                  value={newPlg.Keterangan}
                  onChange={(e) => setNewPlg({ ...newPlg, Keterangan: e.target.value })}
                  placeholder="Keterangan singkat..."
                  className={inputCls}
                />
                <div className="flex gap-2">
                  <input
                    value={newPlg.Tindak_Lanjut}
                    onChange={(e) => setNewPlg({ ...newPlg, Tindak_Lanjut: e.target.value })}
                    placeholder="Tindak lanjut..."
                    className={`flex-1 ${inputCls}`}
                  />
                  <button
                    type="submit"
                    disabled={plgBusy || siswaList.length === 0}
                    className="rounded-xl bg-[#1E3A8A] px-4 py-2 text-xs font-bold text-white hover:bg-[#172e6e] disabled:opacity-50 whitespace-nowrap"
                  >
                    {plgBusy ? 'Menyimpan...' : 'Simpan'}
                  </button>
                </div>
              </div>
            </form>
          )}

          <div className={tableShellCls}>
            <div className="border-b border-slate-200 dark:border-slate-800 px-5 py-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-5 w-5 text-rose-600" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Data Pelanggaran Kedisiplinan ({filteredPelanggaran.length})
                </h3>
              </div>
              <div className="relative min-w-[220px]">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={plgQuery}
                  onChange={(e) => setPlgQuery(e.target.value)}
                  placeholder="Cari nama, kelas, atau jenis..."
                  className={`w-full ${inputCls} pl-9`}
                />
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Tanggal</th>
                    <th className="px-4 py-3 font-semibold">Siswa</th>
                    <th className="px-4 py-3 font-semibold">Jenis</th>
                    <th className="px-4 py-3 font-semibold">Keterangan</th>
                    <th className="px-4 py-3 font-semibold">Tindak Lanjut</th>
                    <th className="px-4 py-3 font-semibold text-right">Aksi / PDF</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {paginatedPelanggaran.map((p, idx) => (
                    <tr key={`${p.ID}-${idx}`}>
                      <td className="px-4 py-3 font-mono tabular-nums">{p.Tanggal}</td>
                      <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">
                        {p.Nama} ({p.Kelas})
                      </td>
                      <td className="px-4 py-3 font-semibold text-rose-600 dark:text-rose-400">
                        {p.Jenis_Pelanggaran}
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{p.Keterangan}</td>
                      <td className="px-4 py-3 text-slate-700 dark:text-slate-300">
                        {editingPlgId === p.ID ? (
                          <div className="flex items-center gap-1.5">
                            <input
                              value={editingPlgTindak}
                              onChange={(e) => setEditingPlgTindak(e.target.value)}
                              className={`${inputCls} py-1`}
                            />
                            <button
                              type="button"
                              onClick={() => void handleUpdateTindakLanjut(p.ID)}
                              className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white"
                            >
                              Simpan
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingPlgId(null)}
                              className="rounded-lg border border-slate-300 dark:border-slate-700 px-2 py-1 text-[11px]"
                            >
                              Batal
                            </button>
                          </div>
                        ) : (
                          <span>{p.Tindak_Lanjut}</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap space-x-1.5">
                        {hasPermission('manage_pelanggaran') && editingPlgId !== p.ID && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingPlgId(p.ID);
                              setEditingPlgTindak(p.Tindak_Lanjut);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1 font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            <Edit3 className="h-3.5 w-3.5" /> Tindak Lanjut
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleDownloadSuratPanggilan(p.NISN, p.Keterangan)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1 font-semibold text-[#1E3A8A] dark:text-[#D4AF37] hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          <FileDown className="h-3.5 w-3.5" /> Surat PDF
                        </button>
                      </td>
                    </tr>
                  ))}
                  {filteredPelanggaran.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-500 dark:text-slate-400">
                        Belum ada data pelanggaran kedisiplinan yang cocok.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <TablePagination
              currentPage={safePlgPage}
              totalPages={plgTotalPages}
              pageSize={plgPageSize}
              totalItems={filteredPelanggaran.length}
              onPageChange={setPlgPage}
              onPageSizeChange={setPlgPageSize}
            />
          </div>
        </div>
      )}

      {/* KEPSEK (Approve Izin Guru & Staf) & WKS (Approve Izin Panjang > 3 hari) dengan Filter */}
      {(activeTab === 'izin-guru' || activeTab === 'rekap-izin') && (
        <div className={tableShellCls}>
          <div className="border-b border-slate-200 dark:border-slate-800 px-5 py-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-5 w-5 text-amber-500 shrink-0" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    {roleMode === 'Kepsek'
                      ? 'Persetujuan Izin Guru & Staf'
                      : 'Rekap & Persetujuan Izin Panjang Siswa (> 3 Hari)'}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    Menampilkan {filteredIzinScope.length} pengajuan
                  </p>
                </div>
              </div>
              {(izinQuery || izinStatusFilter !== 'ALL' || izinJenisFilter !== 'ALL' || izinDateFilter) && (
                <button
                  type="button"
                  onClick={() => {
                    setIzinQuery('');
                    setIzinStatusFilter('ALL');
                    setIzinJenisFilter('ALL');
                    setIzinDateFilter('');
                  }}
                  className="rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Reset Filter
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
              <div className="relative sm:col-span-2">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={izinQuery}
                  onChange={(e) => setIzinQuery(e.target.value)}
                  placeholder="Cari nama, NIP/NISN, jabatan, atau alasan..."
                  className={`w-full ${inputCls} pl-9`}
                />
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <select
                  value={izinStatusFilter}
                  onChange={(e) => setIzinStatusFilter(e.target.value)}
                  aria-label="Filter Status Approve"
                  className={inputCls}
                >
                  <option value="ALL">Semua Status</option>
                  <option value="Pending">Pending</option>
                  <option value="Disetujui">Disetujui</option>
                  <option value="Ditolak">Ditolak</option>
                </select>
                <select
                  value={izinJenisFilter}
                  onChange={(e) => setIzinJenisFilter(e.target.value)}
                  aria-label="Filter Jenis Izin"
                  className={inputCls}
                >
                  <option value="ALL">Semua Jenis</option>
                  <option value="Sakit">Sakit</option>
                  <option value="Izin">Izin</option>
                </select>
              </div>
              <input
                type="date"
                value={izinDateFilter}
                onChange={(e) => setIzinDateFilter(e.target.value)}
                aria-label="Filter Tanggal Izin"
                className={inputCls}
              />
            </div>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {filteredIzinScope.map((izn, idx) => (
              <div key={`${izn.ID}-${idx}`} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 text-xs">
                <div>
                  <p className="font-bold text-slate-900 dark:text-white">
                    {izn.Nama} ({izn.Kelas}) — {izn.Jenis} ({izn.Durasi_Hari} Hari)
                  </p>
                  <p className="mt-0.5 text-slate-600 dark:text-slate-300">
                    {izn.Tanggal} · {izn.Alasan}
                  </p>
                  <p className="mt-0.5 text-slate-500 dark:text-slate-400">
                    Status: <strong>{izn.Status_Approve}</strong>{' '}
                    {izn.Diapprove_Oleh ? `oleh ${izn.Diapprove_Oleh}` : ''}
                  </p>
                </div>
                {izn.Status_Approve === 'Pending' && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => void handleApproveIzin(izn.ID, 'Disetujui')}
                      className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Setujui
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleApproveIzin(izn.ID, 'Ditolak')}
                      className="inline-flex items-center gap-1 rounded-xl bg-rose-600 px-3 py-1.5 font-semibold text-white hover:bg-rose-700"
                    >
                      <XCircle className="h-3.5 w-3.5" /> Tolak
                    </button>
                  </div>
                )}
              </div>
            ))}
            {filteredIzinScope.length === 0 && (
              <p className="px-5 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                Tidak ada pengajuan izin yang cocok dengan filter.
              </p>
            )}
          </div>
        </div>
      )}

      {editPresensiTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleSaveEditKehadiran}
            className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between bg-[#11295B] px-5 py-3.5 text-white">
              <div>
                <h3 className="text-sm font-bold">Edit Kehadiran Siswa ({roleMode})</h3>
                <p className="text-[11px] text-[#FCD34D]">
                  {editPresensiTarget.Nama} ({editPresensiTarget.Kelas}) · {editPresensiTarget.Tanggal}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditPresensiTarget(null)}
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
                  value={editPresensiTarget.Status}
                  onChange={(e) =>
                    setEditPresensiTarget({
                      ...editPresensiTarget,
                      Status: e.target.value as AttendanceStatus,
                    })
                  }
                  className={`w-full ${inputCls}`}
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
                    value={editPresensiTarget.Jam_Masuk}
                    onChange={(e) =>
                      setEditPresensiTarget({ ...editPresensiTarget, Jam_Masuk: e.target.value })
                    }
                    className={`w-full ${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Jam Pulang (HH:MM / -)
                  </label>
                  <input
                    value={editPresensiTarget.Jam_Pulang}
                    onChange={(e) =>
                      setEditPresensiTarget({ ...editPresensiTarget, Jam_Pulang: e.target.value })
                    }
                    className={`w-full ${inputCls} font-mono`}
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Metode / Keterangan
                </label>
                <input
                  value={editPresensiTarget.Metode}
                  onChange={(e) =>
                    setEditPresensiTarget({ ...editPresensiTarget, Metode: e.target.value })
                  }
                  className={`w-full ${inputCls}`}
                />
              </div>
              {editPresensiTarget.Status === 'Terlambat' && (
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Alasan Keterlambatan
                  </label>
                  <input
                    value={editPresensiTarget.Alasan_Terlambat || ''}
                    onChange={(e) =>
                      setEditPresensiTarget({
                        ...editPresensiTarget,
                        Alasan_Terlambat: e.target.value,
                      })
                    }
                    placeholder="Contoh: Macet, hujan, kendala transportasi..."
                    className={`w-full ${inputCls}`}
                  />
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditPresensiTarget(null)}
                  className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={editPresensiBusy}
                  className="rounded-xl bg-[#1E3A8A] px-4 py-2 font-bold text-white hover:bg-[#172e6e] disabled:opacity-50"
                >
                  {editPresensiBusy ? 'Menyimpan...' : 'Simpan Perubahan'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {roleMode === 'WKS' && activeTab === 'dashboard' && (
        <div className="rounded-2xl border border-[#1E3A8A]/20 dark:border-[#D4AF37]/30 bg-white dark:bg-slate-900 p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-bold text-slate-900 dark:text-white">
              Tanda Tangan Digital Wakil Kepala Sekolah (Cetak Laporan &amp; Surat Panggilan)
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Mode aktif saat ini:{' '}
              <strong>
                {setting?.TTD_WKS_Mode === 'image' && setting?.TTD_WKS_Image_URL ? 'Gambar TTD' : 'Barcode QR'}
              </strong>
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSignatureModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#1E3A8A] px-4 py-2 text-xs font-bold text-white hover:bg-[#172e6e]"
          >
            <PenTool className="h-4 w-4 text-[#D4AF37]" />
            <span>Atur TTD Barcode / Gambar &amp; Pratinjau</span>
          </button>
        </div>
      )}

      <SignatureModal
        open={signatureModalOpen}
        title={`Atur TTD ${roleMode === 'Kepsek' ? 'Kepala Sekolah' : 'Wakil Kepala Sekolah'}`}
        subtitle={guru?.Nama_Guru || user?.Nama_Lengkap || roleMode}
        roleLabel={roleMode === 'Kepsek' ? 'Kepala Sekolah' : 'Wakil Kepala Sekolah'}
        nama={
          guru?.Nama_Guru ||
          (roleMode === 'Kepsek' ? setting?.Nama_Kepsek : setting?.Nama_WKS) ||
          user?.Nama_Lengkap ||
          roleMode
        }
        nip={
          guru?.NIP ||
          (roleMode === 'Kepsek' ? setting?.NIP_Kepsek : setting?.NIP_WKS) ||
          user?.NISN_NIP_Terkait ||
          ''
        }
        initialMode={
          roleMode === 'Kepsek'
            ? guru?.TTD_Mode === 'image' && guru?.TTD_Image_URL
              ? 'image'
              : setting?.TTD_Kepsek_Mode === 'image' && setting?.TTD_Kepsek_Image_URL
                ? 'image'
                : 'barcode'
            : guru?.TTD_Mode === 'image' && guru?.TTD_Image_URL
              ? 'image'
              : setting?.TTD_WKS_Mode === 'image' && setting?.TTD_WKS_Image_URL
                ? 'image'
                : 'barcode'
        }
        initialImageUrl={
          guru?.TTD_Image_URL ||
          (roleMode === 'Kepsek' ? setting?.TTD_Kepsek_Image_URL : setting?.TTD_WKS_Image_URL) ||
          ''
        }
        saving={signatureSaving}
        onClose={() => setSignatureModalOpen(false)}
        onSave={async (next) => {
          setSignatureSaving(true);
          try {
            await apiFetch('/api/guru/my-signature', {
              method: 'PUT',
              body: JSON.stringify(next),
            });
            setSignatureModalOpen(false);
            await Promise.all([loadData(), refreshMe()]);
            setNotice('Tanda tangan digital berhasil disimpan ke database & siap digunakan di cetak laporan.');
          } catch (err) {
            setNotice(err instanceof Error ? err.message : 'Gagal menyimpan tanda tangan.');
          } finally {
            setSignatureSaving(false);
          }
        }}
      />
    </div>
  );
};
