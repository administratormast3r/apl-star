import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Edit3,
  ExternalLink,
  FileDown,
  FileSpreadsheet,
  MessageSquare,
  PenTool,
  Play,
  QrCode,
  Search,
  Send,
  UserCheck,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { buildRekapRows, exportRekapExcel, exportRekapPDF } from '../../lib/export-utils';
import { sendWhatsAppViaServer } from '../../lib/fonnte';
import { wibMonthISO, wibTodayISO } from '../../lib/wib-date';
import type {
  AttendanceStatus,
  SheetGuru,
  SheetIzin,
  SheetPresensi,
  SheetSettingSekolah,
  SheetSiswa,
  WeeklyChartDay,
} from '../../types/star';
import { QrScannerBox } from '../attendance/QrScannerBox';
import { AttendanceValidationNotice } from '../ui/AttendanceValidationNotice';
import { SchoolBanner } from '../ui/SchoolBanner';
import { SignatureModal } from '../ui/SignatureBuilder';
import { TablePagination } from '../ui/TablePagination';
import { WeeklyAttendanceChart } from '../ui/WeeklyAttendanceChart';

interface WalasGuruDashboardProps {
  activeTab: string;
  roleMode: 'Walas' | 'Guru_Mapel';
  onNavigate?: (tabId: string) => void;
}

