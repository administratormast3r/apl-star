import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bell,
  CheckCircle2,
  FileDown,
  FileText,
  Search,
  Upload,
  User,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { buildRekapRows, exportRekapPDF } from '../../lib/export-utils';
import type { SheetIzin, SheetPresensi, WhatsAppLog } from '../../types/star';
import { FingerprintAttendance } from '../attendance/FingerprintAttendance';
import { ThreeStepAttendanceFlow } from '../attendance/ThreeStepAttendanceFlow';
import { AttendanceValidationNotice } from '../ui/AttendanceValidationNotice';
import { SchoolBanner } from '../ui/SchoolBanner';
import { StudentMonthlyAttendanceChart } from '../ui/StudentMonthlyAttendanceChart';
import { TablePagination } from '../ui/TablePagination';

interface StudentParentDashboardProps {
  activeTab: string;
  roleMode: 'Siswa' | 'Ortu';
  onNavigate?: (tabId: string) => void;
}

export const StudentParentDashboard: React.FC<StudentParentDashboardProps> = ({
  activeTab,
  roleMode,
  onNavigate,
}) => {
  const { apiFetch, siswa, user, settings, hasPermission, runBlockingTask } = useAuth();
  const [presensiList, setPresensiList] = useState<SheetPresensi[]>([]);
  const [izinList, setIzinList] = useState<SheetIzin[]>([]);
  const [waLogs, setWaLogs] = useState<WhatsAppLog[]>([]);

  const SAKIT_CATEGORIES = [
    'Sakit Ringan (Flu / Demam / Istirahat Mandiri)',
    'Sakit Berat / Rawat Inap (Rumah Sakit / Klinik)',
    'Pemeriksaan Medis / Kontrol Dokter Terjadwal',
    'Sakit Lainnya',
  ];

  const IZIN_CATEGORIES = [
    'Tugas Sekolah / Delegasi Lomba / Dinas Resmi (OSN/O2SN/FLS2N)',
    'Keperluan Keluarga Mendesak',
    'Acara / Upacara Adat / Keagamaan',
    'Urusan Administrasi Resmi (SIM / Paspor / KTP)',
    'Izin Lainnya',
  ];

  const SAKIT_PRESETS = [
    'Demam tinggi & flu',
    'Sakit kepala / pusing berat',
    'Gangguan pencernaan / magh',
    'Rawat inap di rumah sakit',
    'Surat istirahat dokter terlampir',
  ];

  const IZIN_PRESETS = [
    'Tugas delegasi lomba resmi sekolah',
    'Keperluan keluarga mendesak',
    'Menghadiri acara pernikahan keluarga',
    'Keluarga berduka / lelayu',
    'Pengurusan dokumen administrasi resmi',
  ];

  // Izin Form with draft persistence so closing app won't wipe unsent text
  const izinDraftKey = `star_izin_draft_${siswa?.NISN || 'guest'}`;
  const loadIzinDraft = () => {
    try {
      const raw = localStorage.getItem(izinDraftKey);
      return raw
        ? (JSON.parse(raw) as {
            jenis?: 'Sakit' | 'Izin';
            kategori?: string;
            alasan?: string;
            durasi?: number;
          })
        : {};
    } catch {
      return {};
    }
  };
  const savedIzin = loadIzinDraft();

  const [jenisIzin, setJenisIzin] = useState<'Sakit' | 'Izin'>(savedIzin.jenis || 'Sakit');
  const [kategoriAlasan, setKategoriAlasan] = useState<string>(
    savedIzin.kategori || SAKIT_CATEGORIES[0]
  );
  const [alasan, setAlasan] = useState(savedIzin.alasan || '');
  const [durasi, setDurasi] = useState(savedIzin.durasi || 1);
  const [buktiDataUrl, setBuktiDataUrl] = useState('');
  const [previewPhotoUrl, setPreviewPhotoUrl] = useState<string | null>(null);
  const [submittingIzin, setSubmittingIzin] = useState(false);
  const [notice, setNotice] = useState('');

  // Filters for Riwayat Kehadiran
  const [riwayatQuery, setRiwayatQuery] = useState('');
  const [riwayatStatus, setRiwayatStatus] = useState<string>('ALL');
  const [riwayatDate, setRiwayatDate] = useState('');
  const [riwayatPage, setRiwayatPage] = useState(1);
  const [riwayatPageSize, setRiwayatPageSize] = useState(10);

  useEffect(() => {
    if (!siswa) return;
    try {
      localStorage.setItem(
        izinDraftKey,
        JSON.stringify({ jenis: jenisIzin, kategori: kategoriAlasan, alasan, durasi })
      );
    } catch {
      // ignore
    }
  }, [siswa, izinDraftKey, jenisIzin, kategoriAlasan, alasan, durasi]);

  const loadData = useCallback(async () => {
    const [pres, izn, logs] = await Promise.all([
      apiFetch<SheetPresensi[]>('/api/presensi'),
      apiFetch<SheetIzin[]>('/api/izin'),
      apiFetch<WhatsAppLog[]>('/api/notifications/logs'),
    ]);
    setPresensiList(pres);
    setIzinList(izn);
    setWaLogs(logs);
  }, [apiFetch]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const today = new Date().toISOString().slice(0, 10);
  const todayRecord = presensiList.find((p) => p.Tanggal === today && !p.Mata_Pelajaran) || null;
  const todayIzin = izinList.find((i) => i.Tanggal === today && i.Tipe_Pemohon !== 'Guru') || null;
  const hadirTotal = presensiList.filter((p) => p.Status === 'Hadir' || p.Status === 'Terlambat').length;
  const attendancePct =
    presensiList.length > 0 ? Math.round((hadirTotal / presensiList.length) * 100) : 100;

  const filteredRiwayat = useMemo(() => {
    const q = riwayatQuery.trim().toLowerCase();
    return presensiList.filter((p) => {
      if (riwayatStatus !== 'ALL' && p.Status !== riwayatStatus) return false;
      if (riwayatDate && p.Tanggal !== riwayatDate) return false;
      if (q) {
        const hay = `${p.Tanggal} ${p.Status} ${p.Metode || ''} ${p.Mata_Pelajaran || ''} ${p.Alasan_Terlambat || ''} ${p.Jam_Masuk}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [presensiList, riwayatQuery, riwayatStatus, riwayatDate]);

  useEffect(() => {
    setRiwayatPage(1);
  }, [riwayatQuery, riwayatStatus, riwayatDate]);

  const riwayatTotalPages = Math.max(1, Math.ceil(filteredRiwayat.length / riwayatPageSize));
  const safeRiwayatPage = Math.min(riwayatPage, riwayatTotalPages);
  const paginatedRiwayat = filteredRiwayat.slice(
    (safeRiwayatPage - 1) * riwayatPageSize,
    safeRiwayatPage * riwayatPageSize
  );

  const handleBuktiUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onloadend = () => {
      setBuktiDataUrl(String(reader.result || ''));
    };
    reader.readAsDataURL(file);
  };

  const handleSubmitIzin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!alasan.trim() && !kategoriAlasan) return;
    setSubmittingIzin(true);
    try {
      const fullAlasan = kategoriAlasan
        ? `[${kategoriAlasan}] ${alasan.trim()}`
        : alasan.trim();

      await apiFetch('/api/izin', {
        method: 'POST',
        body: JSON.stringify({
          Jenis: jenisIzin,
          Alasan: fullAlasan,
          Durasi_Hari: durasi,
          Bukti_Foto_URL: buktiDataUrl,
        }),
      });
      setNotice(
        roleMode === 'Ortu'
          ? `Pengajuan ${jenisIzin} untuk ananda ${siswa?.Nama || 'siswa'} (${durasi} hari) berhasil dikirim ke Wali Kelas.`
          : `Pengajuan ${jenisIzin} (${durasi} hari) berhasil dikirim ke Wali Kelas.`
      );
      setAlasan('');
      setBuktiDataUrl('');
      try {
        localStorage.removeItem(izinDraftKey);
      } catch {
        // ignore
      }
      await loadData();
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Gagal mengirim pengajuan.');
    } finally {
      setSubmittingIzin(false);
    }
  };

  const handleDownloadAnakPdf = async () => {
    if (!siswa || !settings) return;
    await runBlockingTask(
      'Membuat Laporan Kehadiran PDF...',
      async () => {
        const month = new Date().toISOString().slice(0, 7);
        const rows = buildRekapRows([siswa], presensiList.filter((p) => p.Tanggal.startsWith(month)));
        await exportRekapPDF({
          setting: settings,
          kelas: siswa.Kelas,
          bulanLabel: month,
          waliKelasNama: 'Wali Kelas',
          rows,
        });
      },
      `Menyiapkan rekap PDF resmi untuk ${siswa.Nama}.`
    );
  };

  const cardCls =
    'rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5';

  if (!siswa || !settings) {
    return (
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 text-sm text-slate-600 dark:text-slate-300">
        Data profil siswa belum tertaut pada akun ini. Hubungi Admin Sekolah untuk menautkan NISN Anda.
      </div>
    );
  }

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

      {/* SISWA: Beranda Absen */}
      {roleMode === 'Siswa' && activeTab === 'dashboard' && (
        <div className="space-y-5">
          <SchoolBanner
            settings={settings}
            userRole="Siswa"
            userName={user?.Nama_Lengkap || siswa.Nama}
            quickStatText={`Kehadiran Saya ${attendancePct}% • ${siswa.Kelas}`}
          />

          <AttendanceValidationNotice
            mode="student"
            roleMode="Siswa"
            studentName={siswa.Nama}
            todayRecord={todayRecord}
            todayIzin={todayIzin}
            settings={settings}
            onRefresh={loadData}
            onNavigate={onNavigate}
          />

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <button
              type="button"
              onClick={() => onNavigate?.('riwayat')}
              className="text-left rounded-2xl border border-blue-200 dark:border-blue-900/60 bg-gradient-to-br from-blue-600 to-indigo-700 p-5 text-white shadow-sm hover:shadow-md transition"
            >
              <p className="text-xs font-semibold text-blue-100">Status Hari Ini</p>
              <p className="mt-1.5 text-xl font-extrabold">
                {todayRecord
                  ? todayRecord.Jam_Masuk && todayRecord.Jam_Masuk !== '-'
                    ? `${todayRecord.Status} (${todayRecord.Jam_Masuk})`
                    : todayRecord.Status
                  : 'Belum Absen'}
              </p>
              <p className="mt-1 text-[11px] text-blue-100">Lihat Riwayat &rarr;</p>
            </button>
            <button
              type="button"
              onClick={() => onNavigate?.('laporan')}
              className="text-left rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-gradient-to-br from-emerald-50 to-teal-50 dark:from-emerald-950/50 dark:to-slate-900 p-5 hover:border-emerald-400 transition"
            >
              <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">Persentase Kehadiran</p>
              <p className="mt-1.5 text-2xl font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums">
                {attendancePct}%
              </p>
              <p className="mt-1 text-[11px] text-emerald-600 dark:text-emerald-300">Buka Laporan Saya &rarr;</p>
            </button>
            <button
              type="button"
              onClick={() => onNavigate?.('profil')}
              className="text-left rounded-2xl border border-amber-200 dark:border-amber-900/60 bg-gradient-to-br from-amber-50 to-orange-50 dark:from-amber-950/40 dark:to-slate-900 p-5 hover:border-amber-400 transition"
            >
              <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">Identitas Kelas</p>
              <p className="mt-1.5 text-xl font-bold text-slate-900 dark:text-white">{siswa.Kelas}</p>
              <p className="text-xs font-mono text-amber-700 dark:text-amber-300 tabular-nums">
                NISN {siswa.NISN} • Profil &rarr;
              </p>
            </button>
          </div>

          {hasPermission('take_attendance') && (
            <div className="grid grid-cols-1 gap-5 xl:grid-cols-2 items-start">
              <FingerprintAttendance
                siswa={siswa}
                settings={settings}
                todayRecord={todayRecord}
                onSuccess={() => void loadData()}
              />
              <ThreeStepAttendanceFlow
                siswa={siswa}
                settings={settings}
                todayRecord={todayRecord}
                onSuccess={() => void loadData()}
              />
            </div>
          )}

          <StudentMonthlyAttendanceChart
            presensiList={presensiList}
            studentName={siswa.Nama}
            onOpenRiwayat={() => onNavigate?.('riwayat')}
          />
        </div>
      )}

      {/* ORANG TUA: Pantau Anak */}
      {roleMode === 'Ortu' && activeTab === 'dashboard' && (
        <div className="space-y-5">
          <SchoolBanner
            settings={settings}
            userRole="Ortu"
            userName={user?.Nama_Lengkap || 'Orang Tua'}
            quickStatText={
              todayRecord
                ? todayRecord.Jam_Masuk && todayRecord.Jam_Masuk !== '-'
                  ? `${todayRecord.Status} (${todayRecord.Jam_Masuk})`
                  : todayRecord.Status
                : 'Belum Presensi Hari Ini'
            }
          />

          <AttendanceValidationNotice
            mode="student"
            roleMode="Ortu"
            studentName={siswa.Nama}
            todayRecord={todayRecord}
            todayIzin={todayIzin}
            settings={settings}
            onRefresh={loadData}
            onNavigate={onNavigate}
          />

          <div className="rounded-2xl border border-[#1E3A8A]/20 bg-gradient-to-r from-[#1E3A8A] to-indigo-800 p-6 text-white shadow-sm">
            <p className="text-xs font-semibold text-[#FCD34D]">Pemantauan Real-Time Orang Tua</p>
            <h3 className="mt-1 text-xl sm:text-2xl font-extrabold">
              {todayRecord
                ? todayRecord.Status === 'Hadir' || todayRecord.Status === 'Terlambat'
                  ? `Anak Anda sudah hadir jam ${todayRecord.Jam_Masuk}`
                  : `Status ananda hari ini: ${todayRecord.Status}`
                : 'Ananda belum melakukan presensi hari ini'}
            </h3>
            <p className="mt-2 text-xs text-slate-200">
              {siswa.Nama} · Kelas {siswa.Kelas} · NISN {siswa.NISN}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
            <button
              type="button"
              onClick={() => onNavigate?.('laporan')}
              className="text-left rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-gradient-to-br from-emerald-50 to-teal-50 dark:from-emerald-950/50 dark:to-slate-900 p-5 hover:border-emerald-400 transition"
            >
              <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">Persentase Kehadiran</p>
              <p className="mt-1.5 text-3xl font-extrabold text-emerald-700 dark:text-emerald-400 tabular-nums">
                {attendancePct}%
              </p>
              <p className="mt-1 text-[11px] text-emerald-600 dark:text-emerald-300">Laporan &rarr;</p>
            </button>
            <button
              type="button"
              onClick={() => onNavigate?.('notifikasi')}
              className="text-left rounded-2xl border border-amber-200 dark:border-amber-900/60 bg-gradient-to-br from-amber-50 to-orange-50 dark:from-amber-950/40 dark:to-slate-900 p-5 hover:border-amber-400 transition"
            >
              <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">Total Tercatat</p>
              <p className="mt-1.5 text-3xl font-extrabold text-slate-900 dark:text-white tabular-nums">
                {presensiList.length}
              </p>
              <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">Log Notifikasi WA &rarr;</p>
            </button>
            <div className={`col-span-2 sm:col-span-1 ${cardCls} flex items-center justify-between`}>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Rekap Bulanan PDF</p>
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-200 mt-0.5">
                  Laporan resmi ananda
                </p>
              </div>
              {hasPermission('export_reports') && (
                <button
                  type="button"
                  onClick={() => void handleDownloadAnakPdf()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#1E3A8A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#172e6e]"
                >
                  <FileDown className="h-4 w-4 text-[#D4AF37]" /> PDF
                </button>
              )}
            </div>
          </div>

          <StudentMonthlyAttendanceChart
            presensiList={presensiList}
            studentName={siswa.Nama}
            onOpenRiwayat={() => onNavigate?.('riwayat')}
          />
        </div>
      )}

      {/* RIWAYAT ABSEN (Siswa & Ortu) */}
      {(activeTab === 'riwayat' || (roleMode === 'Ortu' && activeTab === 'dashboard')) && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="border-b border-slate-200 dark:border-slate-800 px-5 py-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Riwayat Kehadiran {siswa.Nama}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  Menampilkan {filteredRiwayat.length} dari {presensiList.length} catatan kehadiran
                </p>
              </div>
              {roleMode === 'Ortu' && hasPermission('export_reports') && (
                <button
                  type="button"
                  onClick={() => void handleDownloadAnakPdf()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-[#1E3A8A] dark:text-[#D4AF37]"
                >
                  <FileDown className="h-3.5 w-3.5" /> Unduh Rekap PDF
                </button>
              )}
            </div>

            {/* Filter Pencarian Riwayat Kehadiran */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
              <div className="relative sm:col-span-2">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={riwayatQuery}
                  onChange={(e) => setRiwayatQuery(e.target.value)}
                  placeholder="Cari tanggal, metode, mapel, atau jam..."
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 py-2 pl-9 pr-3 text-xs text-slate-900 dark:text-white"
                />
              </div>
              <select
                value={riwayatStatus}
                onChange={(e) => setRiwayatStatus(e.target.value)}
                aria-label="Filter Status Kehadiran"
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white"
              >
                <option value="ALL">Semua Status</option>
                <option value="Hadir">Hadir</option>
                <option value="Terlambat">Terlambat</option>
                <option value="Izin">Izin</option>
                <option value="Sakit">Sakit</option>
                <option value="Alpa">Alpa</option>
              </select>
              <div className="flex gap-1.5">
                <input
                  type="date"
                  value={riwayatDate}
                  onChange={(e) => setRiwayatDate(e.target.value)}
                  aria-label="Filter Tanggal"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-2 text-xs text-slate-900 dark:text-white"
                />
                {(riwayatQuery || riwayatStatus !== 'ALL' || riwayatDate) && (
                  <button
                    type="button"
                    onClick={() => {
                      setRiwayatQuery('');
                      setRiwayatStatus('ALL');
                      setRiwayatDate('');
                    }}
                    className="shrink-0 rounded-xl border border-slate-300 dark:border-slate-700 px-2.5 py-2 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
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
                  <th className="px-4 py-3 font-semibold">Jam Masuk</th>
                  <th className="px-4 py-3 font-semibold">Jam Pulang</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold">Metode</th>
                  <th className="px-4 py-3 font-semibold">Jarak</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredRiwayat.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-500 dark:text-slate-400">
                      Tidak ada riwayat kehadiran yang cocok dengan filter pencarian.
                    </td>
                  </tr>
                ) : (
                  paginatedRiwayat.map((p, idx) => (
                    <tr key={`${p.ID}-${idx}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                      <td className="px-4 py-3 font-mono tabular-nums">{p.Tanggal}</td>
                      <td className="px-4 py-3 font-mono tabular-nums">{p.Jam_Masuk}</td>
                      <td className="px-4 py-3 font-mono tabular-nums">{p.Jam_Pulang || '-'}</td>
                      <td className="px-4 py-3 font-semibold">
                        <div>{p.Status}</div>
                        {p.Alasan_Terlambat && (
                          <div className="mt-0.5 text-[11px] font-normal text-amber-700 dark:text-amber-300">
                            Alasan: {p.Alasan_Terlambat}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-500 dark:text-slate-400">
                        {p.Mata_Pelajaran ? `${p.Metode} (${p.Mata_Pelajaran})` : p.Metode}
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums">{p.Jarak_Meter}m</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <TablePagination
            currentPage={safeRiwayatPage}
            totalPages={riwayatTotalPages}
            pageSize={riwayatPageSize}
            totalItems={filteredRiwayat.length}
            onPageChange={setRiwayatPage}
            onPageSizeChange={setRiwayatPageSize}
          />
        </div>
      )}

      {/* SISWA & ORANG TUA: Ajukan Izin / Sakit */}
      {(roleMode === 'Siswa' || roleMode === 'Ortu') && activeTab === 'izin' && (
        <div className="space-y-6">
          <form onSubmit={handleSubmitIzin} className={`${cardCls} space-y-4`}>
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <FileText className="h-5 w-5 text-[#1E3A8A] dark:text-[#D4AF37]" />
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    {roleMode === 'Ortu'
                      ? `Ajukan Izin / Sakit untuk Ananda ${siswa.Nama}`
                      : 'Ajukan Izin / Sakit'}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {siswa.Nama} &middot; NISN {siswa.NISN} &middot; Kelas {siswa.Kelas}
                  </p>
                </div>
              </div>
              <div className="text-right">
                <span className="text-[10px] rounded-lg bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 font-semibold px-2 py-1">
                  {durasi <= 3 ? 'Verifikasi Wali Kelas' : 'Verifikasi Berjenjang WKS'}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Jenis Pengajuan
                </label>
                <select
                  value={jenisIzin}
                  onChange={(e) => {
                    const newJenis = e.target.value as 'Sakit' | 'Izin';
                    setJenisIzin(newJenis);
                    setKategoriAlasan(
                      newJenis === 'Sakit' ? SAKIT_CATEGORIES[0] : IZIN_CATEGORIES[0]
                    );
                  }}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2.5 text-xs font-semibold text-slate-900 dark:text-white"
                >
                  <option value="Sakit">Sakit</option>
                  <option value="Izin">Izin</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Kategori Alasan
                </label>
                <select
                  value={kategoriAlasan}
                  onChange={(e) => setKategoriAlasan(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2.5 text-xs text-slate-900 dark:text-white"
                >
                  {(jenisIzin === 'Sakit' ? SAKIT_CATEGORIES : IZIN_CATEGORIES).map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Durasi Tidak Masuk (Hari)
                </label>
                <div className="relative flex items-center">
                  <input
                    type="number"
                    min={1}
                    max={14}
                    value={durasi}
                    onChange={(e) => setDurasi(Math.max(1, Number(e.target.value) || 1))}
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 py-2.5 pl-3 pr-14 text-xs font-semibold tabular-nums text-slate-900 dark:text-white"
                  />
                  <span className="pointer-events-none absolute right-3 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                    Hari
                  </span>
                </div>
              </div>
            </div>

            {/* Quick Presets */}
            <div>
              <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                Pilihan Cepat Alasan (Klik untuk Mengisi):
              </p>
              <div className="flex flex-wrap gap-1.5">
                {(jenisIzin === 'Sakit' ? SAKIT_PRESETS : IZIN_PRESETS).map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      if (!alasan.trim()) {
                        setAlasan(preset);
                      } else if (!alasan.includes(preset)) {
                        setAlasan((prev) => `${prev}, ${preset}`);
                      }
                    }}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1 text-[11px] text-slate-700 dark:text-slate-200 hover:border-[#1E3A8A] hover:bg-blue-50 dark:hover:bg-blue-950/40 transition"
                  >
                    + {preset}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                Keterangan Tambahan / Penjelasan Detail
              </label>
              <textarea
                required
                rows={3}
                value={alasan}
                onChange={(e) => setAlasan(e.target.value)}
                placeholder="Tuliskan keterangan detail sakit/izin, kondisi ananda, atau nama kegiatan dinas..."
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-xs text-slate-900 dark:text-white focus:border-[#1E3A8A] focus:outline-hidden"
              />
            </div>

            {/* Photo Upload with Thumbnail Preview */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-3">
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition">
                  <Upload className="h-4 w-4" />
                  <span>{buktiDataUrl ? 'Ganti Foto Surat/Bukti' : 'Upload Foto Surat / Bukti'}</span>
                  <input type="file" accept="image/*" onChange={handleBuktiUpload} className="hidden" />
                </label>
                {buktiDataUrl && (
                  <div className="flex items-center gap-2">
                    <img
                      src={buktiDataUrl}
                      alt="Thumbnail Bukti"
                      onClick={() => setPreviewPhotoUrl(buktiDataUrl)}
                      className="h-9 w-9 rounded-lg object-cover border border-slate-300 dark:border-slate-700 cursor-pointer shadow-xs hover:opacity-90"
                    />
                    <button
                      type="button"
                      onClick={() => setBuktiDataUrl('')}
                      className="text-[11px] text-rose-600 dark:text-rose-400 hover:underline"
                    >
                      Hapus
                    </button>
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={submittingIzin}
                className="rounded-xl bg-[#1E3A8A] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#172e6e] disabled:opacity-50 transition"
              >
                {submittingIzin ? 'Mengirim...' : 'Kirim Pengajuan'}
              </button>
            </div>
          </form>

          {/* History of submissions */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="border-b border-slate-100 dark:border-slate-800 px-5 py-3.5 bg-slate-50 dark:bg-slate-800/50 flex items-center justify-between">
              <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                Riwayat Pengajuan Izin / Sakit
              </h4>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                {izinList.length} pengajuan
              </span>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {izinList.length === 0 ? (
                <p className="px-5 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  Belum ada pengajuan izin atau sakit yang diajukan.
                </p>
              ) : (
                izinList.map((i, idx) => (
                  <div
                    key={`${i.ID}-${idx}`}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-4 text-xs hover:bg-slate-50 dark:hover:bg-slate-800/40 transition"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-slate-900 dark:text-white">
                          {i.Jenis} &middot; {i.Durasi_Hari} Hari
                        </span>
                        <span className="font-mono text-slate-500 dark:text-slate-400 tabular-nums text-[11px]">
                          ({i.Tanggal})
                        </span>
                        {i.Alasan.includes('[Diajukan Orang Tua]') && (
                          <span className="rounded-md bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 px-1.5 py-0.5 text-[10px] font-semibold">
                            Orang Tua
                          </span>
                        )}
                      </div>
                      <p className="text-slate-600 dark:text-slate-300 text-xs break-words">
                        {i.Alasan}
                      </p>
                      {i.Diapprove_Oleh && (
                        <p className="text-[11px] text-slate-400 dark:text-slate-500">
                          Diverifikasi oleh: <span className="font-medium text-slate-700 dark:text-slate-300">{i.Diapprove_Oleh}</span>
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {i.Bukti_Foto_URL && (
                        <button
                          type="button"
                          onClick={() => setPreviewPhotoUrl(i.Bukti_Foto_URL)}
                          className="rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          Lihat Surat
                        </button>
                      )}
                      <span
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                          i.Status_Approve === 'Disetujui'
                            ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                            : i.Status_Approve === 'Ditolak'
                              ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300'
                              : 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {i.Status_Approve}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Modal Lightbox Preview Foto Surat */}
          {previewPhotoUrl && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4">
              <div className="relative max-h-[90vh] max-w-2xl overflow-hidden rounded-2xl bg-white dark:bg-slate-900 p-4 shadow-xl">
                <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800 mb-3">
                  <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    Lampiran Foto Surat / Bukti Izin
                  </h4>
                  <button
                    type="button"
                    onClick={() => setPreviewPhotoUrl(null)}
                    className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    Tutup
                  </button>
                </div>
                <img
                  src={previewPhotoUrl}
                  alt="Bukti Izin Surat"
                  className="max-h-[70vh] w-auto rounded-xl object-contain mx-auto"
                />
              </div>
            </div>
          )}
        </div>
      )}


      {/* ORANG TUA: Notifikasi WA */}
      {roleMode === 'Ortu' && activeTab === 'notifikasi' && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
          <div className="px-5 py-4 flex items-center gap-2">
            <Bell className="h-4 w-4 text-[#1E3A8A] dark:text-[#D4AF37]" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Riwayat Notifikasi WhatsApp Fonnte
            </h3>
          </div>
          {waLogs.map((l, idx) => (
            <div key={`${l.ID}-${idx}`} className="px-5 py-4 text-xs space-y-1">
              <div className="flex justify-between">
                <span className="font-bold text-slate-900 dark:text-white">{l.Jenis}</span>
                <span className="font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                  {l.Timestamp.slice(0, 16).replace('T', ' ')}
                </span>
              </div>
              <pre className="whitespace-pre-wrap font-sans text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800 rounded-xl p-3">
                {l.Pesan}
              </pre>
            </div>
          ))}
          {waLogs.length === 0 && (
            <p className="px-5 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              Belum ada notifikasi WhatsApp untuk ananda.
            </p>
          )}
        </div>
      )}

      {/* PROFIL (Siswa & Ortu) */}
      {activeTab === 'profil' && (
        <div className={`${cardCls} p-6 space-y-4`}>
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#1E3A8A] text-[#D4AF37]">
              <User className="h-6 w-6" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">{siswa.Nama}</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                NISN {siswa.NISN} · Kelas {siswa.Kelas}
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs pt-2 border-t border-slate-100 dark:border-slate-800">
            <div>
              <span className="text-slate-500 dark:text-slate-400">No. WhatsApp Orang Tua</span>
              <p className="font-mono font-semibold text-slate-900 dark:text-white mt-0.5">
                {siswa.No_HP_Ortu || '-'}
              </p>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400">Status Registrasi Fingerprint</span>
              <p className="font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5 inline-flex items-center gap-1">
                <CheckCircle2 className="h-3.5 w-3.5" />
                {siswa.Fingerprint_ID || siswa.Fingerprint_Template_JSON
                  ? `Terdaftar di Sheet Siswa${siswa.Fingerprint_ID ? ` (${siswa.Fingerprint_ID})` : ''}`
                  : 'Belum Terdaftar (Daftarkan via Admin)'}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
