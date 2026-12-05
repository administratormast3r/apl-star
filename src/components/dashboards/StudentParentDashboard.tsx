import QRCode from 'qrcode';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bell,
  CheckCircle2,
  Download,
  FileDown,
  FileText,
  QrCode,
  Search,
  Upload,
  User,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { buildRekapRows, exportRekapPDF } from '../../lib/export-utils';
import type { SheetIzin, SheetPresensi, WhatsAppLog } from '../../types/star';
import { ThreeStepAttendanceFlow } from '../attendance/ThreeStepAttendanceFlow';
import { SchoolBanner } from '../ui/SchoolBanner';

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
  const { apiFetch, siswa, user, settings, hasPermission } = useAuth();
  const [presensiList, setPresensiList] = useState<SheetPresensi[]>([]);
  const [izinList, setIzinList] = useState<SheetIzin[]>([]);
  const [waLogs, setWaLogs] = useState<WhatsAppLog[]>([]);
  const [qrImageUrl, setQrImageUrl] = useState('');

  // Izin Form with draft persistence so closing app won't wipe unsent text
  const izinDraftKey = `star_izin_draft_${siswa?.NISN || 'guest'}`;
  const loadIzinDraft = () => {
    try {
      const raw = localStorage.getItem(izinDraftKey);
      return raw ? (JSON.parse(raw) as { jenis?: 'Sakit' | 'Izin'; alasan?: string; durasi?: number }) : {};
    } catch {
      return {};
    }
  };
  const savedIzin = loadIzinDraft();

  const [jenisIzin, setJenisIzin] = useState<'Sakit' | 'Izin'>(savedIzin.jenis || 'Sakit');
  const [alasan, setAlasan] = useState(savedIzin.alasan || '');
  const [durasi, setDurasi] = useState(savedIzin.durasi || 1);
  const [buktiDataUrl, setBuktiDataUrl] = useState('');
  const [notice, setNotice] = useState('');

  // Filters for Riwayat Kehadiran
  const [riwayatQuery, setRiwayatQuery] = useState('');
  const [riwayatStatus, setRiwayatStatus] = useState<string>('ALL');
  const [riwayatDate, setRiwayatDate] = useState('');

  useEffect(() => {
    if (!siswa) return;
    try {
      localStorage.setItem(izinDraftKey, JSON.stringify({ jenis: jenisIzin, alasan, durasi }));
    } catch {
      // ignore
    }
  }, [siswa, izinDraftKey, jenisIzin, alasan, durasi]);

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

  useEffect(() => {
    if (!siswa) return;
    void QRCode.toDataURL(siswa.QR_Code_Data || `STAR:${siswa.NISN}`, {
      width: 280,
      margin: 2,
      color: { dark: '#1E3A8A', light: '#FFFFFF' },
    }).then(setQrImageUrl);
  }, [siswa]);

  const today = new Date().toISOString().slice(0, 10);
  const todayRecord = presensiList.find((p) => p.Tanggal === today && !p.Mata_Pelajaran) || null;
  const hadirTotal = presensiList.filter((p) => p.Status === 'Hadir' || p.Status === 'Terlambat').length;
  const attendancePct =
    presensiList.length > 0 ? Math.round((hadirTotal / presensiList.length) * 100) : 100;

  const filteredRiwayat = useMemo(() => {
    const q = riwayatQuery.trim().toLowerCase();
    return presensiList.filter((p) => {
      if (riwayatStatus !== 'ALL' && p.Status !== riwayatStatus) return false;
      if (riwayatDate && p.Tanggal !== riwayatDate) return false;
      if (q) {
        const hay = `${p.Tanggal} ${p.Status} ${p.Metode || ''} ${p.Mata_Pelajaran || ''} ${p.Jam_Masuk}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [presensiList, riwayatQuery, riwayatStatus, riwayatDate]);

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
    try {
      await apiFetch('/api/izin', {
        method: 'POST',
        body: JSON.stringify({
          Jenis: jenisIzin,
          Alasan: alasan,
          Durasi_Hari: durasi,
          Bukti_Foto_URL: buktiDataUrl,
        }),
      });
      setNotice('Pengajuan Izin/Sakit berhasil dikirim ke Wali Kelas.');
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
    }
  };

  const handleDownloadAnakPdf = async () => {
    if (!siswa || !settings) return;
    const month = new Date().toISOString().slice(0, 7);
    const rows = buildRekapRows([siswa], presensiList.filter((p) => p.Tanggal.startsWith(month)));
    await exportRekapPDF({
      setting: settings,
      kelas: siswa.Kelas,
      bulanLabel: month,
      waliKelasNama: 'Wali Kelas',
      rows,
    });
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
              onClick={() => onNavigate?.('kartu-qr')}
              className="text-left rounded-2xl border border-amber-200 dark:border-amber-900/60 bg-gradient-to-br from-amber-50 to-orange-50 dark:from-amber-950/40 dark:to-slate-900 p-5 hover:border-amber-400 transition"
            >
              <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">Identitas Kelas &amp; QR</p>
              <p className="mt-1.5 text-xl font-bold text-slate-900 dark:text-white">{siswa.Kelas}</p>
              <p className="text-xs font-mono text-amber-700 dark:text-amber-300 tabular-nums">
                NISN {siswa.NISN} • Kartu QR &rarr;
              </p>
            </button>
          </div>

          {hasPermission('take_attendance') && (
            <ThreeStepAttendanceFlow
              siswa={siswa}
              settings={settings}
              todayRecord={todayRecord}
              onSuccess={() => void loadData()}
            />
          )}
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
                  filteredRiwayat.map((p, idx) => (
                    <tr key={`${p.ID}-${idx}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                      <td className="px-4 py-3 font-mono tabular-nums">{p.Tanggal}</td>
                      <td className="px-4 py-3 font-mono tabular-nums">{p.Jam_Masuk}</td>
                      <td className="px-4 py-3 font-mono tabular-nums">{p.Jam_Pulang || '-'}</td>
                      <td className="px-4 py-3 font-semibold">{p.Status}</td>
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
        </div>
      )}

      {/* SISWA: Ajukan Izin / Sakit */}
      {roleMode === 'Siswa' && activeTab === 'izin' && (
        <div className="space-y-6">
          <form onSubmit={handleSubmitIzin} className={`${cardCls} space-y-4`}>
            <div className="flex items-center gap-2">
              <FileText className="h-5 w-5 text-[#1E3A8A] dark:text-[#D4AF37]" />
              <h3 className="text-base font-bold text-slate-900 dark:text-white">Ajukan Izin / Sakit</h3>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Jenis Pengajuan
                </label>
                <select
                  value={jenisIzin}
                  onChange={(e) => setJenisIzin(e.target.value as 'Sakit' | 'Izin')}
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2.5 text-xs text-slate-900 dark:text-white"
                >
                  <option value="Sakit">Sakit</option>
                  <option value="Izin">Izin</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  Lama / Durasi Tidak Masuk (Jumlah Hari)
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
                <p className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">
                  Isi angka jumlah hari izin/sakit (1 – 14 hari; &gt; 3 hari diproses WKS Kesiswaan).
                </p>
              </div>
            </div>
            <textarea
              required
              rows={3}
              value={alasan}
              onChange={(e) => setAlasan(e.target.value)}
              placeholder="Tuliskan alasan sakit/izin secara jelas..."
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-xs text-slate-900 dark:text-white"
            />
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800">
                <Upload className="h-4 w-4" />
                <span>{buktiDataUrl ? 'Foto Surat Terlampir ✓' : 'Upload Foto Surat / Bukti'}</span>
                <input type="file" accept="image/*" onChange={handleBuktiUpload} className="hidden" />
              </label>
              <button
                type="submit"
                className="rounded-xl bg-[#1E3A8A] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#172e6e]"
              >
                Kirim Pengajuan
              </button>
            </div>
          </form>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
            {izinList.map((i, idx) => (
              <div key={`${i.ID}-${idx}`} className="flex items-center justify-between px-5 py-3.5 text-xs">
                <div>
                  <p className="font-bold text-slate-900 dark:text-white">
                    {i.Jenis} ({i.Durasi_Hari} hari) · {i.Tanggal}
                  </p>
                  <p className="text-slate-600 dark:text-slate-300">{i.Alasan}</p>
                </div>
                <span className="font-semibold text-[#1E3A8A] dark:text-[#D4AF37]">{i.Status_Approve}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SISWA: Kartu Siswa (QR Saya) */}
      {roleMode === 'Siswa' && activeTab === 'kartu-qr' && (
        <div className="mx-auto max-w-sm rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-sm">
          <div className="bg-[#1E3A8A] px-6 py-4 text-white flex items-center justify-between">
            <div>
              <p className="text-xs font-bold text-[#D4AF37]">KARTU PELAJAR STAR</p>
              <p className="text-xs text-slate-200">{settings.Nama_Sekolah}</p>
            </div>
            <QrCode className="h-6 w-6 text-[#D4AF37]" />
          </div>
          <div className="p-6 text-center">
            {qrImageUrl && (
              <img
                src={qrImageUrl}
                alt={`QR Kartu Siswa ${siswa.Nama}`}
                className="mx-auto h-52 w-52 rounded-xl border border-slate-200 dark:border-slate-700 bg-white p-2"
              />
            )}
            <h3 className="mt-4 text-lg font-extrabold text-slate-900 dark:text-white">{siswa.Nama}</h3>
            <p className="text-xs font-mono text-slate-600 dark:text-slate-300 tabular-nums">
              NISN: {siswa.NISN}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Kelas {siswa.Kelas}
            </p>
            {qrImageUrl && (
              <a
                href={qrImageUrl}
                download={`QR_STAR_${siswa.NISN}.png`}
                className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#1E3A8A] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#172e6e]"
              >
                <Download className="h-4 w-4" /> Unduh QR Kartu Siswa
              </a>
            )}
          </div>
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
              <span className="text-slate-500 dark:text-slate-400">Status Enrollment Wajah</span>
              <p className="font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5 inline-flex items-center gap-1">
                <CheckCircle2 className="h-3.5 w-3.5" />
                {siswa.Face_Descriptor_JSON ? 'Terdaftar di Sheet Siswa' : 'Menunggu Scan Pertama / Admin'}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
