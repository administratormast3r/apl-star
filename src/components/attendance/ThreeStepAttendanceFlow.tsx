import React, { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  LocateFixed,
  LogIn,
  LogOut,
  MapPin,
  QrCode,
  RefreshCw,
  ScanFace,
  ShieldCheck,
  UserCheck,
  WifiOff,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';
import { calculateHaversineDistance, detectMockLocation } from '../../lib/haversine';
import { enqueueOfflineAttendance } from '../../lib/offline-queue';
import type { SheetPresensi, SheetSettingSekolah, SheetSiswa } from '../../types/star';
import { SchoolGeofenceMap } from '../ui/SchoolGeofenceMap';
import { FaceVerificationBox } from './FaceVerificationBox';

interface ThreeStepAttendanceFlowProps {
  siswa: SheetSiswa;
  settings: SheetSettingSekolah;
  todayRecord: SheetPresensi | null;
  onSuccess: () => void;
}

interface AttendanceDraft {
  tanggal: string;
  mode: 'masuk' | 'pulang';
  step: 1 | 2 | 3;
  studentCoords: { lat: number; lng: number } | null;
  distanceMeters: number | null;
  altFaceMode?: boolean;
}

export const ThreeStepAttendanceFlow: React.FC<ThreeStepAttendanceFlowProps> = ({
  siswa,
  settings,
  todayRecord,
  onSuccess,
}) => {
  const { apiFetch, refreshMe } = useAuth();
  const isOnline = useOnlineStatus();
  const prevGeoRef = useRef<GeolocationPosition | null>(null);
  const todayISO = new Date().toISOString().slice(0, 10);
  const draftKey = `star_attendance_draft_${siswa.NISN}`;

  const loadDraft = (): AttendanceDraft | null => {
    try {
      const raw = localStorage.getItem(draftKey);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as AttendanceDraft;
      if (parsed.tanggal !== todayISO || parsed.step === 3) return null;
      return parsed;
    } catch {
      return null;
    }
  };

  const initialDraft = loadDraft();

  const [mode, setMode] = useState<'masuk' | 'pulang'>(initialDraft?.mode || 'masuk');
  const [step, setStep] = useState<1 | 2 | 3>(initialDraft?.step || 1);

  // Step 1: GPS Geofencing at Gate
  const [checkingGps, setCheckingGps] = useState(false);
  const [studentCoords, setStudentCoords] = useState<{ lat: number; lng: number } | null>(
    initialDraft?.studentCoords || null
  );
  const [distanceMeters, setDistanceMeters] = useState<number | null>(
    initialDraft?.distanceMeters ?? null
  );
  const [gpsError, setGpsError] = useState('');

  // Step 2: Show Barcode & Officer Scan Polling
  const [studentQrDataUrl, setStudentQrDataUrl] = useState('');
  const [altFaceMode, setAltFaceMode] = useState(initialDraft?.altFaceMode || false);
  const [pollingStatus, setPollingStatus] = useState(false);
  const [manualPollingCheck, setManualPollingCheck] = useState(false);

  // Step 3: Receipt & Success
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [receipt, setReceipt] = useState<{
    title: string;
    status: string;
    jam: string;
    jarak: number;
    petugas?: string;
    offline: boolean;
    waStatus?: string;
  } | null>(null);

  // Sync receipt & step automatically when todayRecord loads or updates
  useEffect(() => {
    if (!todayRecord) return;
    if (mode === 'pulang') {
      if (todayRecord.Jam_Pulang && todayRecord.Jam_Pulang !== '-') {
        setReceipt({
          title: `Presensi Pulang Terdata — ${siswa.Nama}`,
          status: 'Pulang',
          jam: todayRecord.Jam_Pulang,
          jarak: todayRecord.Jarak_Meter || 0,
          petugas: todayRecord.Metode || 'Petugas Sekolah',
          offline: false,
        });
        setStep(3);
      }
    } else if (todayRecord.Jam_Masuk && todayRecord.Jam_Masuk !== '-') {
      setReceipt({
        title: `Presensi Masuk Terdata — ${siswa.Nama}`,
        status: todayRecord.Status,
        jam: todayRecord.Jam_Masuk,
        jarak: todayRecord.Jarak_Meter || 0,
        petugas: todayRecord.Metode || 'Petugas Sekolah',
        offline: false,
      });
      setStep(3);
    } else if (todayRecord.Status === 'Izin' || todayRecord.Status === 'Sakit' || todayRecord.Status === 'Alpa') {
      setReceipt({
        title: `Status Kehadiran Hari Ini — ${siswa.Nama}`,
        status: todayRecord.Status,
        jam: '-',
        jarak: todayRecord.Jarak_Meter || 0,
        petugas: todayRecord.Metode || 'Petugas Sekolah',
        offline: false,
      });
      setStep(3);
    }
  }, [todayRecord, mode, siswa.Nama]);

  // Generate crisp QR code of student NISN
  useEffect(() => {
    const qrPayload = siswa.QR_Code_Data || `STAR:${siswa.NISN}`;
    void QRCode.toDataURL(qrPayload, {
      width: 320,
      margin: 2,
      color: { dark: '#11295B', light: '#FFFFFF' },
    }).then(setStudentQrDataUrl);
  }, [siswa.NISN, siswa.QR_Code_Data]);

  // Persist draft
  useEffect(() => {
    try {
      if (step === 3 || todayRecord) {
        localStorage.removeItem(draftKey);
      } else {
        const draft: AttendanceDraft = {
          tanggal: todayISO,
          mode,
          step,
          studentCoords,
          distanceMeters,
          altFaceMode,
        };
        localStorage.setItem(draftKey, JSON.stringify(draft));
      }
    } catch {
      // ignore
    }
  }, [draftKey, todayISO, mode, step, studentCoords, distanceMeters, altFaceMode, todayRecord]);

  const nowHHMM = () => {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };

  const canCheckOut = nowHHMM() >= settings.Jam_Pulang_Min && Boolean(todayRecord);

  const resetFlow = (nextMode: 'masuk' | 'pulang') => {
    setMode(nextMode);
    setStep(1);
    setStudentCoords(null);
    setDistanceMeters(null);
    setGpsError('');
    setAltFaceMode(false);
    setSubmitError('');
    setReceipt(null);
    try {
      localStorage.removeItem(draftKey);
    } catch {
      // ignore
    }
  };

  // Step 1: Geofencing check at gate
  const handleCheckLocation = () => {
    setGpsError('');
    if (!navigator.geolocation) {
      setGpsError('Browser / perangkat tidak mendukung Geolocation API.');
      return;
    }
    setCheckingGps(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCheckingGps(false);
        const mockCheck = detectMockLocation(pos, prevGeoRef.current);
        prevGeoRef.current = pos;

        if (mockCheck.isMocked) {
          setGpsError(`DITOLAK: ${mockCheck.reason}`);
          return;
        }

        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        const dist = calculateHaversineDistance(
          lat,
          lng,
          settings.Latitude_Sekolah,
          settings.Longitude_Sekolah
        );

        setStudentCoords({ lat, lng });
        setDistanceMeters(dist);

        if (dist > settings.Radius_Meter) {
          setGpsError(
            `Kamu berada di luar area sekolah, jarak kamu ${dist}m (batas maksimal ${settings.Radius_Meter}m). Silakan mendekat ke area sekolah.`
          );
          return;
        }

        // Auto-advance to Step 2 to show barcode
        setTimeout(() => {
          setStep(2);
        }, 600);
      },
      (err) => {
        setCheckingGps(false);
        setGpsError(
          `Gagal mengambil GPS (${err.message}). Aktifkan izin lokasi berpresisi tinggi pada perangkat Anda.`
        );
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  };

  // Active Polling while on Step 2 (waiting for gate officer scan)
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
              title: `Presensi Pulang Berhasil Dicatat — ${siswa.Nama}`,
              status: 'Pulang',
              jam: resp.presensi.Jam_Pulang,
              jarak: resp.presensi.Jarak_Meter || (distanceMeters ?? 0),
              petugas: resp.presensi.Metode || 'Petugas Sekolah',
              offline: false,
            });
            setStep(3);
            onSuccess();
          }
        } else {
          if (resp.presensi.Jam_Masuk && resp.presensi.Jam_Masuk !== '-') {
            setReceipt({
              title: `Presensi Masuk Berhasil Dicatat — ${siswa.Nama}`,
              status: resp.presensi.Status,
              jam: resp.presensi.Jam_Masuk,
              jarak: resp.presensi.Jarak_Meter || (distanceMeters ?? 0),
              petugas: resp.presensi.Metode || 'Petugas Sekolah',
              offline: false,
            });
            setStep(3);
            onSuccess();
          }
        }
      }
    } catch {
      // ignore transient poll error
    } finally {
      setPollingStatus(false);
    }
  }, [apiFetch, distanceMeters, mode, onSuccess, siswa.NISN, siswa.Nama]);

  useEffect(() => {
    if (step === 2 && !altFaceMode) {
      void checkGateScanStatus();
      const interval = setInterval(() => {
        void checkGateScanStatus();
      }, 2500);
      return () => clearInterval(interval);
    }
  }, [step, mode, altFaceMode, checkGateScanStatus]);

  const handleManualCheck = async () => {
    setManualPollingCheck(true);
    await checkGateScanStatus();
    setManualPollingCheck(false);
  };

  // Fallback: Optional Face Verification (if student forgot card or officer camera broken)
  const handleFaceVerified = async (faceResult: {
    photoDataUrl: string;
    descriptor: number[];
    distance: number | null;
  }) => {
    if (!studentCoords) return;
    setSubmitting(true);
    setSubmitError('');

    const currentTanggal = todayISO;
    const currentJam = nowHHMM();

    try {
      if (!siswa.Face_Descriptor_JSON && isOnline) {
        await apiFetch(`/api/siswa/${siswa.NISN}/face`, {
          method: 'PUT',
          body: JSON.stringify({
            descriptorJson: JSON.stringify(faceResult.descriptor),
            fotoWajahUrl: faceResult.photoDataUrl,
          }),
        });
        await refreshMe();
      }

      const methodLabel =
        mode === 'pulang'
          ? 'Pulang Mandiri GPS+Wajah'
          : 'Presensi Mandiri GPS+Wajah (Area Sekolah)';

      if (!isOnline) {
        enqueueOfflineAttendance({
          localId: `OFF-${Date.now()}`,
          createdAt: new Date().toISOString(),
          type: mode,
          Tanggal: currentTanggal,
          Jam: currentJam,
          NISN: siswa.NISN,
          Latitude: studentCoords.lat,
          Longitude: studentCoords.lng,
          Jarak_Meter: distanceMeters || 0,
          Foto_Bukti_URL: faceResult.photoDataUrl,
          Metode: methodLabel,
        });

        setReceipt({
          title: `Tersimpan Offline — ${siswa.Nama}`,
          status: currentJam > settings.Jam_Batas_Terlambat ? 'Terlambat' : 'Hadir',
          jam: currentJam,
          jarak: distanceMeters || 0,
          petugas: 'Presensi Mandiri (Offline)',
          offline: true,
        });
        setStep(3);
        return;
      }

      const resp = await apiFetch<{
        presensi: SheetPresensi;
        waLog?: { Status: string } | null;
        message: string;
      }>('/api/presensi', {
        method: 'POST',
        body: JSON.stringify({
          type: mode,
          NISN: siswa.NISN,
          Latitude: studentCoords.lat,
          Longitude: studentCoords.lng,
          Foto_Bukti_URL: faceResult.photoDataUrl,
          Tanggal: currentTanggal,
          Jam: currentJam,
          Metode: methodLabel,
        }),
      });

      setReceipt({
        title: resp.message,
        status: resp.presensi.Status,
        jam: mode === 'masuk' ? resp.presensi.Jam_Masuk : resp.presensi.Jam_Pulang,
        jarak: resp.presensi.Jarak_Meter,
        petugas: methodLabel,
        offline: false,
        waStatus: resp.waLog?.Status,
      });
      setStep(3);
      onSuccess();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Gagal menyimpan presensi.');
    } finally {
      setSubmitting(false);
    }
  };

  const step1Done = Boolean(
    studentCoords && distanceMeters !== null && distanceMeters <= settings.Radius_Meter
  );
  const step2Done = Boolean(receipt || (todayRecord && todayRecord.Jam_Masuk !== '-'));

  const cardCls =
    'rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm';

  return (
    <div className="space-y-5">
      {/* Attendance Mode Selector */}
      <div className={`${cardCls} flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5`}>
        <div>
          <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
            Alur Presensi di Area Sekolah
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
            Absen Masuk (Area Sekolah)
          </button>
          <button
            type="button"
            disabled={!canCheckOut}
            onClick={() => resetFlow('pulang')}
            title={
              canCheckOut
                ? 'Lakukan Absen Pulang'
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

      {/* Visual Step Indicator */}
      <div className={`${cardCls} p-3 sm:p-4`}>
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => setStep(1)}
            className={`flex items-center gap-2 rounded-2xl border px-3 py-2.5 text-xs font-bold text-left transition ${
              step1Done
                ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200'
                : step === 1
                  ? 'border-[#1E3A8A] dark:border-[#D4AF37] bg-[#1E3A8A]/5 dark:bg-[#D4AF37]/10 text-[#1E3A8A] dark:text-[#D4AF37]'
                  : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-400'
            }`}
          >
            <MapPin className="h-4 w-4 shrink-0" />
            <span className="truncate">1. Cek Lokasi {step1Done ? '✓' : ''}</span>
          </button>

          <button
            type="button"
            disabled={!step1Done}
            onClick={() => step1Done && setStep(2)}
            className={`flex items-center gap-2 rounded-2xl border px-3 py-2.5 text-xs font-bold text-left transition disabled:cursor-not-allowed ${
              step2Done
                ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200'
                : step === 2
                  ? 'border-[#1E3A8A] dark:border-[#D4AF37] bg-[#1E3A8A]/5 dark:bg-[#D4AF37]/10 text-[#1E3A8A] dark:text-[#D4AF37]'
                  : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-400'
            }`}
          >
            <QrCode className="h-4 w-4 shrink-0" />
            <span className="truncate">
              {mode === 'pulang' ? '2. Konfirmasi Pulang' : `2. Tunjukkan Barcode ${step2Done ? '✓' : ''}`}
            </span>
          </button>

          <div
            className={`flex items-center gap-2 rounded-2xl border px-3 py-2.5 text-xs font-bold ${
              step === 3 || step2Done
                ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200'
                : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-400'
            }`}
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span className="truncate">3. Terdata Petugas {step2Done ? '✓' : ''}</span>
          </div>
        </div>
      </div>

      {/* STEP 1: Cek Lokasi Berdasarkan Geofencing Area Sekolah */}
      {step === 1 && (
        <div className={`${cardCls} p-5 sm:p-6 space-y-4`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                Langkah 1: Cek Lokasi di Area Sekolah
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Pastikan Anda telah berada di area {settings.Nama_Sekolah} (radius maks{' '}
                <strong className="tabular-nums">{settings.Radius_Meter} meter</strong>).
              </p>
            </div>
            {distanceMeters !== null && (
              <span
                className={`rounded-full px-3 py-1 text-xs font-extrabold tabular-nums ${
                  distanceMeters <= settings.Radius_Meter
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                }`}
              >
                Jarak Anda: {distanceMeters}m
              </span>
            )}
          </div>

          <SchoolGeofenceMap
            schoolLat={settings.Latitude_Sekolah}
            schoolLng={settings.Longitude_Sekolah}
            radiusMeters={settings.Radius_Meter}
            studentLat={studentCoords?.lat}
            studentLng={studentCoords?.lng}
            heightClass="h-60"
          />

          {gpsError && (
            <div className="flex items-start gap-2 rounded-2xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs font-medium text-rose-700 dark:text-rose-200">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{gpsError}</span>
            </div>
          )}

          <div className="flex flex-wrap gap-3 pt-2">
            <button
              type="button"
              disabled={checkingGps}
              onClick={handleCheckLocation}
              className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-2xl bg-[#1E3A8A] px-5 py-3 text-xs font-bold text-white hover:bg-[#172e6e] disabled:opacity-60 transition shadow-sm"
            >
              <LocateFixed className="h-4 w-4" />
              <span>{checkingGps ? 'Mendeteksi Posisi GPS Area Sekolah...' : 'Cek Lokasi di Area Sekolah'}</span>
            </button>

            {step1Done && (
              <button
                type="button"
                onClick={() => setStep(2)}
                className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-2xl bg-[#D4AF37] px-6 py-3 text-xs font-extrabold text-[#11295B] hover:bg-[#c59f2e] transition shadow-sm"
              >
                <span>Lanjut: Tunjukkan Barcode ke Petugas &rarr;</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* STEP 2: Tunjukkan Barcode ke Petugas Sekolah (WKS / Walas / Guru) */}
      {step === 2 && !altFaceMode && (
        <div className="space-y-4">
          <div className={`${cardCls} p-6 sm:p-8 text-center space-y-5 border-2 border-[#1E3A8A]/30 dark:border-[#D4AF37]/40`}>
            {/* Header / Notice */}
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 dark:bg-blue-950/50 px-3.5 py-1 text-xs font-bold text-[#1E3A8A] dark:text-[#D4AF37]">
                <ShieldCheck className="h-4 w-4" />
                <span>Petugas Area Sekolah: WKS, Walas, atau Guru</span>
              </div>
              <h3 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">
                {mode === 'pulang' ? 'Tunjukkan Barcode Presensi Pulang' : 'Tunjukkan Barcode ke Petugas Sekolah'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                {mode === 'pulang'
                  ? 'Silakan tunjukkan barcode di bawah ini kepada petugas sekolah untuk dicatat presensi pulang.'
                  : 'Silakan tunjukkan barcode di bawah ini kepada petugas sekolah (WKS, Walas, atau Guru) untuk dipindai (scan) presensi.'}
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

            {/* Live Waiting Radar / Status Indicator */}
            <div className="rounded-2xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/30 p-4 max-w-md mx-auto space-y-2">
              <div className="flex items-center justify-center gap-2">
                <span className="relative flex h-3 w-3">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-blue-400 opacity-75" />
                  <span className="relative inline-flex rounded-full h-3 w-3 bg-blue-600" />
                </span>
                <span className="text-xs font-bold text-[#1E3A8A] dark:text-[#D4AF37]">
                  Menunggu Scan oleh Petugas di Area Sekolah...
                </span>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-400">
                Sistem memeriksa otomatis setiap 3 detik. Layar akan otomatis berganti ke struk hadir setelah petugas memindai barcode Anda.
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

            {/* Fallback Option */}
            <div className="pt-2 flex flex-wrap items-center justify-center gap-3 text-xs text-slate-500">
              <button
                type="button"
                onClick={() => setAltFaceMode(true)}
                className="inline-flex items-center gap-1.5 font-bold text-[#1E3A8A] dark:text-[#D4AF37] hover:underline"
              >
                <ScanFace className="h-4 w-4" />
                <span>Petugas Sedang Sibuk? Gunakan Scan Wajah Mandiri</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* STEP 2 (Alternative): Face Verification Fallback */}
      {step === 2 && altFaceMode && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 text-xs text-amber-800 dark:text-amber-200">
              <span>
                Mode <strong>Scan Wajah Mandiri (Pengganti Barcode)</strong> aktif.
              </span>
              <button
                type="button"
                onClick={() => setAltFaceMode(false)}
                className="font-bold underline hover:opacity-80 shrink-0"
              >
                Kembali ke Tampilkan Barcode
              </button>
            </div>

          {submitError && (
            <div className="flex items-start gap-2 rounded-2xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs font-medium text-rose-700 dark:text-rose-200">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{submitError}</span>
            </div>
          )}

          {submitting ? (
            <div className={`${cardCls} p-8 text-center`}>
              <Clock className="mx-auto h-8 w-8 animate-spin text-[#1E3A8A] dark:text-[#D4AF37]" />
              <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-white">
                Menyimpan Presensi &amp; Mengirim Notifikasi WhatsApp Orang Tua...
              </p>
            </div>
          ) : (
            <FaceVerificationBox
              studentName={siswa.Nama}
              storedDescriptorJson={siswa.Face_Descriptor_JSON}
              onVerified={handleFaceVerified}
            />
          )}
        </div>
      )}

      {/* STEP 3: Presensi Berhasil Dicatat oleh Petugas Sekolah */}
      {step === 3 && receipt && (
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
            <div className="flex justify-between">
              <span className="text-slate-500 dark:text-slate-400">Petugas Pemindai</span>
              <span className="font-bold text-[#1E3A8A] dark:text-[#D4AF37] text-right truncate max-w-[200px]">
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
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2">
            {canCheckOut && mode !== 'pulang' && (!todayRecord?.Jam_Pulang || todayRecord.Jam_Pulang === '-') && (
              <button
                type="button"
                onClick={() => resetFlow('pulang')}
                className="inline-flex items-center gap-1.5 rounded-2xl bg-[#D4AF37] px-5 py-3 text-xs font-extrabold text-[#11295B] hover:bg-[#c59f2e] transition shadow-sm"
              >
                <LogOut className="h-4 w-4" />
                <span>Lanjut Absen Pulang</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => resetFlow('masuk')}
              className="inline-flex items-center justify-center rounded-2xl bg-[#1E3A8A] px-6 py-3 text-xs font-bold text-white hover:bg-[#172e6e] transition shadow-sm"
            >
              Selesai / Kembali
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
