import React, { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  CheckCircle2,
  Clock,
  LocateFixed,
  LogIn,
  LogOut,
  MapPin,
  RefreshCw,
  ShieldCheck,
  WifiOff,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { calculateHaversineDistance, detectMockLocation } from '../../lib/haversine';
import { wibNowHHMM } from '../../lib/wib-date';
import type { SheetPresensi, SheetSettingSekolah, SheetSiswa } from '../../types/star';

interface ThreeStepAttendanceFlowProps {
  siswa: SheetSiswa;
  settings: SheetSettingSekolah;
  todayRecord: SheetPresensi | null;
  onSuccess: () => void;
}

export const ThreeStepAttendanceFlow: React.FC<ThreeStepAttendanceFlowProps> = ({
  siswa,
  settings,
  todayRecord,
  onSuccess,
}) => {
  const { apiFetch } = useAuth();
  const prevGeoRef = useRef<GeolocationPosition | null>(null);

  const [mode, setMode] = useState<'masuk' | 'pulang'>('masuk');
  const [showReceipt, setShowReceipt] = useState(false);

  // Background GPS capture so location is embedded inside the student's QR barcode
  const [checkingGps, setCheckingGps] = useState(false);
  const [studentCoords, setStudentCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [distanceMeters, setDistanceMeters] = useState<number | null>(null);
  const [gpsWarning, setGpsWarning] = useState('');
  const [qrTimestamp, setQrTimestamp] = useState<number>(() => Date.now());

  // QR image & Officer Scan Polling
  const [studentQrDataUrl, setStudentQrDataUrl] = useState('');
  const [pollingStatus, setPollingStatus] = useState(false);
  const [manualPollingCheck, setManualPollingCheck] = useState(false);

  // Receipt & Success
  const [receipt, setReceipt] = useState<{
    id?: string;
    title: string;
    status: string;
    jam: string;
    jarak: number;
    petugas?: string;
    offline: boolean;
    waStatus?: string;
    alasanTerlambat?: string;
  } | null>(null);
  const [lateReasonInput, setLateReasonInput] = useState('');
  const [savingLateReason, setSavingLateReason] = useState(false);
  const [lateReasonNotice, setLateReasonNotice] = useState('');

  const refreshGpsLocation = useCallback(() => {
    if (!navigator.geolocation) {
      setGpsWarning('Perangkat tidak mendukung GPS — lokasi akan dicatat oleh perangkat petugas saat scan.');
      return;
    }
    setCheckingGps(true);
    setGpsWarning('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCheckingGps(false);
        const mockCheck = detectMockLocation(pos, prevGeoRef.current);
        prevGeoRef.current = pos;

        if (mockCheck.isMocked) {
          setStudentCoords(null);
          setDistanceMeters(null);
          setGpsWarning(`Lokasi tidak disematkan (${mockCheck.reason}). Lokasi tetap dicatat oleh petugas saat scan.`);
          return;
        }

        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        const dist = calculateHaversineDistance(
          lat,
          lng,
          settings.Latitude_Sekolah,
          settings.Longitude_Sekolah
        );
        setStudentCoords({ lat, lng });
        setDistanceMeters(dist);
        setQrTimestamp(Date.now());
      },
      () => {
        setCheckingGps(false);
        setGpsWarning('GPS siswa belum aktif — lokasi akan dicatat otomatis oleh perangkat petugas saat discan.');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 15000 }
    );
  }, [settings.Latitude_Sekolah, settings.Longitude_Sekolah]);

  useEffect(() => {
    refreshGpsLocation();
  }, [refreshGpsLocation]);

  // Sync receipt automatically when todayRecord loads or updates
  useEffect(() => {
    if (!todayRecord) return;
    setLateReasonInput(todayRecord.Alasan_Terlambat || '');
    if (mode === 'pulang') {
      if (todayRecord.Jam_Pulang && todayRecord.Jam_Pulang !== '-') {
        setReceipt({
          id: todayRecord.ID,
          title: `Presensi Pulang Terdata — ${siswa.Nama}`,
          status: 'Pulang',
          jam: todayRecord.Jam_Pulang,
          jarak: todayRecord.Jarak_Meter || 0,
          petugas: todayRecord.Metode || 'Petugas Sekolah',
          offline: false,
          alasanTerlambat: todayRecord.Alasan_Terlambat,
        });
        setShowReceipt(true);
      }
    } else if (todayRecord.Jam_Masuk && todayRecord.Jam_Masuk !== '-') {
      setReceipt({
        id: todayRecord.ID,
        title: `Presensi Masuk Terdata — ${siswa.Nama}`,
        status: todayRecord.Status,
        jam: todayRecord.Jam_Masuk,
        jarak: todayRecord.Jarak_Meter || 0,
        petugas: todayRecord.Metode || 'Petugas Sekolah',
        offline: false,
        alasanTerlambat: todayRecord.Alasan_Terlambat,
      });
      setShowReceipt(true);
    } else if (todayRecord.Status === 'Izin' || todayRecord.Status === 'Sakit' || todayRecord.Status === 'Alpa') {
      setReceipt({
        id: todayRecord.ID,
        title: `Status Kehadiran Hari Ini — ${siswa.Nama}`,
        status: todayRecord.Status,
        jam: '-',
        jarak: todayRecord.Jarak_Meter || 0,
        petugas: todayRecord.Metode || 'Petugas Sekolah',
        offline: false,
        alasanTerlambat: todayRecord.Alasan_Terlambat,
      });
      setShowReceipt(true);
    }
  }, [todayRecord, mode, siswa.Nama]);

  // Periodically rotate QR timestamp every 30 seconds so student QR stays dynamic
  useEffect(() => {
    if (showReceipt) return;
    const timer = window.setInterval(() => {
      setQrTimestamp(Date.now());
    }, 30000);
    return () => window.clearInterval(timer);
  }, [showReceipt]);

  // Generate QR code: embeds student NISN + live GPS coordinates (when available) + dynamic timestamp
  useEffect(() => {
    const cleanBase = (siswa.QR_Code_Data || '').split('|')[0].trim() || `STAR:${siswa.NISN}`;
    const qrPayload = studentCoords
      ? `${cleanBase}|${studentCoords.lat.toFixed(6)},${studentCoords.lng.toFixed(6)}|${qrTimestamp}`
      : `${cleanBase}||${qrTimestamp}`;
    void QRCode.toDataURL(qrPayload, {
      width: 320,
      margin: 2,
      color: { dark: '#11295B', light: '#FFFFFF' },
    }).then(setStudentQrDataUrl);
  }, [siswa.NISN, siswa.QR_Code_Data, studentCoords, qrTimestamp]);

  useEffect(() => {
    if (!lateReasonNotice) return;
    const timer = window.setTimeout(() => setLateReasonNotice(''), 5000);
    return () => window.clearTimeout(timer);
  }, [lateReasonNotice]);

  const nowHHMM = () => wibNowHHMM();

  const canCheckOut = nowHHMM() >= settings.Jam_Pulang_Min && Boolean(todayRecord);

  const resetFlow = (nextMode: 'masuk' | 'pulang') => {
    setMode(nextMode);
    setShowReceipt(false);
    setReceipt(null);
    refreshGpsLocation();
  };

  // Active Polling while waiting for officer barcode/face scan
  const checkGateScanStatus = useCallback(async () => {
    try {
      setPollingStatus(true);
      const resp = await apiFetch<{ presensi: SheetPresensi | null }>(
        `/api/presensi/today-by-nisn/${siswa.NISN}`
      );
      if (resp.presensi) {
        if (mode === 'pulang') {
          if (resp.presensi.Jam_Pulang && resp.presensi.Jam_Pulang !== '-') {
            setReceipt({
              id: resp.presensi.ID,
              title: `Presensi Pulang Berhasil Dicatat — ${siswa.Nama}`,
              status: 'Pulang',
              jam: resp.presensi.Jam_Pulang,
              jarak: resp.presensi.Jarak_Meter || (distanceMeters ?? 0),
              petugas: resp.presensi.Metode || 'Petugas Sekolah',
              offline: false,
              alasanTerlambat: resp.presensi.Alasan_Terlambat,
            });
            setShowReceipt(true);
            onSuccess();
          }
        } else if (resp.presensi.Jam_Masuk && resp.presensi.Jam_Masuk !== '-') {
          setLateReasonInput(resp.presensi.Alasan_Terlambat || '');
          setReceipt({
            id: resp.presensi.ID,
            title: `Presensi Masuk Berhasil Dicatat — ${siswa.Nama}`,
            status: resp.presensi.Status,
            jam: resp.presensi.Jam_Masuk,
            jarak: resp.presensi.Jarak_Meter || (distanceMeters ?? 0),
            petugas: resp.presensi.Metode || 'Petugas Sekolah',
            offline: false,
            alasanTerlambat: resp.presensi.Alasan_Terlambat,
          });
          setShowReceipt(true);
          onSuccess();
        }
      }
    } catch {
      // ignore transient poll error
    } finally {
      setPollingStatus(false);
    }
  }, [apiFetch, distanceMeters, mode, onSuccess, siswa.NISN, siswa.Nama]);

  useEffect(() => {
    if (!showReceipt) {
      void checkGateScanStatus();
      const interval = setInterval(() => {
        void checkGateScanStatus();
      }, 2500);
      return () => clearInterval(interval);
    }
  }, [showReceipt, mode, checkGateScanStatus]);

  const handleManualCheck = async () => {
    setManualPollingCheck(true);
    await checkGateScanStatus();
    setManualPollingCheck(false);
  };

  const handleSaveLateReason = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetId = todayRecord?.ID || receipt?.id;
    if (!targetId || !lateReasonInput.trim()) return;
    setSavingLateReason(true);
    setLateReasonNotice('');
    try {
      const res = await apiFetch<{ presensi: SheetPresensi; message: string }>(
        `/api/presensi/${encodeURIComponent(targetId)}/alasan-terlambat`,
        {
          method: 'PUT',
          body: JSON.stringify({ alasanTerlambat: lateReasonInput.trim() }),
        }
      );
      setReceipt((prev) =>
        prev ? { ...prev, alasanTerlambat: res.presensi.Alasan_Terlambat || lateReasonInput.trim() } : prev
      );
      setLateReasonNotice('Alasan keterlambatan berhasil disimpan.');
      onSuccess();
    } catch (err) {
      setLateReasonNotice(err instanceof Error ? err.message : 'Gagal menyimpan alasan keterlambatan.');
    } finally {
      setSavingLateReason(false);
    }
  };

  const cardCls =
    'rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm';

  return (
    <div className="space-y-5">
      {/* Attendance Mode Selector */}
      <div className={`${cardCls} flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5`}>
        <div>
          <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
            Barcode Presensi Siswa
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Batas Hadir Tepat Waktu:{' '}
            <strong className="text-emerald-700 dark:text-emerald-400 tabular-nums">
              {settings.Jam_Batas_Terlambat} WIB
            </strong>{' '}
            · Absen Pulang Aktif:{' '}
            <strong className="text-[#1E3A8A] dark:text-[#D4AF37] tabular-nums">
              {settings.Jam_Pulang_Min} WIB
            </strong>
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-2xl bg-slate-100 dark:bg-slate-800 p-1">
          <button
            type="button"
            onClick={() => resetFlow('masuk')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition whitespace-nowrap ${
              mode === 'masuk'
                ? 'bg-[#1E3A8A] text-white shadow-md'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <LogIn className="h-3.5 w-3.5" />
            Absen Masuk
          </button>
          <button
            type="button"
            disabled={!canCheckOut}
            onClick={() => resetFlow('pulang')}
            title={
              canCheckOut
                ? 'Tampilkan Barcode Absen Pulang'
                : `Aktif setelah pukul ${settings.Jam_Pulang_Min} WIB dan setelah Absen Masuk`
            }
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold transition whitespace-nowrap disabled:opacity-40 ${
              mode === 'pulang'
                ? 'bg-[#1E3A8A] text-white shadow-md'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <LogOut className="h-3.5 w-3.5" />
            Absen Pulang
          </button>
        </div>
      </div>

      {/* Barcode View (Default for Student) */}
      {!showReceipt && (
        <div className={`${cardCls} p-6 sm:p-8 text-center space-y-5 border-2 border-[#1E3A8A]/30 dark:border-[#D4AF37]/40`}>
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 dark:bg-blue-950/50 px-3.5 py-1 text-xs font-bold text-[#1E3A8A] dark:text-[#D4AF37]">
              <ShieldCheck className="h-4 w-4" />
              <span>Scan Barcode / Fingerprint oleh Petugas Sekolah</span>
            </div>
            <h3 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">
              {mode === 'pulang' ? 'Barcode Presensi Pulang' : 'Tunjukkan Barcode ke Petugas Sekolah'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              Tunjukkan barcode di bawah ini kepada petugas sekolah (WKS, Walas, atau Guru) untuk dipindai, atau lakukan scan fingerprint pada perangkat petugas.
            </p>
          </div>

          {/* Student Barcode Card */}
          <div className="mx-auto max-w-xs rounded-3xl border-2 border-slate-200 dark:border-slate-700 bg-white p-5 shadow-lg space-y-3">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2 text-left">
              <div>
                <h4 className="text-sm font-extrabold text-[#11295B]">{siswa.Nama}</h4>
                <p className="text-[11px] font-semibold text-slate-500">Kelas {siswa.Kelas}</p>
              </div>
              <span className="rounded-lg bg-[#11295B] px-2 py-0.5 text-[10px] font-bold text-[#FCD34D]">
                STAR
              </span>
            </div>

            {studentQrDataUrl ? (
              <div className="relative mx-auto flex items-center justify-center p-2 rounded-2xl bg-white">
                <img
                  src={studentQrDataUrl}
                  alt={`Barcode Kartu ${siswa.Nama}`}
                  className="h-56 w-56 object-contain"
                />
              </div>
            ) : (
              <div className="h-56 flex items-center justify-center">
                <Clock className="h-8 w-8 animate-spin text-slate-400" />
              </div>
            )}

            <div className="rounded-xl bg-slate-50 p-2 text-center">
              <p className="text-[10px] text-slate-500 font-semibold">NOMOR INDUK SISWA NASIONAL</p>
              <p className="text-sm font-mono font-extrabold text-[#11295B] tracking-wider tabular-nums">
                {siswa.NISN}
              </p>
            </div>
          </div>

          {/* Embedded GPS Location Indicator */}
          <div className="mx-auto max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/60 px-4 py-3 text-xs space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-left">
                <MapPin
                  className={`h-4 w-4 shrink-0 ${
                    studentCoords ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'
                  }`}
                />
                <span className="font-semibold text-slate-800 dark:text-slate-100">
                  {checkingGps
                    ? 'Mengambil titik GPS untuk disematkan ke barcode...'
                    : studentCoords
                    ? `Lokasi tersemat di barcode (${distanceMeters ?? 0}m dari sekolah)`
                    : 'Lokasi akan dicatat saat discan petugas'}
                </span>
              </div>
              <button
                type="button"
                disabled={checkingGps}
                onClick={refreshGpsLocation}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-[#1E3A8A] dark:text-[#D4AF37] hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50"
              >
                <LocateFixed className="h-3 w-3" />
                <span>{checkingGps ? 'Memuat...' : 'Perbarui GPS'}</span>
              </button>
            </div>
            {studentCoords ? (
              <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 text-left tabular-nums">
                Koordinat di barcode: {studentCoords.lat.toFixed(6)}, {studentCoords.lng.toFixed(6)}
              </p>
            ) : gpsWarning ? (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 text-left">{gpsWarning}</p>
            ) : null}
          </div>

          {/* Live Waiting Radar / Status Indicator */}
          <div className="rounded-2xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/30 p-4 max-w-md mx-auto space-y-2">
            <div className="flex items-center justify-center gap-2">
              <span className="relative flex h-3 w-3">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-3 w-3 bg-blue-600" />
              </span>
              <span className="text-xs font-bold text-[#1E3A8A] dark:text-[#D4AF37]">
                Menunggu Scan Barcode / Fingerprint oleh Petugas...
              </span>
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-400">
              Layar akan otomatis menampilkan bukti presensi beserta lokasi setelah petugas memindai barcode atau fingerprint Anda.
            </p>
            <button
              type="button"
              disabled={manualPollingCheck || pollingStatus}
              onClick={() => void handleManualCheck()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#1E3A8A]/30 dark:border-[#D4AF37]/40 bg-white dark:bg-slate-800 px-3.5 py-1.5 text-xs font-bold text-[#1E3A8A] dark:text-[#D4AF37] hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 transition"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${manualPollingCheck ? 'animate-spin' : ''}`} />
              <span>{manualPollingCheck ? 'Memeriksa...' : 'Periksa Status Presensi Sekarang'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Receipt: Presensi Berhasil Dicatat oleh Petugas Sekolah */}
      {showReceipt && receipt && (
        <div className="rounded-3xl border border-emerald-200 dark:border-emerald-800 bg-white dark:bg-slate-900 p-6 sm:p-8 text-center shadow-md space-y-5">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-300">
            {receipt.offline ? <WifiOff className="h-8 w-8" /> : <CheckCircle2 className="h-8 w-8" />}
          </div>

          <div className="space-y-1">
            <h4 className="text-xl font-extrabold text-slate-900 dark:text-white">
              {receipt.title}
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Kedisiplinan yang Terdata dengan Presisi · Kelas {siswa.Kelas} ({siswa.NISN})
            </p>
          </div>

          <div className="mx-auto max-w-sm rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 p-4 text-left text-xs space-y-2.5">
            <div className="flex justify-between">
              <span className="text-slate-500 dark:text-slate-400">Status Kehadiran</span>
              <span
                className={`font-extrabold px-2.5 py-0.5 rounded-full text-[11px] ${
                  receipt.status === 'Hadir'
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                }`}
              >
                {receipt.status}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500 dark:text-slate-400">Waktu Tercatat</span>
              <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                {receipt.jam && receipt.jam !== '-' ? `${receipt.jam} WIB` : '-'}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400 shrink-0">Metode &amp; Petugas</span>
              <span className="font-bold text-[#1E3A8A] dark:text-[#D4AF37] text-right truncate max-w-[210px]">
                {receipt.petugas || 'Petugas Sekolah'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500 dark:text-slate-400">Jarak Lokasi ke Sekolah</span>
              <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                {receipt.jarak} meter
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500 dark:text-slate-400">Notifikasi WA Orang Tua</span>
              <span className="font-bold text-emerald-600 dark:text-emerald-400">
                {receipt.offline ? 'Menunggu Online' : receipt.waStatus || 'Terkirim via Fonnte'}
              </span>
            </div>
            {(receipt.alasanTerlambat || todayRecord?.Alasan_Terlambat) && (
              <div className="pt-2 border-t border-slate-200 dark:border-slate-700">
                <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                  Alasan Keterlambatan
                </span>
                <span className="mt-0.5 block font-semibold text-amber-800 dark:text-amber-300">
                  {receipt.alasanTerlambat || todayRecord?.Alasan_Terlambat}
                </span>
              </div>
            )}
          </div>

          {todayRecord?.Status === 'Terlambat' && (
            <form
              onSubmit={handleSaveLateReason}
              className="mx-auto max-w-sm rounded-2xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 p-4 text-left space-y-2.5"
            >
              <div>
                <label className="block text-xs font-bold text-amber-900 dark:text-amber-200">
                  Input Alasan Keterlambatan
                </label>
                <p className="text-[11px] text-amber-800/80 dark:text-amber-300/80">
                  Jelaskan alasan keterlambatan Anda agar tercatat oleh Wali Kelas &amp; WKS Kesiswaan.
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[
                  'Macet / Lalu Lintas',
                  'Hujan / Cuaca',
                  'Kendala Transportasi',
                  'Bangun Kesiangan',
                  'Keperluan Keluarga',
                ].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setLateReasonInput(preset)}
                    className={`rounded-lg border px-2 py-1 text-[11px] font-semibold transition ${
                      lateReasonInput === preset
                        ? 'border-[#1E3A8A] bg-[#1E3A8A] text-white dark:border-[#D4AF37] dark:bg-[#D4AF37] dark:text-[#11295B]'
                        : 'border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 text-amber-900 dark:text-amber-200 hover:bg-amber-100/60'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={lateReasonInput}
                  onChange={(e) => setLateReasonInput(e.target.value)}
                  placeholder="Tuliskan alasan keterlambatan..."
                  className="flex-1 rounded-xl border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
                />
                <button
                  type="submit"
                  disabled={savingLateReason || !lateReasonInput.trim()}
                  className="rounded-xl bg-[#1E3A8A] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#172e6e] disabled:opacity-50 whitespace-nowrap"
                >
                  {savingLateReason ? 'Menyimpan...' : 'Simpan'}
                </button>
              </div>
              {lateReasonNotice && (
                <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                  {lateReasonNotice}
                </p>
              )}
            </form>
          )}

          <div className="flex flex-wrap items-center justify-center gap-2">
            {canCheckOut && mode !== 'pulang' && (!todayRecord?.Jam_Pulang || todayRecord.Jam_Pulang === '-') && (
              <button
                type="button"
                onClick={() => resetFlow('pulang')}
                className="inline-flex items-center gap-1.5 rounded-2xl bg-[#D4AF37] px-5 py-3 text-xs font-extrabold text-[#11295B] hover:bg-[#c59f2e] transition shadow-sm"
              >
                <LogOut className="h-4 w-4" />
                <span>Lanjut Barcode Absen Pulang</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowReceipt(false)}
              className="inline-flex items-center justify-center rounded-2xl border border-slate-300 dark:border-slate-700 px-5 py-3 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition"
            >
              Tampilkan Barcode
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