export const WalasGuruDashboard: React.FC<WalasGuruDashboardProps> = ({
  activeTab,
  roleMode,
  onNavigate,
}) => {
  const { apiFetch, guru, token, user, hasPermission, runBlockingTask, refreshMe } = useAuth();
  const [signatureModalOpen, setSignatureModalOpen] = useState(false);
  const [signatureSaving, setSignatureSaving] = useState(false);
  const [summary, setSummary] = useState<{
    totalSiswa: number;
    hadirHariIni: number;
    terlambatHariIni: number;
    izinSakitHariIni: number;
    alpaHariIni: number;
    weeklyChart: WeeklyChartDay[];
  } | null>(null);
  const [siswaList, setSiswaList] = useState<SheetSiswa[]>([]);
  const [presensiList, setPresensiList] = useState<SheetPresensi[]>([]);
  const [izinList, setIzinList] = useState<SheetIzin[]>([]);
  const [setting, setSetting] = useState<SheetSettingSekolah | null>(null);

  const filterKey = `star_walas_filter_${user?.Username || roleMode}`;
  const loadSavedFilter = () => {
    try {
      const raw = localStorage.getItem(filterKey);
      return raw ? (JSON.parse(raw) as { month?: string; kelas?: string; mapel?: string }) : {};
    } catch {
      return {};
    }
  };
  const saved = loadSavedFilter();

  const todayISO = wibTodayISO();
  const [selectedMonth, setSelectedMonth] = useState(saved.month || wibMonthISO());
  const [selectedKelas, setSelectedKelas] = useState(saved.kelas || '');
  const [selectedMapel, setSelectedMapel] = useState(saved.mapel || guru?.Mata_Pelajaran || 'Informatika');
  const [manualNisn, setManualNisn] = useState('');
  const [manualStatus, setManualStatus] = useState<AttendanceStatus>('Hadir');
  const [manualAlasanTerlambat, setManualAlasanTerlambat] = useState('');
  const [notice, setNotice] = useState('');
  const [lastExportedFile, setLastExportedFile] = useState('');
  const [selectedParentNisns, setSelectedParentNisns] = useState<string[]>([]);
  const [waMessageTemplate, setWaMessageTemplate] = useState(
    'Yth. Bapak/Ibu Orang Tua/Wali dari [Nama Siswa], berikut kami sampaikan rekap kehadiran ananda di kelas [Kelas] per bulan [Bulan]: Hadir: [Hadir], Terlambat: [Terlambat], Izin: [Izin], Sakit: [Sakit], Alpa: [Alpa]. Persentase: [Persentase]%. Kedisiplinan yang Terdata dengan Presisi. — [NamaWalas] (Wali Kelas)'
  );
  const [waSendMode, setWaSendMode] = useState<'harian' | 'bulanan'>('harian');
  const [waDailyDate, setWaDailyDate] = useState(todayISO);
  const [waDailyTemplate, setWaDailyTemplate] = useState(
    'Yth. Bapak/Ibu Orang Tua/Wali dari [Nama Siswa], berikut kami sampaikan presensi harian ananda di kelas [Kelas] pada tanggal [Tanggal]: Status: [Status] (Jam Masuk: [JamMasuk], Jam Pulang: [JamPulang]). Keterangan: [Keterangan]. Kedisiplinan yang Terdata dengan Presisi. — [NamaWalas] (Wali Kelas)'
  );
  const [selectedDailyNisns, setSelectedDailyNisns] = useState<string[]>([]);
  const [walasPhoneInput, setWalasPhoneInput] = useState(guru?.No_HP_Guru || user?.No_HP || '');
  const [queueModalOpen, setQueueModalOpen] = useState(false);
  const [queueIndex, setQueueIndex] = useState(0);
  const [copiedBroadcast, setCopiedBroadcast] = useState(false);
  const [bulkSendingBusy, setBulkSendingBusy] = useState(false);

  useEffect(() => {
    if (!walasPhoneInput && (guru?.No_HP_Guru || user?.No_HP)) {
      setWalasPhoneInput(guru?.No_HP_Guru || user?.No_HP || '');
    }
  }, [guru, user]);

  // Filters: Absensi Kelas Saya (Per Hari)
  const [kelasDayFilter, setKelasDayFilter] = useState(todayISO);
  const [kelasAllDays, setKelasAllDays] = useState(false);
  const [kelasStatusFilter, setKelasStatusFilter] = useState<string>('ALL');
  const [kelasSearchQuery, setKelasSearchQuery] = useState('');
  const [kelasPage, setKelasPage] = useState(1);
  const [kelasPageSize, setKelasPageSize] = useState(10);

  // Edit Kehadiran (Walas)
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

  // Filters: Izin Kelas Saya
  const [izinQuery, setIzinQuery] = useState('');
  const [izinStatusFilter, setIzinStatusFilter] = useState<string>('ALL');
  const [izinJenisFilter, setIzinJenisFilter] = useState<string>('ALL');
  const [izinDateFilter, setIzinDateFilter] = useState('');

  // Filters & Quick Status: Absensi Mapel
  const [quickMapelStatus, setQuickMapelStatus] = useState<AttendanceStatus>('Hadir');
  const [mapelTableDate, setMapelTableDate] = useState(todayISO);
  const [mapelAllDates, setMapelAllDates] = useState(false);
  const [mapelSubjectScope, setMapelSubjectScope] = useState<'CURRENT' | 'ALL'>('CURRENT');
  const [mapelStatusFilter, setMapelStatusFilter] = useState<string>('ALL');
  const [mapelSearchQuery, setMapelSearchQuery] = useState('');
  const [mapelPage, setMapelPage] = useState(1);
  const [mapelPageSize, setMapelPageSize] = useState(10);
  const [rekapPage, setRekapPage] = useState(1);
  const [rekapPageSize, setRekapPageSize] = useState(10);

  // Pengajuan Izin Guru / Staf (ke Kepala Sekolah)
  const [izinGuruOpen, setIzinGuruOpen] = useState(false);
  const [izinGuruJenis, setIzinGuruJenis] = useState<'Izin' | 'Sakit'>('Izin');
  const [izinGuruDurasi, setIzinGuruDurasi] = useState(1);
  const [izinGuruAlasan, setIzinGuruAlasan] = useState('');
  const [izinGuruBusy, setIzinGuruBusy] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(
        filterKey,
        JSON.stringify({ month: selectedMonth, kelas: selectedKelas, mapel: selectedMapel })
      );
    } catch {
      // ignore
    }
  }, [filterKey, selectedMonth, selectedKelas, selectedMapel]);

  const loadAll = useCallback(async () => {
    const [sum, sis, pres, izn, setg] = await Promise.all([
      apiFetch<typeof summary>('/api/dashboard/summary'),
      apiFetch<SheetSiswa[]>('/api/siswa'),
      apiFetch<SheetPresensi[]>('/api/presensi'),
      apiFetch<SheetIzin[]>('/api/izin'),
      apiFetch<SheetSettingSekolah>('/api/settings'),
    ]);
    setSummary(sum);
    setSiswaList(sis);
    setPresensiList(pres);
    setIzinList(izn);
    setSetting(setg);

    if (sis.length > 0) {
      setSelectedKelas((prev) => prev || guru?.Kelas_Wali || sis[0].Kelas);
    }
  }, [apiFetch, guru]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(''), 5000);
    return () => clearTimeout(t);
  }, [notice]);

  const classOptions = Array.from(new Set(siswaList.map((s) => s.Kelas))).sort();
  const activeKelas = selectedKelas || guru?.Kelas_Wali || classOptions[0] || '';
  const filteredSiswa = useMemo(
    () => (activeKelas ? siswaList.filter((s) => s.Kelas === activeKelas) : siswaList),
    [siswaList, activeKelas]
  );

  useEffect(() => {
    if (filteredSiswa.length > 0 && !filteredSiswa.some((s) => s.NISN === manualNisn)) {
      setManualNisn(filteredSiswa[0].NISN);
    }
  }, [filteredSiswa, manualNisn]);
  const monthPresensi = presensiList.filter(
    (p) => p.Tanggal.startsWith(selectedMonth) && (!activeKelas || p.Kelas === activeKelas)
  );
  const rekapRows = buildRekapRows(filteredSiswa, monthPresensi);

  const selectedQueueItems = useMemo(() => {
    if (waSendMode === 'harian') {
      return selectedDailyNisns
        .map((nisn) => {
          const s = filteredSiswa.find((x) => x.NISN === nisn);
          if (!s) return null;
          const rec = presensiList.find(
            (p) => p.NISN === s.NISN && p.Tanggal === waDailyDate && (!activeKelas || p.Kelas === activeKelas)
          );
          const status = rec?.Status || 'Belum Absen';
          const jamMasuk = rec?.Jam_Masuk || '-';
          const jamPulang = rec?.Jam_Pulang || '-';
          const ket = rec?.Alasan_Terlambat || (rec?.Metode ? `Metode: ${rec.Metode}` : '-');
          const ortuPhone = s.No_HP_Ortu || '';
          const msg = waDailyTemplate
            .replaceAll('[Nama Siswa]', s.Nama)
            .replaceAll('[Kelas]', activeKelas)
            .replaceAll('[Tanggal]', waDailyDate)
            .replaceAll('[Status]', status)
            .replaceAll('[JamMasuk]', jamMasuk)
            .replaceAll('[JamPulang]', jamPulang)
            .replaceAll('[Keterangan]', ket)
            .replaceAll('[NamaWalas]', guru?.Nama_Guru || user?.Nama_Lengkap || 'Wali Kelas');
          return {
            nisn: s.NISN,
            nama: s.Nama,
            kelas: activeKelas,
            phone: ortuPhone,
            status,
            detail: `Masuk: ${jamMasuk} · Pulang: ${jamPulang}`,
            message: msg,
            waUrl: ortuPhone
              ? `https://wa.me/${ortuPhone.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(msg)}`
              : '',
          };
        })
        .filter(Boolean) as Array<{
        nisn: string;
        nama: string;
        kelas: string;
        phone: string;
        status: string;
        detail: string;
        message: string;
        waUrl: string;
      }>;
    } else {
      return selectedParentNisns
        .map((nisn) => {
          const r = rekapRows.find((x) => x.nisn === nisn);
          if (!r) return null;
          const siswaObj = siswaList.find((s) => s.NISN === r.nisn);
          const ortuPhone = siswaObj?.No_HP_Ortu || '';
          const msg = waMessageTemplate
            .replaceAll('[Nama Siswa]', r.nama)
            .replaceAll('[Kelas]', activeKelas)
            .replaceAll('[Bulan]', selectedMonth)
            .replaceAll('[Hadir]', String(r.hadir))
            .replaceAll('[Terlambat]', String(r.terlambat))
            .replaceAll('[Izin]', String(r.izin))
            .replaceAll('[Sakit]', String(r.sakit))
            .replaceAll('[Alpa]', String(r.alpa))
            .replaceAll('[Persentase]', String(r.persentase))
            .replaceAll('[NamaWalas]', guru?.Nama_Guru || user?.Nama_Lengkap || 'Wali Kelas');
          return {
            nisn: r.nisn,
            nama: r.nama,
            kelas: activeKelas,
            phone: ortuPhone,
            status: `${r.persentase}% Hadir`,
            detail: `H:${r.hadir} T:${r.terlambat} I:${r.izin} S:${r.sakit} A:${r.alpa}`,
            message: msg,
            waUrl: ortuPhone
              ? `https://wa.me/${ortuPhone.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(msg)}`
              : '',
          };
        })
        .filter(Boolean) as Array<{
        nisn: string;
        nama: string;
        kelas: string;
        phone: string;
        status: string;
        detail: string;
        message: string;
        waUrl: string;
      }>;
    }
  }, [
    waSendMode,
    selectedDailyNisns,
    selectedParentNisns,
    filteredSiswa,
    rekapRows,
    presensiList,
    waDailyDate,
    activeKelas,
    waDailyTemplate,
    guru,
    user,
    siswaList,
    selectedMonth,
    waMessageTemplate,
  ]);

  const filteredKelasPresensi = useMemo(() => {
    const q = kelasSearchQuery.trim().toLowerCase();
    return presensiList.filter((p) => {
      if (activeKelas && p.Kelas !== activeKelas) return false;
      if (!kelasAllDays && kelasDayFilter && p.Tanggal !== kelasDayFilter) return false;
      if (kelasStatusFilter !== 'ALL' && p.Status !== kelasStatusFilter) return false;
      if (q) {
        const hay = `${p.Nama} ${p.NISN} ${p.Metode} ${p.Status}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [presensiList, activeKelas, kelasAllDays, kelasDayFilter, kelasStatusFilter, kelasSearchQuery]);

  const filteredIzinKelas = useMemo(() => {
    const q = izinQuery.trim().toLowerCase();
    return izinList
      .filter((izn) => izn.Tipe_Pemohon !== 'Guru')
      .filter((izn) => {
        if (izinStatusFilter !== 'ALL' && izn.Status_Approve !== izinStatusFilter) return false;
        if (izinJenisFilter !== 'ALL' && izn.Jenis !== izinJenisFilter) return false;
        if (izinDateFilter && izn.Tanggal !== izinDateFilter) return false;
        if (q) {
          const hay = `${izn.Nama} ${izn.NISN} ${izn.Alasan} ${izn.Jenis}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
  }, [izinList, izinQuery, izinStatusFilter, izinJenisFilter, izinDateFilter]);

  const myGuruIzinList = useMemo(() => {
    return izinList.filter((izn) => izn.Tipe_Pemohon === 'Guru');
  }, [izinList]);

  const mapelRecordsAll = useMemo(() => {
    return presensiList.filter((p) => Boolean(p.Mata_Pelajaran) || p.Metode.toLowerCase().includes('mapel'));
  }, [presensiList]);

  const filteredMapelTable = useMemo(() => {
    const q = mapelSearchQuery.trim().toLowerCase();
    const mapelNeedle = selectedMapel.trim().toLowerCase();
    return mapelRecordsAll.filter((p) => {
      if (activeKelas && p.Kelas !== activeKelas) return false;
      if (!mapelAllDates && mapelTableDate && p.Tanggal !== mapelTableDate) return false;
      if (mapelSubjectScope === 'CURRENT' && mapelNeedle) {
        const subj = (p.Mata_Pelajaran || p.Metode || '').toLowerCase();
        if (!subj.includes(mapelNeedle)) return false;
      }
      if (mapelStatusFilter !== 'ALL' && p.Status !== mapelStatusFilter) return false;
      if (q) {
        const hay = `${p.Nama} ${p.NISN} ${p.Kelas} ${p.Mata_Pelajaran || ''} ${p.Metode}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    mapelRecordsAll,
    activeKelas,
    mapelAllDates,
    mapelTableDate,
    mapelSubjectScope,
    selectedMapel,
    mapelStatusFilter,
    mapelSearchQuery,
  ]);

  useEffect(() => {
    setKelasPage(1);
  }, [activeKelas, kelasAllDays, kelasDayFilter, kelasStatusFilter, kelasSearchQuery]);

  useEffect(() => {
    setMapelPage(1);
  }, [activeKelas, mapelAllDates, mapelTableDate, mapelSubjectScope, selectedMapel, mapelStatusFilter, mapelSearchQuery]);

  useEffect(() => {
    setRekapPage(1);
  }, [activeKelas, selectedMonth]);

  const kelasTotalPages = Math.max(1, Math.ceil(filteredKelasPresensi.length / kelasPageSize));
  const safeKelasPage = Math.min(kelasPage, kelasTotalPages);
  const paginatedKelasPresensi = filteredKelasPresensi.slice(
    (safeKelasPage - 1) * kelasPageSize,
    safeKelasPage * kelasPageSize
  );

  const mapelTotalPages = Math.max(1, Math.ceil(filteredMapelTable.length / mapelPageSize));
  const safeMapelPage = Math.min(mapelPage, mapelTotalPages);
  const paginatedMapelTable = filteredMapelTable.slice(
    (safeMapelPage - 1) * mapelPageSize,
    safeMapelPage * mapelPageSize
  );

  const rekapTotalPages = Math.max(1, Math.ceil(rekapRows.length / rekapPageSize));
  const safeRekapPage = Math.min(rekapPage, rekapTotalPages);
  const paginatedRekapRows = rekapRows.slice(
    (safeRekapPage - 1) * rekapPageSize,
    safeRekapPage * rekapPageSize
  );

  const mapelTodayStatusMap = useMemo(() => {
    const map = new Map<string, SheetPresensi>();
    const mapelNeedle = selectedMapel.trim().toLowerCase();
    for (const p of mapelRecordsAll) {
      if (p.Tanggal !== mapelTableDate) continue;
      if (activeKelas && p.Kelas !== activeKelas) continue;
      const subj = (p.Mata_Pelajaran || p.Metode || '').toLowerCase();
      if (!mapelNeedle || subj.includes(mapelNeedle)) {
        map.set(p.NISN, p);
      }
    }
    return map;
  }, [mapelRecordsAll, mapelTableDate, activeKelas, selectedMapel]);

  const mapelSummary = useMemo(() => {
    const total = filteredSiswa.length;
    const hadir = Array.from(mapelTodayStatusMap.values()).filter((p) => p.Status === 'Hadir').length;
    const terlambat = Array.from(mapelTodayStatusMap.values()).filter((p) => p.Status === 'Terlambat').length;
    const lainnya = Array.from(mapelTodayStatusMap.values()).filter(
      (p) => p.Status === 'Izin' || p.Status === 'Sakit' || p.Status === 'Alpa'
    ).length;
    const tercatat = mapelTodayStatusMap.size;
    return { total, tercatat, hadir, terlambat, lainnya, belum: Math.max(0, total - tercatat) };
  }, [filteredSiswa.length, mapelTodayStatusMap]);

  const handleManualPresensi = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/presensi', {
        method: 'POST',
        body: JSON.stringify({
          type: 'manual',
          NISN: manualNisn,
          Status: manualStatus,
          Metode: roleMode === 'Walas' ? 'Manual Wali Kelas' : `Manual Mapel (${selectedMapel})`,
          Mata_Pelajaran: roleMode === 'Guru_Mapel' ? selectedMapel : undefined,
          Alasan_Terlambat: manualStatus === 'Terlambat' ? manualAlasanTerlambat.trim() || undefined : undefined,
        }),
      });
      setNotice('Presensi manual berhasil dicatat.');
      setManualAlasanTerlambat('');
      await loadAll();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Gagal menyimpan presensi manual.');
    }
  };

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
      await loadAll();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Gagal memperbarui kehadiran.');
    } finally {
      setEditPresensiBusy(false);
    }
  };

  const handleFastQrScan = async (rawText: string, statusOverride: AttendanceStatus = 'Hadir') => {
    const cleanHead = String(rawText || '').trim().split('|')[0] || '';
    const nisn = cleanHead.replace(/^STAR:/i, '').trim();
    if (!nisn) {
      setNotice('Format barcode/QR siswa tidak valid.');
      return;
    }
    try {
      const res = await apiFetch<{ message: string }>('/api/presensi', {
        method: 'POST',
        body: JSON.stringify({
          type: 'mapel',
          NISN: nisn,
          Status: statusOverride,
          Tanggal: mapelTableDate || todayISO,
          Metode: `Mode Cepat QR (${selectedMapel})`,
          Mata_Pelajaran: selectedMapel,
        }),
      });
      setNotice(`Absensi Mapel (${statusOverride}): ${res.message}`);
      await loadAll();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : `QR ${nisn} gagal diproses.`);
    }
  };

  const handleApproveIzin = async (id: string, statusApprove: 'Disetujui' | 'Ditolak') => {
    try {
      await apiFetch(`/api/izin/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ statusApprove }),
      });
      setNotice(`Status izin diperbarui menjadi ${statusApprove}.`);
      await loadAll();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Gagal memperbarui status izin.');
    }
  };

  const handleSubmitIzinGuru = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!izinGuruAlasan.trim()) return;
    setIzinGuruBusy(true);
    try {
      await apiFetch('/api/izin', {
        method: 'POST',
        body: JSON.stringify({
          Jenis: izinGuruJenis,
          Durasi_Hari: izinGuruDurasi,
          Alasan: izinGuruAlasan.trim(),
          Kelas: guru?.Kelas_Wali || 'Guru/Staf',
        }),
      });
      setIzinGuruAlasan('');
      setIzinGuruDurasi(1);
      setIzinGuruOpen(false);
      setNotice('Pengajuan izin guru berhasil dikirim ke Kepala Sekolah untuk persetujuan.');
      await loadAll();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Gagal mengirim pengajuan izin guru.');
    } finally {
      setIzinGuruBusy(false);
    }
  };

  const handleDownloadExcel = async () => {
    if (!setting) return;
    await runBlockingTask(
      'Membuat Rekap Presensi Excel (.xlsx)...',
      () => {
        const file = exportRekapExcel({
          setting,
          kelas: activeKelas || 'Kelas',
          bulanLabel: selectedMonth,
          waliKelasNama: guru?.Nama_Guru || user?.Nama_Lengkap || 'Wali Kelas',
          rows: rekapRows,
        });
        setLastExportedFile(file);
        setNotice(`File Excel ${file} berhasil diunduh.`);
      },
      `Menyiapkan rekap Excel kelas ${activeKelas || 'Kelas'} (${selectedMonth}).`
    );
  };

  const handleDownloadPdf = async () => {
    if (!setting) {
      setNotice('Pengaturan sekolah belum dimuat.');
      return;
    }
    try {
      await runBlockingTask(
        'Membuat Laporan Rekap Resmi PDF...',
        async () => {
          const file = await exportRekapPDF({
            setting,
            kelas: activeKelas || 'Kelas',
            bulanLabel: selectedMonth,
            waliKelasNama: guru?.Nama_Guru || user?.Nama_Lengkap || 'Wali Kelas',
            waliKelasNip: guru?.NIP || '',
            waliKelasTTDMode: guru?.TTD_Mode === 'image' && guru?.TTD_Image_URL ? 'image' : 'barcode',
            waliKelasTTDImage: guru?.TTD_Image_URL || '',
            rows: rekapRows,
          });
          setLastExportedFile(file);
          setNotice(`File PDF resmi ${file} berhasil diunduh.`);
        },
        `Menyusun laporan PDF dan QR pengesahan kelas ${activeKelas || 'Kelas'}.`
      );
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Gagal membuat file PDF rekap.');
    }
  };

  const handleSendWaRekap = async () => {
    if (!token) return;
    const targetHp = (guru as SheetGuru | null)?.No_HP_Guru || user?.No_HP || '';
    if (!targetHp) {
      setNotice('Nomor WhatsApp Wali Kelas belum diisi pada Data Guru / User.');
      return;
    }
    const summaryText = [
      `STAR - Rekap Presensi Kelas ${activeKelas} (${selectedMonth})`,
      `Dokumen: ${lastExportedFile || `Laporan_STAR_${activeKelas}_${selectedMonth}.pdf`}`,
      `Total Siswa: ${rekapRows.length}`,
      ...rekapRows.slice(0, 10).map(
        (r) => `- ${r.nama}: H=${r.hadir}, T=${r.terlambat}, I=${r.izin}, S=${r.sakit}, A=${r.alpa} (${r.persentase}%)`
      ),
      'Kedisiplinan yang Terdata dengan Presisi.',
    ].join('\n');

    try {
      await runBlockingTask(
        'Mengirim Rekap Laporan ke WhatsApp...',
        async () => {
          const log = await sendWhatsAppViaServer(token, {
            targetHp,
            namaPenerima: guru?.Nama_Guru || user?.Nama_Lengkap || 'Wali Kelas',
            jenis: 'Rekap Bulanan Kelas',
            message: summaryText,
          });
          setNotice(`Kirim Rekap WA ke Wali Kelas (${targetHp}): ${log.Status} — ${log.Detail}`);
        },
        `Mengirim ringkasan presensi kelas ${activeKelas} ke WhatsApp Wali Kelas.`
      );
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Gagal mengirim rekap via Fonnte.');
    }
  };

  const handleKirimSekaligusServer = async () => {
    const validItems = selectedQueueItems.filter((i) => Boolean(i.phone));
    if (validItems.length === 0) {
      setNotice('Tidak ada nomor WhatsApp orang tua yang valid dari siswa terpilih.');
      return;
    }
    setBulkSendingBusy(true);
    try {
      await runBlockingTask(
        'Mengirim Pesan WhatsApp Massal ke Orang Tua...',
        async () => {
          const res = await apiFetch<{
            total: number;
            successCount: number;
            simCount: number;
            failCount: number;
          }>('/api/notifications/whatsapp/bulk', {
            method: 'POST',
            body: JSON.stringify({
              senderWa: walasPhoneInput,
              batchTitle:
                waSendMode === 'harian'
                  ? `WA Presensi Harian ${waDailyDate}`
                  : `WA Rekap ${selectedMonth}`,
              items: validItems.map((i) => ({
                targetHp: i.phone,
                namaPenerima: `Orang Tua ${i.nama}`,
                jenis:
                  waSendMode === 'harian'
                    ? `Presensi Harian ${waDailyDate}`
                    : `Rekap Presensi ${selectedMonth}`,
                message: i.message,
                nisn: i.nisn,
              })),
            }),
          });
          const desc =
            res.successCount > 0
              ? `${res.successCount} pesan berhasil dikirim langsung via Fonnte Gateway`
              : `${res.simCount} pesan dicatat dalam log simulasi (Token Fonnte belum aktif di server)`;
          setNotice(
            `Kirim Sekaligus Selesai: ${res.total} total diproses (${desc}${
              res.failCount > 0 ? `, ${res.failCount} gagal` : ''
            }).`
          );
          await loadAll();
        },
        `Mengirim ${waSendMode === 'harian' ? 'presensi harian' : 'rekap bulanan'} ke ${
          validItems.length
        } orang tua siswa terpilih.`
      );
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Gagal mengirim pesan WhatsApp massal.');
    } finally {
      setBulkSendingBusy(false);
    }
  };

  const handleCopyAllBroadcast = async () => {
    if (selectedQueueItems.length === 0) return;
    const lines = [
      `*STAR - Presensi Siswa Kelas ${activeKelas}* (${
        waSendMode === 'harian' ? waDailyDate : selectedMonth
      })`,
      `Pengirim: ${guru?.Nama_Guru || user?.Nama_Lengkap || 'Wali Kelas'} (${
        walasPhoneInput || 'Wali Kelas'
      })`,
      '----------------------------------------',
      ...selectedQueueItems.map((item, idx) => {
        return `[${idx + 1}] ${item.nama} (${item.nisn})\nNo. WA: ${
          item.phone || '(Kosong)'
        }\nStatus: ${item.status} (${item.detail})\nPesan:\n${
          item.message
        }\n----------------------------------------`;
      }),
    ].join('\n');

    try {
      await navigator.clipboard.writeText(lines);
      setCopiedBroadcast(true);
      setTimeout(() => setCopiedBroadcast(false), 3000);
      setNotice(`Daftar pesan ${selectedQueueItems.length} siswa berhasil disalin ke clipboard.`);
    } catch {
      setNotice('Gagal menyalin teks ke clipboard.');
    }
  };

  const cardCls =
    'rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5';
  const inputCls =
    'rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-slate-100';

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

      {/* WALAS & GURU MAPEL: Dashboard Interactive */}
      {activeTab === 'dashboard' && (
        <div className="space-y-6">
          <SchoolBanner
            settings={setting}
            userRole={roleMode}
            userName={user?.Nama_Lengkap || roleMode}
            quickStatText={
              roleMode === 'Walas'
                ? `Kelas ${activeKelas || '-'} • ${summary?.hadirHariIni ?? 0} Hadir`
                : `Mapel ${selectedMapel} • ${summary?.totalSiswa ?? 0} Siswa`
            }
          />

          <AttendanceValidationNotice
            mode="overview"
            scopeLabel={roleMode === 'Walas' ? `Kelas ${activeKelas || 'Perwalian'}` : 'Siswa Sekolah'}
            totalSiswa={summary?.totalSiswa ?? filteredSiswa.length}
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
                      (!activeKelas || roleMode !== 'Walas' || p.Kelas === activeKelas) &&
                      p.Status === 'Hadir' &&
                      Number.isFinite(p.Jarak_Meter) &&
                      p.Jarak_Meter > setting.Radius_Meter
                  ).length
                : 0
            }
            reviewTab={roleMode === 'Walas' ? 'absensi-kelas' : 'absensi-mapel'}
            reviewLabel={roleMode === 'Walas' ? 'Cek Absensi Kelas' : 'Cek Absensi Mapel'}
            scanTab="scan-gerbang"
            onRefresh={loadAll}
            onNavigate={onNavigate}
          />

          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <button
              type="button"
              onClick={() => onNavigate?.(roleMode === 'Walas' ? 'absensi-kelas' : 'absensi-mapel')}
              className="text-left rounded-2xl border border-blue-200 dark:border-blue-900/60 bg-gradient-to-br from-blue-600 to-indigo-700 p-5 text-white shadow-sm hover:shadow-md transition"
            >
              <p className="text-xs font-semibold text-blue-100">
                {roleMode === 'Walas' ? 'Kelas Perwalian' : 'Mata Pelajaran'}
              </p>
              <p className="mt-1.5 text-2xl font-extrabold truncate">
                {roleMode === 'Walas' ? activeKelas || '-' : selectedMapel}
              </p>
              <p className="mt-1 text-[11px] text-blue-100 tabular-nums">
                {summary?.totalSiswa ?? 0} Siswa &rarr;
              </p>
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
              <p className="mt-1 text-[11px] text-emerald-600 dark:text-emerald-300">Buka Laporan &rarr;</p>
            </button>
            <button
              type="button"
              onClick={() => onNavigate?.(roleMode === 'Walas' ? 'rekap-bulanan' : 'rekap-mapel')}
              className="text-left rounded-2xl border border-amber-200 dark:border-amber-900/60 bg-gradient-to-br from-amber-50 to-orange-50 dark:from-amber-950/40 dark:to-slate-900 p-5 hover:border-amber-400 transition"
            >
              <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">Terlambat</p>
              <p className="mt-1.5 text-3xl font-extrabold text-amber-600 dark:text-amber-400 tabular-nums">
                {summary?.terlambatHariIni ?? 0}
              </p>
              <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">Rekap Bulanan &rarr;</p>
            </button>
            <button
              type="button"
              onClick={() => onNavigate?.(roleMode === 'Walas' ? 'izin-kelas' : 'absensi-mapel')}
              className="text-left rounded-2xl border border-rose-200 dark:border-rose-900/60 bg-gradient-to-br from-rose-50 to-pink-50 dark:from-rose-950/40 dark:to-slate-900 p-5 hover:border-rose-400 transition"
            >
              <p className="text-xs font-semibold text-rose-700 dark:text-rose-300">Izin / Sakit / Alpa</p>
              <p className="mt-1.5 text-3xl font-extrabold text-rose-600 dark:text-rose-400 tabular-nums">
                {(summary?.izinSakitHariIni ?? 0) + (summary?.alpaHariIni ?? 0)}
              </p>
              <p className="mt-1 text-[11px] text-rose-600 dark:text-rose-300">
                {roleMode === 'Walas' ? 'Proses Izin →' : 'Mulai Scan QR →'}
              </p>
            </button>
          </div>

          {roleMode === 'Guru_Mapel' && (
            <div className="rounded-2xl border border-[#1E3A8A]/20 bg-gradient-to-r from-[#1E3A8A]/10 via-amber-500/10 to-emerald-500/10 p-5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Siap Memulai Presensi Mata Pelajaran?
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                  Buka pemindai QR Mode Cepat untuk mendata kehadiran siswa per jam pelajaran secara instan.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate?.('absensi-mapel')}
                className="inline-flex items-center gap-2 rounded-xl bg-[#1E3A8A] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#172e6e]"
              >
                <QrCode className="h-4 w-4 text-[#D4AF37]" />
                <span>Buka Mode Cepat Scan QR</span>
              </button>
            </div>
          )}

          <div className="rounded-2xl border border-[#1E3A8A]/20 bg-gradient-to-r from-[#1E3A8A]/10 via-[#D4AF37]/15 to-emerald-500/10 p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Petugas Piket Presensi Area Sekolah Hari Ini?
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                Gunakan scanner sekolah untuk memindai barcode presensi siswa yang telah tiba di area sekolah.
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

          {summary && <WeeklyAttendanceChart days={summary.weeklyChart} />}

          {/* Pengajuan Izin Guru / Staf (ke Kepala Sekolah) */}
          <div className={`${cardCls} space-y-4`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Pengajuan Izin / Sakit Guru (Persetujuan Kepala Sekolah)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Ajukan izin dinas, keperluan keluarga, atau sakit agar tercatat resmi oleh Kepala Sekolah.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIzinGuruOpen((v) => !v)}
                className="rounded-xl border border-[#1E3A8A]/30 dark:border-[#D4AF37]/40 bg-[#1E3A8A]/5 dark:bg-[#D4AF37]/10 px-3.5 py-2 text-xs font-bold text-[#1E3A8A] dark:text-[#D4AF37] hover:opacity-90"
              >
                {izinGuruOpen ? 'Tutup Form Izin' : '+ Ajukan Izin Guru'}
              </button>
            </div>

            {izinGuruOpen && (
              <form
                onSubmit={handleSubmitIzinGuru}
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-4 space-y-3"
              >
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Jenis
                    </label>
                    <select
                      value={izinGuruJenis}
                      onChange={(e) => setIzinGuruJenis(e.target.value as 'Izin' | 'Sakit')}
                      className={`w-full ${inputCls}`}
                    >
                      <option value="Izin">Izin</option>
                      <option value="Sakit">Sakit</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Durasi (Hari)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={14}
                      value={izinGuruDurasi}
                      onChange={(e) => setIzinGuruDurasi(Math.max(1, Number(e.target.value) || 1))}
                      className={`w-full ${inputCls} tabular-nums`}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Keterangan / Alasan
                    </label>
                    <input
                      required
                      value={izinGuruAlasan}
                      onChange={(e) => setIzinGuruAlasan(e.target.value)}
                      placeholder="Mis. Rapat Dinas / Sakit..."
                      className={`w-full ${inputCls}`}
                    />
                  </div>
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={izinGuruBusy}
                    className="rounded-xl bg-[#1E3A8A] px-4 py-2 text-xs font-bold text-white hover:bg-[#172e6e] disabled:opacity-50"
                  >
                    {izinGuruBusy ? 'Mengirim...' : 'Kirim Pengajuan ke Kepsek'}
                  </button>
                </div>
              </form>
            )}

            {myGuruIzinList.length > 0 && (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 border-t border-slate-100 dark:border-slate-800 pt-2">
                {myGuruIzinList.slice(0, 5).map((g, idx) => (
                  <div key={`${g.ID}-${idx}`} className="flex items-center justify-between gap-2 py-2 text-xs">
                    <div>
                      <p className="font-semibold text-slate-900 dark:text-white">
                        {g.Jenis} ({g.Durasi_Hari} hari) · {g.Tanggal}
                      </p>
                      <p className="text-slate-500 dark:text-slate-400">{g.Alasan}</p>
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                        g.Status_Approve === 'Disetujui'
                          ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : g.Status_Approve === 'Ditolak'
                            ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                            : 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                      }`}
                    >
                      {g.Status_Approve}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* WALAS: Absensi Manual & Live Kelas */}
      {activeTab === 'absensi-kelas' && (
        <div className="space-y-6">
          {hasPermission('absen_manual') && (
            <form onSubmit={handleManualPresensi} className={`${cardCls} space-y-3`}>
              <div className="flex items-center gap-2">
                <UserCheck className="h-5 w-5 text-[#1E3A8A] dark:text-[#D4AF37]" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Absen Manual Wali Kelas (Jika HP Siswa Rusak / Kendala Perangkat)
                </h3>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <select
                  value={manualNisn}
                  onChange={(e) => setManualNisn(e.target.value)}
                  className={`${inputCls} py-2.5`}
                >
                  {filteredSiswa.map((s, idx) => (
                    <option key={`${s.NISN}-${idx}`} value={s.NISN}>
                      {s.Nama} ({s.NISN})
                    </option>
                  ))}
                </select>
                <select
                  value={manualStatus}
                  onChange={(e) => setManualStatus(e.target.value as AttendanceStatus)}
                  className={`${inputCls} py-2.5`}
                >
                  <option value="Hadir">Hadir</option>
                  <option value="Terlambat">Terlambat</option>
                  <option value="Izin">Izin</option>
                  <option value="Sakit">Sakit</option>
                  <option value="Alpa">Alpa</option>
                </select>
                <button
                  type="submit"
                  className="rounded-xl bg-[#1E3A8A] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#172e6e]"
                >
                  Catat Presensi Manual
                </button>
              </div>
              {manualStatus === 'Terlambat' && (
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Alasan Keterlambatan Siswa
                  </label>
                  <input
                    type="text"
                    value={manualAlasanTerlambat}
                    onChange={(e) => setManualAlasanTerlambat(e.target.value)}
                    placeholder="Contoh: Macet lalu lintas, hujan deras, kendala transportasi..."
                    className={`w-full ${inputCls}`}
                  />
                </div>
              )}
            </form>
          )}

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="border-b border-slate-200 dark:border-slate-800 px-5 py-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Daftar Kehadiran Kelas {activeKelas || '-'}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    Menampilkan {filteredKelasPresensi.length} catatan{' '}
                    {kelasAllDays ? '(Semua Tanggal)' : `(Tanggal ${kelasDayFilter})`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setKelasAllDays((v) => !v)}
                  className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                    kelasAllDays
                      ? 'border-[#1E3A8A] bg-[#1E3A8A] text-white'
                      : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {kelasAllDays ? 'Kembali Filter Per Hari' : 'Tampilkan Semua Hari'}
                </button>
              </div>

              {/* Filter Per Hari, Status & Pencarian */}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                <div className="relative sm:col-span-2">
                  <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="text"
                    value={kelasSearchQuery}
                    onChange={(e) => setKelasSearchQuery(e.target.value)}
                    placeholder="Cari nama siswa, NISN, atau metode..."
                    className={`w-full ${inputCls} pl-9`}
                  />
                </div>
                <select
                  value={kelasStatusFilter}
                  onChange={(e) => setKelasStatusFilter(e.target.value)}
                  aria-label="Filter Status Kelas"
                  className={inputCls}
                >
                  <option value="ALL">Semua Status</option>
                  <option value="Hadir">Hadir</option>
                  <option value="Terlambat">Terlambat</option>
                  <option value="Izin">Izin</option>
                  <option value="Sakit">Sakit</option>
                  <option value="Alpa">Alpa</option>
                </select>
                <input
                  type="date"
                  disabled={kelasAllDays}
                  value={kelasDayFilter}
                  onChange={(e) => setKelasDayFilter(e.target.value)}
                  aria-label="Filter Per Hari"
                  className={`${inputCls} disabled:opacity-50`}
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Tanggal</th>
                    <th className="px-4 py-3 font-semibold">Nama Siswa</th>
                    <th className="px-4 py-3 font-semibold">Masuk / Pulang</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold">Metode</th>
                    {roleMode === 'Walas' && <th className="px-4 py-3 font-semibold text-right">Aksi</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredKelasPresensi.length === 0 ? (
                    <tr>
                      <td
                        colSpan={roleMode === 'Walas' ? 6 : 5}
                        className="px-4 py-8 text-center text-slate-500 dark:text-slate-400"
                      >
                        Belum ada catatan kehadiran pada tanggal / filter yang dipilih.
                      </td>
                    </tr>
                  ) : (
                    paginatedKelasPresensi.map((p, idx) => (
                      <tr key={`${p.ID}-${idx}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                        <td className="px-4 py-3 font-mono tabular-nums">{p.Tanggal}</td>
                        <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">{p.Nama}</td>
                        <td className="px-4 py-3 font-mono tabular-nums">
                          {p.Jam_Masuk} / {p.Jam_Pulang || '-'}
                        </td>
                        <td className="px-4 py-3 font-semibold">
                          <div>{p.Status}</div>
                          {p.Alasan_Terlambat && (
                            <div className="mt-0.5 text-[11px] font-normal text-amber-700 dark:text-amber-300">
                              Alasan: {p.Alasan_Terlambat}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-slate-500 dark:text-slate-400">{p.Metode}</td>
                        {roleMode === 'Walas' && (
                          <td className="px-4 py-3 text-right">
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
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <TablePagination
              currentPage={safeKelasPage}
              totalPages={kelasTotalPages}
              pageSize={kelasPageSize}
              totalItems={filteredKelasPresensi.length}
              onPageChange={setKelasPage}
              onPageSizeChange={setKelasPageSize}
            />
          </div>
        </div>
      )}

      {/* GURU MAPEL: Mode Cepat Scan QR + Tabel Kehadiran & Filter Lengkap */}
      {activeTab === 'absensi-mapel' && (
        <div className="space-y-6">
          <div className={`${cardCls} grid grid-cols-1 gap-4 sm:grid-cols-3`}>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Mata Pelajaran
              </label>
              <input
                value={selectedMapel}
                onChange={(e) => setSelectedMapel(e.target.value)}
                className={`w-full ${inputCls}`}
                placeholder="Mis. Matematika / Informatika"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Pilih Kelas
              </label>
              <select
                value={activeKelas}
                onChange={(e) => setSelectedKelas(e.target.value)}
                className={`w-full ${inputCls}`}
              >
                {classOptions.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Tanggal Pertemuan
              </label>
              <input
                type="date"
                value={mapelTableDate}
                onChange={(e) => setMapelTableDate(e.target.value)}
                className={`w-full ${inputCls}`}
              />
            </div>
          </div>

          {/* Ringkasan Kehadiran Mapel Hari Ini */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5">
              <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">Total Siswa Kelas</p>
              <p className="mt-1 text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums">
                {mapelSummary.total}
              </p>
            </div>
            <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 p-3.5">
              <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">Hadir</p>
              <p className="mt-1 text-2xl font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums">
                {mapelSummary.hadir}
              </p>
            </div>
            <div className="rounded-2xl border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 p-3.5">
              <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">Terlambat</p>
              <p className="mt-1 text-2xl font-extrabold text-amber-600 dark:text-amber-400 tabular-nums">
                {mapelSummary.terlambat}
              </p>
            </div>
            <div className="rounded-2xl border border-sky-200 dark:border-sky-900/60 bg-sky-50 dark:bg-sky-950/30 p-3.5">
              <p className="text-[11px] font-semibold text-sky-700 dark:text-sky-300">Izin / Sakit / Alpa</p>
              <p className="mt-1 text-2xl font-extrabold text-sky-700 dark:text-sky-400 tabular-nums">
                {mapelSummary.lainnya}
              </p>
            </div>
            <div className="col-span-2 sm:col-span-1 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-3.5">
              <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Belum Diabsen</p>
              <p className="mt-1 text-2xl font-extrabold text-slate-800 dark:text-slate-100 tabular-nums">
                {mapelSummary.belum}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <QrScannerBox
              continuous
              title={`Mode Cepat Scan QR — ${selectedMapel}`}
              subtitle="Scan kartu QR siswa satu per satu di pintu atau ruang kelas secara otomatis."
              onDecoded={(text) => void handleFastQrScan(text, quickMapelStatus)}
            />

            <div className={cardCls}>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div className="flex items-center gap-2">
                  <QrCode className="h-4 w-4 text-[#1E3A8A] dark:text-[#D4AF37]" />
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    Absen Cepat Daftar Siswa ({activeKelas})
                  </h4>
                </div>
                <select
                  value={quickMapelStatus}
                  onChange={(e) => setQuickMapelStatus(e.target.value as AttendanceStatus)}
                  aria-label="Status Absen Cepat"
                  className={inputCls}
                >
                  <option value="Hadir">Tandai: Hadir</option>
                  <option value="Terlambat">Tandai: Terlambat</option>
                  <option value="Izin">Tandai: Izin</option>
                  <option value="Sakit">Tandai: Sakit</option>
                  <option value="Alpa">Tandai: Alpa</option>
                </select>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-80 overflow-y-auto">
                {filteredSiswa.map((s, idx) => {
                  const rec = mapelTodayStatusMap.get(s.NISN);
                  return (
                    <div key={`${s.NISN}-${idx}`} className="flex items-center justify-between gap-2 py-2.5 text-xs">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 dark:text-white truncate">{s.Nama}</p>
                        <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {s.NISN}
                          {rec ? ` · Tercatat: ${rec.Status} (${rec.Jam_Masuk})` : ' · Belum absen mapel'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleFastQrScan(s.NISN, quickMapelStatus)}
                        className={`shrink-0 rounded-lg px-3 py-1.5 font-semibold transition whitespace-nowrap ${
                          rec
                            ? 'border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100'
                            : 'bg-[#1E3A8A] text-white hover:bg-[#172e6e]'
                        }`}
                      >
                        {rec ? `Ubah (${quickMapelStatus})` : `Tandai ${quickMapelStatus}`}
                      </button>
                    </div>
                  );
                })}
                {filteredSiswa.length === 0 && (
                  <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                    Belum ada siswa pada kelas {activeKelas}.
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Tabel Kehadiran Mata Pelajaran + Filter Lengkap */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="border-b border-slate-200 dark:border-slate-800 px-5 py-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                    Tabel Kehadiran Mata Pelajaran
                  </h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    Menampilkan {filteredMapelTable.length} catatan kehadiran{' '}
                    {mapelAllDates ? '(Semua Tanggal)' : `(Tanggal ${mapelTableDate})`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setMapelAllDates((v) => !v)}
                  className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                    mapelAllDates
                      ? 'border-[#1E3A8A] bg-[#1E3A8A] text-white'
                      : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {mapelAllDates ? 'Filter Tanggal Terpilih' : 'Tampilkan Semua Tanggal'}
                </button>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                <div className="relative sm:col-span-2">
                  <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="text"
                    value={mapelSearchQuery}
                    onChange={(e) => setMapelSearchQuery(e.target.value)}
                    placeholder="Cari nama siswa, NISN, atau mata pelajaran..."
                    className={`w-full ${inputCls} pl-9`}
                  />
                </div>
                <select
                  value={mapelSubjectScope}
                  onChange={(e) => setMapelSubjectScope(e.target.value as 'CURRENT' | 'ALL')}
                  aria-label="Filter Mata Pelajaran"
                  className={inputCls}
                >
                  <option value="CURRENT">Mapel: {selectedMapel || 'Aktif'}</option>
                  <option value="ALL">Semua Mata Pelajaran</option>
                </select>
                <div className="flex gap-1.5">
                  <select
                    value={mapelStatusFilter}
                    onChange={(e) => setMapelStatusFilter(e.target.value)}
                    aria-label="Filter Status Mapel"
                    className={`w-full ${inputCls}`}
                  >
                    <option value="ALL">Semua Status</option>
                    <option value="Hadir">Hadir</option>
                    <option value="Terlambat">Terlambat</option>
                    <option value="Izin">Izin</option>
                    <option value="Sakit">Sakit</option>
                    <option value="Alpa">Alpa</option>
                  </select>
                  {(mapelSearchQuery || mapelStatusFilter !== 'ALL' || mapelSubjectScope !== 'CURRENT' || mapelAllDates) && (
                    <button
                      type="button"
                      onClick={() => {
                        setMapelSearchQuery('');
                        setMapelStatusFilter('ALL');
                        setMapelSubjectScope('CURRENT');
                        setMapelAllDates(false);
                        setMapelTableDate(todayISO);
                      }}
                      className="shrink-0 rounded-xl border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      Reset
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Tanggal</th>
                    <th className="px-4 py-3 font-semibold">NISN</th>
                    <th className="px-4 py-3 font-semibold">Nama Siswa</th>
                    <th className="px-4 py-3 font-semibold">Kelas</th>
                    <th className="px-4 py-3 font-semibold">Mata Pelajaran</th>
                    <th className="px-4 py-3 font-semibold">Jam</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold">Metode</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredMapelTable.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-slate-500 dark:text-slate-400">
                        Belum ada catatan kehadiran mata pelajaran yang cocok dengan filter. Gunakan Scan QR atau Absen Cepat di atas.
                      </td>
                    </tr>
                  ) : (
                    paginatedMapelTable.map((p, idx) => (
                      <tr key={`${p.ID}-${idx}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                        <td className="px-4 py-3 font-mono tabular-nums">{p.Tanggal}</td>
                        <td className="px-4 py-3 font-mono tabular-nums">{p.NISN}</td>
                        <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">{p.Nama}</td>
                        <td className="px-4 py-3">{p.Kelas}</td>
                        <td className="px-4 py-3 font-semibold text-[#1E3A8A] dark:text-[#D4AF37]">
                          {p.Mata_Pelajaran || selectedMapel}
                        </td>
                        <td className="px-4 py-3 font-mono tabular-nums">{p.Jam_Masuk}</td>
                        <td className="px-4 py-3 font-semibold">{p.Status}</td>
                        <td className="px-4 py-3 text-slate-500 dark:text-slate-400">{p.Metode}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <TablePagination
              currentPage={safeMapelPage}
              totalPages={mapelTotalPages}
              pageSize={mapelPageSize}
              totalItems={filteredMapelTable.length}
              onPageChange={setMapelPage}
              onPageSizeChange={setMapelPageSize}
            />
          </div>
        </div>
      )}

      {/* WALAS: Kirim WhatsApp Harian & Bulanan ke Orang Tua */}
      {activeTab === 'kirim-laporan' && roleMode === 'Walas' && (
        <div className="space-y-6">
          <div className={`${cardCls} space-y-4`}>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Send className="h-4 w-4 text-[#D4AF37]" />
                  <span>Kirim WhatsApp Presensi ke Orang Tua (Harian &amp; Rekap Bulanan)</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Pilih mode pengiriman (Harian atau Rekap Bulanan), centang siswa kelas {activeKelas} satu per satu atau pilih semua, lalu kirim pesan langsung via tautan WhatsApp dari nomor Anda ({walasPhoneInput || 'Belum diisi'}).
                </p>
              </div>
              <div className="flex items-center gap-2">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">No. WA Walas:</label>
                <input
                  type="text"
                  value={walasPhoneInput}
                  onChange={(e) => setWalasPhoneInput(e.target.value)}
                  placeholder="6281234567890"
                  className={`${inputCls} font-mono w-40`}
                />
              </div>
            </div>

            {/* Mode Selector & Date / Month pickers */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setWaSendMode('harian')}
                  className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
                    waSendMode === 'harian'
                      ? 'bg-[#1E3A8A] text-white'
                      : 'border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  Mode Presensi Harian
                </button>
                <button
                  type="button"
                  onClick={() => setWaSendMode('bulanan')}
                  className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
                    waSendMode === 'bulanan'
                      ? 'bg-[#1E3A8A] text-white'
                      : 'border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  Mode Rekap Bulanan
                </button>
              </div>

              {waSendMode === 'harian' ? (
                <div className="flex items-center gap-2">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Tanggal Harian:</label>
                  <input
                    type="date"
                    value={waDailyDate}
                    onChange={(e) => setWaDailyDate(e.target.value)}
                    className={inputCls}
                  />
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Bulan Rekap:</label>
                  <input
                    type="month"
                    value={selectedMonth}
                    onChange={(e) => setSelectedMonth(e.target.value)}
                    className={inputCls}
                  />
                </div>
              )}
            </div>

            {/* Template editor */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Template Pesan WhatsApp ({waSendMode === 'harian' ? 'Harian' : 'Bulanan'})
              </label>
              <textarea
                rows={3}
                value={waSendMode === 'harian' ? waDailyTemplate : waMessageTemplate}
                onChange={(e) => {
                  if (waSendMode === 'harian') setWaDailyTemplate(e.target.value);
                  else setWaMessageTemplate(e.target.value);
                }}
                className={`w-full ${inputCls}`}
              />
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                {waSendMode === 'harian' ? (
                  <>Variabel: <code className="text-[#1E3A8A] dark:text-[#D4AF37]">[Nama Siswa]</code>, <code className="text-[#1E3A8A] dark:text-[#D4AF37]">[Kelas]</code>, <code className="text-[#1E3A8A] dark:text-[#D4AF37]">[Tanggal]</code>, <code className="text-[#1E3A8A] dark:text-[#D4AF37]">[Status]</code>, <code className="text-[#1E3A8A] dark:text-[#D4AF37]">[JamMasuk]</code>, <code className="text-[#1E3A8A] dark:text-[#D4AF37]">[JamPulang]</code>, <code className="text-[#1E3A8A] dark:text-[#D4AF37]">[Keterangan]</code>, <code className="text-[#1E3A8A] dark:text-[#D4AF37]">[NamaWalas]</code>.</>
                ) : (
                  <>Variabel: <code className="text-[#1E3A8A] dark:text-[#D4AF37]">[Nama Siswa]</code>, <code className="text-[#1E3A8A] dark:text-[#D4AF37]">[Kelas]</code>, <code className="text-[#1E3A8A] dark:text-[#D4AF37]">[Bulan]</code>, <code className="text-[#1E3A8A] dark:text-[#D4AF37]">[Hadir]</code>, <code className="text-[#1E3A8A] dark:text-[#D4AF37]">[Terlambat]</code>, <code className="text-[#1E3A8A] dark:text-[#D4AF37]">[Izin]</code>, <code className="text-[#1E3A8A] dark:text-[#D4AF37]">[Sakit]</code>, <code className="text-[#1E3A8A] dark:text-[#D4AF37]">[Alpa]</code>, <code className="text-[#1E3A8A] dark:text-[#D4AF37]">[Persentase]</code>, <code className="text-[#1E3A8A] dark:text-[#D4AF37]">[NamaWalas]</code>.</>
                )}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (waSendMode === 'harian') {
                      if (selectedDailyNisns.length === filteredSiswa.length) {
                        setSelectedDailyNisns([]);
                      } else {
                        setSelectedDailyNisns(filteredSiswa.map((s) => s.NISN));
                      }
                    } else {
                      if (selectedParentNisns.length === rekapRows.length) {
                        setSelectedParentNisns([]);
                      } else {
                        setSelectedParentNisns(rekapRows.map((r) => r.nisn));
                      }
                    }
                  }}
                  className="rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  {(waSendMode === 'harian' ? selectedDailyNisns.length : selectedParentNisns.length) ===
                  (waSendMode === 'harian' ? filteredSiswa.length : rekapRows.length)
                    ? 'Batalkan Semua Pilihan'
                    : 'Pilih Semua Siswa'}
                </button>
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                  Terpilih:{' '}
                  <span className="font-bold text-[#1E3A8A] dark:text-[#D4AF37]">
                    {waSendMode === 'harian' ? selectedDailyNisns.length : selectedParentNisns.length}
                  </span>{' '}
                  dari {waSendMode === 'harian' ? filteredSiswa.length : rekapRows.length} siswa
                </span>
              </div>

              {/* Action Buttons for Kirim Sekaligus */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={selectedQueueItems.length === 0 || bulkSendingBusy}
                  onClick={() => void handleKirimSekaligusServer()}
                  title="Kirim ke seluruh orang tua siswa terpilih secara otomatis via Server WhatsApp Gateway"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50 shadow-sm transition"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>Kirim Sekaligus via Server ({selectedQueueItems.length})</span>
                </button>

                <button
                  type="button"
                  disabled={selectedQueueItems.length === 0}
                  onClick={() => {
                    setQueueIndex(0);
                    setQueueModalOpen(true);
                  }}
                  title="Buka peluncur beruntun dari nomor WhatsApp pribadi Wali Kelas"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#1E3A8A] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#172e6e] disabled:opacity-50 shadow-sm transition"
                >
                  <Zap className="h-3.5 w-3.5 text-[#D4AF37]" />
                  <span>Peluncur Antrean WA Pribadi ({selectedQueueItems.length})</span>
                </button>

                <button
                  type="button"
                  disabled={selectedQueueItems.length === 0}
                  onClick={() => void handleCopyAllBroadcast()}
                  title="Salin nomor HP & pesan seluruh siswa terpilih untuk broadcast WA"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 transition"
                >
                  {copiedBroadcast ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>{copiedBroadcast ? 'Tersalin!' : 'Salin Pesan'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Table for Harian or Bulanan */}
          <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            {waSendMode === 'harian' ? (
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="px-4 py-3 w-10">
                      <input
                        type="checkbox"
                        checked={filteredSiswa.length > 0 && selectedDailyNisns.length === filteredSiswa.length}
                        onChange={(e) => {
                          if (e.target.checked) setSelectedDailyNisns(filteredSiswa.map((s) => s.NISN));
                          else setSelectedDailyNisns([]);
                        }}
                        className="rounded border-slate-300 text-[#1E3A8A] focus:ring-[#1E3A8A]"
                      />
                    </th>
                    <th className="px-4 py-3 font-semibold">Nama Siswa &amp; NISN</th>
                    <th className="px-4 py-3 font-semibold">No. HP Orang Tua</th>
                    <th className="px-4 py-3 font-semibold">Status Presensi ({waDailyDate})</th>
                    <th className="px-4 py-3 font-semibold text-right">Aksi WhatsApp Harian</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredSiswa.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                        Tidak ada siswa untuk kelas {activeKelas}.
                      </td>
                    </tr>
                  ) : (
                    filteredSiswa.map((s, idx) => {
                      const rec = presensiList.find((p) => p.NISN === s.NISN && p.Tanggal === waDailyDate && (!activeKelas || p.Kelas === activeKelas));
                      const status = rec?.Status || 'Belum Absen';
                      const jamMasuk = rec?.Jam_Masuk || '-';
                      const jamPulang = rec?.Jam_Pulang || '-';
                      const ket = rec?.Alasan_Terlambat || (rec?.Metode ? `Metode: ${rec.Metode}` : '-');
                      const ortuPhone = s.No_HP_Ortu || '';
                      const isSelected = selectedDailyNisns.includes(s.NISN);

                      const rawMsg = waDailyTemplate
                        .replaceAll('[Nama Siswa]', s.Nama)
                        .replaceAll('[Kelas]', activeKelas)
                        .replaceAll('[Tanggal]', waDailyDate)
                        .replaceAll('[Status]', status)
                        .replaceAll('[JamMasuk]', jamMasuk)
                        .replaceAll('[JamPulang]', jamPulang)
                        .replaceAll('[Keterangan]', ket)
                        .replaceAll('[NamaWalas]', guru?.Nama_Guru || user?.Nama_Lengkap || 'Wali Kelas');
                      const waUrl = ortuPhone ? `https://wa.me/${ortuPhone.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(rawMsg)}` : '';

                      return (
                        <tr key={`${s.NISN}-${idx}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                          <td className="px-4 py-3">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={(e) => {
                                if (e.target.checked) setSelectedDailyNisns((prev) => [...prev, s.NISN]);
                                else setSelectedDailyNisns((prev) => prev.filter((id) => id !== s.NISN));
                              }}
                              className="rounded border-slate-300 text-[#1E3A8A] focus:ring-[#1E3A8A]"
                            />
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-semibold text-slate-900 dark:text-white">{s.Nama}</div>
                            <div className="text-[11px] font-mono text-slate-500">{s.NISN}</div>
                          </td>
                          <td className="px-4 py-3 font-mono text-slate-700 dark:text-slate-300">
                            {ortuPhone || <span className="text-rose-500 italic">No. HP Ortu kosong</span>}
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                                status === 'Hadir'
                                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                  : status === 'Terlambat'
                                    ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                                    : status === 'Izin' || status === 'Sakit'
                                      ? 'bg-sky-100 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300'
                                      : status === 'Alpa'
                                        ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                                        : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                              }`}
                            >
                              {status}
                            </span>
                            <div className="mt-0.5 text-[10px] text-slate-500 font-mono">
                              Masuk: {jamMasuk} · Pulang: {jamPulang}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right">
                            {ortuPhone ? (
                              <a
                                href={waUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 shadow-sm transition"
                              >
                                <Send className="h-3.5 w-3.5" />
                                <span>Kirim WA Harian</span>
                              </a>
                            ) : (
                              <span className="text-[11px] text-slate-400 italic">No. HP kosong</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="px-4 py-3 w-10">
                      <input
                        type="checkbox"
                        checked={rekapRows.length > 0 && selectedParentNisns.length === rekapRows.length}
                        onChange={(e) => {
                          if (e.target.checked) setSelectedParentNisns(rekapRows.map((r) => r.nisn));
                          else setSelectedParentNisns([]);
                        }}
                        className="rounded border-slate-300 text-[#1E3A8A] focus:ring-[#1E3A8A]"
                      />
                    </th>
                    <th className="px-4 py-3 font-semibold">Nama Siswa &amp; NISN</th>
                    <th className="px-4 py-3 font-semibold">No. HP Orang Tua</th>
                    <th className="px-4 py-3 font-semibold text-right">Kehadiran (H/T/I/S/A)</th>
                    <th className="px-4 py-3 font-semibold text-right">Persentase</th>
                    <th className="px-4 py-3 font-semibold text-right">Aksi WhatsApp Bulanan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {rekapRows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                        Tidak ada data siswa untuk kelas {activeKelas}.
                      </td>
                    </tr>
                  ) : (
                    rekapRows.map((r, idx) => {
                      const siswaObj = siswaList.find((s) => s.NISN === r.nisn);
                      const ortuPhone = siswaObj?.No_HP_Ortu || '';
                      const isSelected = selectedParentNisns.includes(r.nisn);
                      const rawMsg = waMessageTemplate
                        .replaceAll('[Nama Siswa]', r.nama)
                        .replaceAll('[Kelas]', activeKelas)
                        .replaceAll('[Bulan]', selectedMonth)
                        .replaceAll('[Hadir]', String(r.hadir))
                        .replaceAll('[Terlambat]', String(r.terlambat))
                        .replaceAll('[Izin]', String(r.izin))
                        .replaceAll('[Sakit]', String(r.sakit))
                        .replaceAll('[Alpa]', String(r.alpa))
                        .replaceAll('[Persentase]', String(r.persentase))
                        .replaceAll('[NamaWalas]', guru?.Nama_Guru || user?.Nama_Lengkap || 'Wali Kelas');
                      const waUrl = ortuPhone ? `https://wa.me/${ortuPhone.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(rawMsg)}` : '';

                      return (
                        <tr key={`${r.nisn}-${idx}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                          <td className="px-4 py-3">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={(e) => {
                                if (e.target.checked) setSelectedParentNisns((prev) => [...prev, r.nisn]);
                                else setSelectedParentNisns((prev) => prev.filter((id) => id !== r.nisn));
                              }}
                              className="rounded border-slate-300 text-[#1E3A8A] focus:ring-[#1E3A8A]"
                            />
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-semibold text-slate-900 dark:text-white">{r.nama}</div>
                            <div className="text-[11px] font-mono text-slate-500">{r.nisn}</div>
                          </td>
                          <td className="px-4 py-3 font-mono text-slate-700 dark:text-slate-300">
                            {ortuPhone || <span className="text-rose-500 italic">No. HP Ortu kosong</span>}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums">
                            <span className="text-emerald-600">{r.hadir}</span> /{' '}
                            <span className="text-amber-600">{r.terlambat}</span> /{' '}
                            <span className="text-sky-600">{r.izin}</span> /{' '}
                            <span className="text-sky-600">{r.sakit}</span> /{' '}
                            <span className="text-rose-600">{r.alpa}</span>
                          </td>
                          <td className="px-4 py-3 text-right font-mono font-bold tabular-nums text-[#1E3A8A] dark:text-[#D4AF37]">
                            {r.persentase}%
                          </td>
                          <td className="px-4 py-3 text-right">
                            {ortuPhone ? (
                              <a
                                href={waUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 shadow-sm transition"
                              >
                                <Send className="h-3.5 w-3.5" />
                                <span>Kirim WA Bulanan</span>
                              </a>
                            ) : (
                              <span className="text-[11px] text-slate-400 italic">No. HP kosong</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            )}
          </div>

          {/* Modal Peluncur Antrean WhatsApp Pribadi (Nomor Walas) */}
          {queueModalOpen && selectedQueueItems.length > 0 && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs">
              <div className="w-full max-w-lg rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
                <div className="flex items-center justify-between bg-[#11295B] px-6 py-4 text-white">
                  <div className="flex items-center gap-3">
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#D4AF37] text-[#11295B]">
                      <Zap className="h-5 w-5" />
                    </span>
                    <div>
                      <h3 className="text-sm font-bold">Peluncur Antrean WhatsApp Pribadi</h3>
                      <p className="text-[11px] text-slate-300">
                        Siswa ke-{queueIndex + 1} dari {selectedQueueItems.length} terpilih ({activeKelas})
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setQueueModalOpen(false)}
                    className="rounded-lg p-1 text-slate-300 hover:bg-white/10 hover:text-white"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>

                {/* Progress bar */}
                <div className="h-1.5 w-full bg-slate-100 dark:bg-slate-800">
                  <div
                    className="h-full bg-emerald-500 transition-all duration-300"
                    style={{
                      width: `${((queueIndex + 1) / selectedQueueItems.length) * 100}%`,
                    }}
                  />
                </div>

                {(() => {
                  const current = selectedQueueItems[queueIndex] || selectedQueueItems[0];
                  if (!current) return null;
                  const hasPhone = Boolean(current.phone);

                  return (
                    <div className="p-6 space-y-4">
                      {/* Student info card */}
                      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-4 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                              NAMA SISWA
                            </span>
                            <h4 className="text-base font-extrabold text-slate-900 dark:text-white">
                              {current.nama}
                            </h4>
                            <p className="text-xs font-mono text-slate-500">
                              NISN: {current.nisn} · Kelas {current.kelas}
                            </p>
                          </div>
                          <span className="rounded-full bg-[#1E3A8A]/10 text-[#1E3A8A] dark:bg-[#D4AF37]/15 dark:text-[#D4AF37] px-3 py-1 text-xs font-bold">
                            {current.status}
                          </span>
                        </div>

                        <div className="pt-2 border-t border-slate-200 dark:border-slate-700/60 flex items-center justify-between text-xs">
                          <span className="text-slate-500">No. WhatsApp Orang Tua:</span>
                          <span
                            className={`font-mono font-bold ${
                              hasPhone ? 'text-slate-900 dark:text-white' : 'text-rose-500'
                            }`}
                          >
                            {hasPhone ? current.phone : 'Belum Terdaftar'}
                          </span>
                        </div>
                      </div>

                      {/* Message preview */}
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                          Pratinjau Pesan yang Akan Dikirim:
                        </label>
                        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-3 text-xs text-slate-700 dark:text-slate-200 max-h-36 overflow-y-auto whitespace-pre-wrap font-sans">
                          {current.message}
                        </div>
                      </div>

                      {/* Big action button */}
                      <div>
                        {hasPhone ? (
                          <a
                            href={current.waUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => {
                              if (queueIndex + 1 < selectedQueueItems.length) {
                                setQueueIndex((i) => i + 1);
                              }
                            }}
                            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 py-3.5 px-4 text-sm font-extrabold text-white shadow-lg shadow-emerald-600/20 hover:from-emerald-500 hover:to-teal-500 transition text-center"
                          >
                            <Send className="h-4 w-4" />
                            <span>
                              Kirim ke WhatsApp &amp; Lanjut ke Siswa Berikutnya ({queueIndex + 1}/
                              {selectedQueueItems.length})
                            </span>
                          </a>
                        ) : (
                          <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 p-3 text-xs text-rose-700 dark:text-rose-300 text-center">
                            Nomor WhatsApp Orang Tua kosong. Klik &quot;Lewati Siswa Ini&quot; untuk lanjut.
                          </div>
                        )}
                      </div>

                      {/* Step navigation & controls */}
                      <div className="flex items-center justify-between pt-2">
                        <button
                          type="button"
                          disabled={queueIndex === 0}
                          onClick={() => setQueueIndex((i) => Math.max(0, i - 1))}
                          className="inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
                        >
                          <ChevronLeft className="h-4 w-4" />
                          <span>Sebelumnya</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setQueueModalOpen(false)}
                          className="rounded-xl px-3 py-2 text-xs font-semibold text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                        >
                          Selesai / Tutup
                        </button>

                        <button
                          type="button"
                          disabled={queueIndex + 1 >= selectedQueueItems.length}
                          onClick={() =>
                            setQueueIndex((i) => Math.min(selectedQueueItems.length - 1, i + 1))
                          }
                          className="inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
                        >
                          <span>Lewati Siswa Ini</span>
                          <ChevronRight className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })()}
              </div>
            </div>
          )}
        </div>
      )}

      {/* REKAP BULANAN & EXPORT EXCEL / PDF / KIRIM WA (Walas & Guru Mapel) */}
      {(activeTab === 'rekap-bulanan' || activeTab === 'rekap-mapel') && (
        <div className="space-y-5">
          <div className={`${cardCls} flex flex-wrap items-end justify-between gap-4`}>
            <div className="flex flex-wrap gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">Kelas</label>
                <select
                  value={activeKelas}
                  onChange={(e) => setSelectedKelas(e.target.value)}
                  disabled={roleMode === 'Walas' && Boolean(guru?.Kelas_Wali)}
                  className={inputCls}
                >
                  {classOptions.map((k) => (
                    <option key={k} value={k}>
                      {k}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Bulan Rekap
                </label>
                <input
                  type="month"
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  className={inputCls}
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {hasPermission('export_reports') && (
                <>
                  <button
                    type="button"
                    onClick={handleDownloadExcel}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    <FileSpreadsheet className="h-4 w-4" /> Download Excel (.xlsx)
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDownloadPdf()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#1E3A8A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#172e6e]"
                  >
                    <FileDown className="h-4 w-4 text-[#D4AF37]" /> Download PDF Resmi
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setSignatureModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#1E3A8A]/30 dark:border-[#D4AF37]/40 bg-[#1E3A8A]/5 dark:bg-[#D4AF37]/10 px-3.5 py-2 text-xs font-bold text-[#1E3A8A] dark:text-[#D4AF37] hover:bg-[#1E3A8A]/10"
              >
                <PenTool className="h-4 w-4" />
                <span>Atur TTD Barcode / Gambar</span>
              </button>
              {roleMode === 'Walas' && hasPermission('send_whatsapp') && (
                <button
                  type="button"
                  onClick={() => void handleSendWaRekap()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#D4AF37] px-4 py-2 text-xs font-bold text-[#11295B] hover:bg-[#c59f2e]"
                >
                  <Send className="h-4 w-4" /> Kirim ke WA Wali Kelas
                </button>
              )}
            </div>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="px-4 py-3 font-semibold">Nama Siswa</th>
                  <th className="px-4 py-3 font-semibold text-right">Hadir</th>
                  <th className="px-4 py-3 font-semibold text-right">Terlambat</th>
                  <th className="px-4 py-3 font-semibold text-right">Izin</th>
                  <th className="px-4 py-3 font-semibold text-right">Sakit</th>
                  <th className="px-4 py-3 font-semibold text-right">Alpa</th>
                  <th className="px-4 py-3 font-semibold text-right">Persentase</th>
                </tr>
              </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {paginatedRekapRows.map((r, idx) => (
                    <tr key={`${r.nisn}-${idx}`}>
                      <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">{r.nama}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                        {r.hadir}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-amber-600 dark:text-amber-400">
                        {r.terlambat}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-sky-600 dark:text-sky-400">
                        {r.izin}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-sky-600 dark:text-sky-400">
                        {r.sakit}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-rose-600 dark:text-rose-400">
                        {r.alpa}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-bold tabular-nums text-[#1E3A8A] dark:text-[#D4AF37]">
                        {r.persentase}%
                      </td>
                    </tr>
                  ))}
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
        </div>
      )}

      {/* WALAS: Izin Kelas Saya dengan Filter */}
      {activeTab === 'izin-kelas' && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="border-b border-slate-200 dark:border-slate-800 px-5 py-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Persetujuan Izin &amp; Sakit Kelas {activeKelas}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  Menampilkan {filteredIzinKelas.length} dari {izinList.length} pengajuan izin
                </p>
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
                  placeholder="Cari nama siswa, NISN, atau alasan..."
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
            {filteredIzinKelas.map((izn, idx) => (
              <div key={`${izn.ID}-${idx}`} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 text-xs">
                <div>
                  <p className="font-bold text-slate-900 dark:text-white">
                    {izn.Nama} — {izn.Jenis} ({izn.Durasi_Hari} Hari)
                  </p>
                  <p className="text-slate-600 dark:text-slate-300 mt-0.5">
                    {izn.Tanggal} · {izn.Alasan}
                  </p>
                  <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                    Status: <strong>{izn.Status_Approve}</strong>
                    {izn.Diapprove_Oleh ? ` · oleh ${izn.Diapprove_Oleh}` : ''}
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
            {filteredIzinKelas.length === 0 && (
              <p className="px-5 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                Tidak ada pengajuan izin di kelas Anda yang cocok dengan filter.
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
                <h3 className="text-sm font-bold">Edit Kehadiran Siswa (Wali Kelas)</h3>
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

      <SignatureModal
        open={signatureModalOpen}
        title={`Tanda Tangan Digital: ${guru?.Nama_Guru || user?.Nama_Lengkap || ''}`}
        subtitle={roleMode === 'Walas' ? `Wali Kelas (${guru?.Kelas_Wali || activeKelas || '-'})` : 'Guru Mata Pelajaran'}
        roleLabel={roleMode === 'Walas' ? `Wali Kelas (${guru?.Kelas_Wali || activeKelas || '-'})` : 'Guru Mapel'}
        nama={guru?.Nama_Guru || user?.Nama_Lengkap || 'Guru'}
        nip={guru?.NIP || user?.NISN_NIP_Terkait || ''}
        initialMode={guru?.TTD_Mode === 'image' && guru?.TTD_Image_URL ? 'image' : 'barcode'}
        initialImageUrl={guru?.TTD_Image_URL || ''}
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
            await Promise.all([loadAll(), refreshMe()]);
            setNotice('Tanda tangan digital laporan berhasil disimpan ke database.');
          } catch (err) {
            setNotice(err instanceof Error ? err.message : 'Gagal menyimpan tanda tangan digital.');
          } finally {
            setSignatureSaving(false);
          }
        }}
      />
    </div>
  );
};
