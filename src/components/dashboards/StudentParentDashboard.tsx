import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bell,
  BellRing,
  CheckCheck,
  CheckCircle2,
  Clock,
  FileDown,
  FileText,
  Fingerprint,
  MessageSquare,
  Search,
  ShieldAlert,
  Smartphone,
  Upload,
  User,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { buildRekapRows, exportRekapPDF } from '../../lib/export-utils';
import {
  getBrowserNotificationPermission,
  getExistingPushSubscription,
  isParentPushSupported,
  subscribeParentPushNotifications,
  unsubscribeParentPushNotifications,
} from '../../lib/parent-push';
import { wibMonthISO, wibTodayISO } from '../../lib/wib-date';
import type { ParentNotification, SheetIzin, SheetPresensi, SignatureMode, WhatsAppLog } from '../../types/star';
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
  const { apiFetch, siswa, user, settings, hasPermission, runBlockingTask, refreshMe } = useAuth();
  const [presensiList, setPresensiList] = useState<SheetPresensi[]>([]);
  const [izinList, setIzinList] = useState<SheetIzin[]>([]);
  const [waLogs, setWaLogs] = useState<WhatsAppLog[]>([]);
  const [guruSignatures, setGuruSignatures] = useState<
    Array<{
      NIP: string;
      Nama_Guru: string;
      Role_Guru: string;
      Kelas_Wali: string;
      TTD_Mode?: SignatureMode;
      TTD_Image_URL?: string;
    }>
  >([]);
  const [parentNotifs, setParentNotifs] = useState<ParentNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notifPermission, setNotifPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    getBrowserNotificationPermission()
  );
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [testPushBusy, setTestPushBusy] = useState(false);
  const [pushFeedback, setPushFeedback] = useState('');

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
  const [waPhoneInput, setWaPhoneInput] = useState(siswa?.No_HP_Ortu || '');
  const [waBusy, setWaBusy] = useState(false);
  const [waNotice, setWaNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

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
    const [pres, izn, logs, pNotifs, sigs] = await Promise.all([
      apiFetch<SheetPresensi[]>('/api/presensi'),
      apiFetch<SheetIzin[]>('/api/izin'),
      apiFetch<WhatsAppLog[]>('/api/notifications/logs'),
      apiFetch<{ items: ParentNotification[]; unreadCount: number }>('/api/parent-notifications').catch(() => ({
        items: [] as ParentNotification[],
        unreadCount: 0,
      })),
      apiFetch<typeof guruSignatures>('/api/guru/signatures').catch(() => []),
    ]);
    setPresensiList(pres);
    setIzinList(izn);
    setWaLogs(logs);
    setGuruSignatures(sigs);
    setParentNotifs(pNotifs.items || []);
    setUnreadCount(pNotifs.unreadCount || 0);
    window.dispatchEvent(new CustomEvent('star-parent-notif-unread', { detail: pNotifs.unreadCount || 0 }));
  }, [apiFetch]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    setNotifPermission(getBrowserNotificationPermission());
    void getExistingPushSubscription().then((sub) => {
      setPushSubscribed(Boolean(sub));
    });
  }, []);

  useEffect(() => {
    const onLiveNotif = () => {
      void loadData();
    };
    window.addEventListener('star-parent-notif', onLiveNotif);
    return () => {
      window.removeEventListener('star-parent-notif', onLiveNotif);
    };
  }, [loadData]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(''), 5000);
    return () => clearTimeout(t);
  }, [notice]);

  useEffect(() => {
    setWaPhoneInput(siswa?.No_HP_Ortu || '');
  }, [siswa?.No_HP_Ortu]);

  useEffect(() => {
    if (!waNotice) return;
    const t = setTimeout(() => setWaNotice(null), 5000);
    return () => clearTimeout(t);
  }, [waNotice]);

  useEffect(() => {
    if (!pushFeedback) return;
    const t = setTimeout(() => setPushFeedback(''), 5000);
    return () => clearTimeout(t);
  }, [pushFeedback]);

  const today = wibTodayISO();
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

  const handleEnablePush = async () => {
    setPushBusy(true);
    setPushFeedback('');
    try {
      const res = await subscribeParentPushNotifications(apiFetch);
      setNotifPermission(res.permission);
      setPushSubscribed(res.pushRegistered);
      setPushFeedback(res.message);
    } catch (err) {
      setPushFeedback(err instanceof Error ? err.message : 'Gagal mengaktifkan notifikasi HP.');
    } finally {
      setPushBusy(false);
    }
  };

  const handleDisablePush = async () => {
    setPushBusy(true);
    setPushFeedback('');
    try {
      await unsubscribeParentPushNotifications(apiFetch);
      setPushSubscribed(false);
      setPushFeedback('Langganan notifikasi latar belakang perangkat ini telah dimatikan.');
    } catch (err) {
      setPushFeedback(err instanceof Error ? err.message : 'Gagal mematikan langganan push.');
    } finally {
      setPushBusy(false);
    }
  };

  const handleTestPush = async () => {
    setTestPushBusy(true);
    setPushFeedback('');
    try {
      await apiFetch('/api/parent-notifications/test', { method: 'POST' });
      setPushFeedback('Notifikasi uji coba dikirim! Periksa bilah notifikasi HP/browser dan daftar di bawah.');
      await loadData();
    } catch (err) {
      setPushFeedback(err instanceof Error ? err.message : 'Gagal mengirim uji notifikasi.');
    } finally {
      setTestPushBusy(false);
    }
  };

  const handleMarkNotifRead = async (id: string) => {
    try {
      const res = await apiFetch<{ unreadCount: number }>('/api/parent-notifications/read', {
        method: 'POST',
        body: JSON.stringify({ id }),
      });
      setParentNotifs((prev) => prev.map((n) => (n.ID === id ? { ...n, Read: true } : n)));
      setUnreadCount(res.unreadCount);
      window.dispatchEvent(new CustomEvent('star-parent-notif-unread', { detail: res.unreadCount }));
    } catch {
      // ignore
    }
  };

  const handleMarkAllNotifsRead = async () => {
    try {
      const res = await apiFetch<{ unreadCount: number }>('/api/parent-notifications/read', {
        method: 'POST',
        body: JSON.stringify({ all: true }),
      });
      setParentNotifs((prev) => prev.map((n) => ({ ...n, Read: true })));
      setUnreadCount(res.unreadCount);
      window.dispatchEvent(new CustomEvent('star-parent-notif-unread', { detail: res.unreadCount }));
    } catch {
      // ignore
    }
  };

  const handleDownloadAnakPdf = async () => {
    if (!siswa || !settings) return;
    await runBlockingTask(
      'Membuat Laporan Kehadiran PDF...',
      async () => {
        const month = wibMonthISO();
        const rows = buildRekapRows([siswa], presensiList.filter((p) => p.Tanggal.startsWith(month)));
        const cleanKelas = (siswa.Kelas || '').trim().toLowerCase();
        const walas =
          guruSignatures.find((g) => g.Role_Guru === 'Walas' && g.Kelas_Wali.trim().toLowerCase() === cleanKelas) ||
          guruSignatures.find((g) => g.Kelas_Wali.trim().toLowerCase() === cleanKelas);
        await exportRekapPDF({
          setting: settings,
          kelas: siswa.Kelas,
          bulanLabel: month,
          waliKelasNama: walas?.Nama_Guru || 'Wali Kelas',
          waliKelasNip: walas?.NIP || '',
          waliKelasTTDMode: walas?.TTD_Mode === 'image' && walas?.TTD_Image_URL ? 'image' : 'barcode',
          waliKelasTTDImage: walas?.TTD_Image_URL || '',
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

          {/* Banner Aktivasi Notifikasi Aplikasi HP Orang Tua (PWA) */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4 shadow-xs">
            <div className="flex items-start gap-3 min-w-0">
              <div
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                  notifPermission === 'granted'
                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                }`}
              >
                {notifPermission === 'granted' ? (
                  <BellRing className="h-5 w-5" />
                ) : (
                  <Smartphone className="h-5 w-5" />
                )}
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-bold text-slate-900 dark:text-white">
                    Notifikasi Langsung di HP Orang Tua
                  </p>
                  <span
                    className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                      notifPermission === 'granted' && pushSubscribed
                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : notifPermission === 'granted'
                          ? 'bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                          : notifPermission === 'denied'
                            ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                            : 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                    }`}
                  >
                    {notifPermission === 'granted' && pushSubscribed
                      ? 'Push HP Aktif'
                      : notifPermission === 'granted'
                        ? 'Notifikasi Aktif'
                        : notifPermission === 'denied'
                          ? 'Diblokir Browser'
                          : 'Belum Diaktifkan'}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                  Setiap ananda absen masuk, terlambat, pulang, atau izin diproses, notifikasi langsung muncul di aplikasi HP Anda tanpa wajib WhatsApp.
                </p>
                {pushFeedback && (
                  <p className="mt-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                    {pushFeedback}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {notifPermission !== 'granted' || !pushSubscribed ? (
                <button
                  type="button"
                  disabled={pushBusy || !isParentPushSupported()}
                  onClick={() => void handleEnablePush()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#1E3A8A] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#172e6e] disabled:opacity-50"
                >
                  <Bell className="h-3.5 w-3.5 text-[#D4AF37]" />
                  <span>{pushBusy ? 'Mengaktifkan...' : 'Aktifkan Notifikasi HP'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={testPushBusy}
                  onClick={() => void handleTestPush()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  <BellRing className="h-3.5 w-3.5" />
                  <span>{testPushBusy ? 'Menguji...' : 'Uji Notifikasi HP'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigate?.('notifikasi')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <span>Buka Kotak Notifikasi{unreadCount > 0 ? ` (${unreadCount})` : ''}</span>
              </button>
            </div>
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
              <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">Notifikasi HP</p>
              <p className="mt-1.5 text-3xl font-extrabold text-slate-900 dark:text-white tabular-nums">
                {parentNotifs.length}
              </p>
              <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">
                {unreadCount > 0 ? `${unreadCount} belum dibaca →` : 'Kotak Notifikasi →'}
              </p>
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


      {/* ORANG TUA: Notifikasi Aplikasi HP (PWA Push) + Riwayat WA Opsional */}
      {roleMode === 'Ortu' && activeTab === 'notifikasi' && (
        <div className="space-y-6">
          {/* Card Pengaturan Notifikasi HP Orang Tua */}
          <div className={`${cardCls} space-y-4`}>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#1E3A8A] text-[#D4AF37]">
                  <Smartphone className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Notifikasi Aplikasi HP Orang Tua (PWA)
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                    Terima pemberitahuan langsung di HP Anda setiap kali {siswa.Nama} melakukan absen masuk, terlambat, absen pulang, atau pengajuan izin diproses — tanpa wajib mengirim WhatsApp otomatis.
                  </p>
                </div>
              </div>
              <span
                className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                  notifPermission === 'granted' && pushSubscribed
                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : notifPermission === 'granted'
                      ? 'bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                      : notifPermission === 'denied'
                        ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                        : 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                }`}
              >
                {notifPermission === 'granted' && pushSubscribed
                  ? 'Aktif di Perangkat Ini (Background Push)'
                  : notifPermission === 'granted'
                    ? 'Aktif Saat Aplikasi Dibuka'
                    : notifPermission === 'denied'
                      ? 'Izin Notifikasi Diblokir'
                      : 'Belum Diaktifkan'}
              </span>
            </div>

            {notifPermission === 'denied' && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 p-3 text-xs text-rose-800 dark:text-rose-200">
                <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
                <span>
                  Izin notifikasi pada browser/HP sedang diblokir. Buka Pengaturan Situs / Izin Aplikasi di HP Anda, ubah <strong>Notifikasi &rarr; Izinkan</strong>, lalu klik tombol aktifkan ulang di bawah.
                </span>
              </div>
            )}

            {pushFeedback && (
              <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-3.5 py-2.5 text-xs font-medium text-emerald-800 dark:text-emerald-200">
                {pushFeedback}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={pushBusy || !isParentPushSupported()}
                onClick={() => void handleEnablePush()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#1E3A8A] px-4 py-2 text-xs font-bold text-white hover:bg-[#172e6e] disabled:opacity-50"
              >
                <Bell className="h-3.5 w-3.5 text-[#D4AF37]" />
                <span>
                  {pushBusy
                    ? 'Memproses...'
                    : pushSubscribed
                      ? 'Perbarui Langganan Perangkat Ini'
                      : 'Aktifkan Notifikasi HP Ini'}
                </span>
              </button>

              <button
                type="button"
                disabled={testPushBusy}
                onClick={() => void handleTestPush()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                <BellRing className="h-3.5 w-3.5" />
                <span>{testPushBusy ? 'Mengirim Uji...' : 'Uji Notifikasi HP'}</span>
              </button>

              {pushSubscribed && (
                <button
                  type="button"
                  disabled={pushBusy}
                  onClick={() => void handleDisablePush()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <span>Matikan Push Perangkat</span>
                </button>
              )}
            </div>

            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Tips HP Android / iPhone: Install aplikasi STAR ke Layar Utama (Add to Home Screen) lalu aktifkan izin notifikasi di atas agar notifikasi tetap masuk meski aplikasi ditutup.
            </p>
          </div>

          {/* Feed Notifikasi Kehadiran Ananda (App Push & Real-Time) */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
            <div className="px-5 py-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <BellRing className="h-4 w-4 text-[#1E3A8A] dark:text-[#D4AF37]" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Notifikasi Kehadiran Ananda ({parentNotifs.length})
                </h3>
                {unreadCount > 0 && (
                  <span className="rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-extrabold text-white tabular-nums">
                    {unreadCount} Baru
                  </span>
                )}
              </div>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={() => void handleMarkAllNotifsRead()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-[#1E3A8A] dark:text-[#D4AF37] hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  <span>Tandai Semua Dibaca</span>
                </button>
              )}
            </div>

            {parentNotifs.map((n, idx) => (
              <div
                key={`${n.ID}-${idx}`}
                className={`px-5 py-4 text-xs flex flex-wrap items-start justify-between gap-3 transition ${
                  !n.Read ? 'bg-blue-50/60 dark:bg-blue-950/25' : ''
                }`}
              >
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {!n.Read && (
                      <span className="h-2 w-2 rounded-full bg-rose-600 shrink-0" aria-label="Belum dibaca" />
                    )}
                    <span className="font-bold text-slate-900 dark:text-white">{n.Title}</span>
                    <span
                      className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                        n.Tipe === 'alpa' || n.Status.includes('Ditolak')
                          ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                          : n.Status === 'Terlambat'
                            ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                            : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                      }`}
                    >
                      {n.Status}
                    </span>
                  </div>
                  <p className="text-slate-600 dark:text-slate-300 leading-relaxed">{n.Message}</p>
                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                      <Clock className="h-3 w-3" />
                      {n.Timestamp.slice(0, 16).replace('T', ' ')}
                    </span>
                    <span>Metode: {n.Metode}</span>
                  </div>
                </div>
                {!n.Read && (
                  <button
                    type="button"
                    onClick={() => void handleMarkNotifRead(n.ID)}
                    className="shrink-0 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800"
                  >
                    Tandai Dibaca
                  </button>
                )}
              </div>
            ))}

            {parentNotifs.length === 0 && (
              <p className="px-5 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                Belum ada notifikasi kehadiran untuk ananda. Pemberitahuan akan muncul otomatis saat ananda melakukan presensi.
              </p>
            )}
          </div>

          {/* Riwayat WhatsApp Fonnte / Wali Kelas (Opsional) */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
            <div className="px-5 py-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Bell className="h-4 w-4 text-slate-500 dark:text-slate-400" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Riwayat Pesan WhatsApp (Opsional / Wali Kelas)
                </h3>
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                {waLogs.length} riwayat
              </span>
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
              <p className="px-5 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                Belum ada riwayat pesan WhatsApp otomatis dari server (pengiriman WhatsApp otomatis saat absen bersifat opsional).
              </p>
            )}
          </div>
        </div>
      )}

      {/* PROFIL (Siswa & Ortu) */}
      {activeTab === 'profil' && (
        <div className="space-y-5">
          <div className={`${cardCls} p-6 space-y-5`}>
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

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 text-xs pt-3 border-t border-slate-100 dark:border-slate-800">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-bold text-slate-800 dark:text-slate-100">
                    <MessageSquare className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                    <span>No. WhatsApp Orang Tua</span>
                  </span>
                  <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    Saat ini: {siswa.No_HP_Ortu || '-'}
                  </span>
                </div>
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setWaBusy(true);
                    setWaNotice(null);
                    try {
                      const res = await apiFetch<{ message: string; noHpOrtu: string }>(
                        '/api/siswa/my-parent-whatsapp',
                        {
                          method: 'PUT',
                          body: JSON.stringify({ No_HP_Ortu: waPhoneInput }),
                        }
                      );
                      setWaPhoneInput(res.noHpOrtu);
                      await refreshMe();
                      setWaNotice({ type: 'ok', text: res.message });
                    } catch (err) {
                      setWaNotice({
                        type: 'err',
                        text: err instanceof Error ? err.message : 'Gagal memperbarui No. WhatsApp orang tua.',
                      });
                    } finally {
                      setWaBusy(false);
                    }
                  }}
                  className="space-y-2"
                >
                  <div className="flex gap-2">
                    <input
                      type="tel"
                      value={waPhoneInput}
                      onChange={(e) => setWaPhoneInput(e.target.value)}
                      placeholder="Contoh: 081234567890 atau 6281234567890"
                      className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
                      required
                    />
                    <button
                      type="submit"
                      disabled={waBusy || !waPhoneInput.trim()}
                      className="shrink-0 rounded-xl bg-[#1E3A8A] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#172e6e] disabled:opacity-50 transition"
                    >
                      {waBusy ? 'Menyimpan...' : 'Simpan WA'}
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Nomor ini digunakan untuk notifikasi kehadiran &amp; keterlambatan ananda, dan langsung disinkronkan ke database sekolah.
                  </p>
                  {waNotice && (
                    <p
                      className={`text-[11px] font-semibold ${
                        waNotice.type === 'ok'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {waNotice.text}
                    </p>
                  )}
                </form>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 p-4 space-y-2.5">
                <span className="inline-flex items-center gap-1.5 font-bold text-slate-800 dark:text-slate-100">
                  <Fingerprint className="h-3.5 w-3.5 text-[#1E3A8A] dark:text-[#D4AF37]" />
                  <span>Status Registrasi Fingerprint Siswa</span>
                </span>
                <p
                  className={`font-semibold flex items-start gap-1.5 ${
                    siswa.Fingerprint_ID || siswa.Fingerprint_Template_JSON
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-amber-700 dark:text-amber-300'
                  }`}
                >
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>
                    {siswa.Fingerprint_ID || siswa.Fingerprint_Template_JSON
                      ? `Terdaftar di Sheet Siswa${siswa.Fingerprint_ID ? ` (${siswa.Fingerprint_ID})` : ''}`
                      : 'Belum Terdaftar — Siswa dapat langsung mendaftarkan sidik jari lewat HP masing-masing di Beranda Absen.'}
                  </span>
                </p>
                {roleMode === 'Siswa' && (
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => onNavigate?.('dashboard')}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#1E3A8A]/30 dark:border-[#D4AF37]/40 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-bold text-[#1E3A8A] dark:text-[#D4AF37] hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                    >
                      <Fingerprint className="h-3.5 w-3.5" />
                      <span>
                        {siswa.Fingerprint_ID || siswa.Fingerprint_Template_JSON
                          ? 'Ganti / Daftar Ulang Sidik Jari via HP'
                          : 'Daftarkan Sidik Jari Lewat HP Sekarang'}
                      </span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
