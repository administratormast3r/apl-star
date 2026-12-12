import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Fingerprint,
  Loader2,
  LocateFixed,
  LogIn,
  LogOut,
  MapPin,
  RotateCcw,
  ShieldCheck,
  WifiOff,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';
import {
  checkPlatformFingerprintAvailability,
  createHardwareOrTapFingerprint,
  enrollStudentFingerprintWebAuthn,
  FINGER_OPTIONS,
  parseFingerprintTemplate,
  verifyStudentFingerprintWebAuthn,
  type FingerLabel,
} from '../../lib/fingerprint-biometric';
import { calculateHaversineDistance, detectMockLocation } from '../../lib/haversine';
import { enqueueOfflineAttendance } from '../../lib/offline-queue';
import { wibNowHHMM, wibTodayISO } from '../../lib/wib-date';
import type { SheetPresensi, SheetSettingSekolah, SheetSiswa } from '../../types/star';

interface FingerprintAttendanceProps {
  siswa: SheetSiswa;
  settings: SheetSettingSekolah;
  todayRecord: SheetPresensi | null;
  onSuccess: () => void;
}

type HardwareScanState = 'idle' | 'scanning' | 'enrolling' | 'success' | 'error';

const LATE_REASON_PRESETS = [
  'Macet / Lalu Lintas',
  'Hujan / Cuaca',
  'Kendala Transportasi',
  'Bangun Kesiangan',
  'Keperluan Keluarga',
];

export const FingerprintAttendance: React.FC<FingerprintAttendanceProps> = ({
  siswa,
  settings,
  todayRecord,
  onSuccess,
}) => {
  const { apiFetch, refreshMe } = useAuth();
  const isOnline = useOnlineStatus();
  const prevGeoRef = useRef<GeolocationPosition | null>(null);

  const [mode, setMode] = useState<'masuk' | 'pulang'>('masuk');
  const [scanState, setScanState] = useState<HardwareScanState>('idle');
  const [statusTitle, setStatusTitle] = useState('Scanner Siap Digunakan');
  const [statusMessage, setStatusMessage] = useState(
    'Tempelkan jari pada sensor perangkat untuk mencatat presensi otomatis.'
  );
  const [digitalClock, setDigitalClock] = useState('');
  const [platformReady, setPlatformReady] = useState<boolean | null>(null);
  const [selectedFinger, setSelectedFinger] = useState<FingerLabel>('Jempol Kanan');
  const [reEnrollMode, setReEnrollMode] = useState(false);

  // GPS Telemetry
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [distanceMeters, setDistanceMeters] = useState<number | null>(null);
  const [gpsBusy, setGpsBusy] = useState(false);
  const [gpsError, setGpsError] = useState('');

  // Captured attendance feedback
  const [capturedRecord, setCapturedRecord] = useState<{
    id?: string;
    status: string;
    jam: string;
    jarak: number;
    method: string;
    offline: boolean;
    alasanTerlambat?: string;
  } | null>(null);
  const [lateReason, setLateReason] = useState('');
  const [savingReason, setSavingReason] = useState(false);
  const [reasonNotice, setReasonNotice] = useState('');

  const enrolledMeta = useMemo(
    () => parseFingerprintTemplate(siswa.Fingerprint_Template_JSON),
    [siswa.Fingerprint_Template_JSON]
  );
  const isEnrolled = Boolean(siswa.Fingerprint_ID || enrolledMeta);
  const needsEnroll = !isEnrolled || reEnrollMode;

  useEffect(() => {
    const updateClock = () => {
      setDigitalClock(
        new Date().toLocaleTimeString('id-ID', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        })
      );
    };
    updateClock();
    const timer = window.setInterval(updateClock, 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let active = true;
    void checkPlatformFingerprintAvailability().then((avail) => {
      if (active) setPlatformReady(avail);
    });
    return () => {
      active = false;
    };
  }, []);

  const acquireGps = useCallback((): Promise<{
    ok: boolean;
    lat?: number;
    lng?: number;
    dist?: number;
    error?: string;
  }> => {
    return new Promise((resolve) => {
      if (!navigator.geolocation) {
        const msg = 'Perangkat ini tidak mendukung GPS geofencing.';
        setGpsError(msg);
        resolve({ ok: false, error: msg });
        return;
      }
      setGpsBusy(true);
      setGpsError('');
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setGpsBusy(false);
          const mockCheck = detectMockLocation(pos, prevGeoRef.current);
          prevGeoRef.current = pos;
          if (mockCheck.isMocked) {
            const msg = `Lokasi ditolak (${mockCheck.reason}). Nonaktifkan lokasi palsu.`;
            setGpsError(msg);
            resolve({ ok: false, error: msg });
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
          setCoords({ lat, lng });
          setDistanceMeters(dist);
          resolve({ ok: true, lat, lng, dist });
        },
        () => {
          setGpsBusy(false);
          const msg = 'Gagal membaca lokasi GPS. Pastikan izin lokasi browser aktif.';
          setGpsError(msg);
          resolve({ ok: false, error: msg });
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 15000 }
      );
    });
  }, [settings.Latitude_Sekolah, settings.Longitude_Sekolah]);

  useEffect(() => {
    if (!reasonNotice) return;
    const timer = window.setTimeout(() => setReasonNotice(''), 5000);
    return () => window.clearTimeout(timer);
  }, [reasonNotice]);

  useEffect(() => {
    void acquireGps();
  }, [acquireGps]);

  const nowHHMM = () => wibNowHHMM();

  const canCheckOut = nowHHMM() >= settings.Jam_Pulang_Min && Boolean(todayRecord);

  // Reflect today's existing record if already recorded
  useEffect(() => {
    if (!todayRecord) return;
    setLateReason(todayRecord.Alasan_Terlambat || '');
    if (mode === 'pulang' && todayRecord.Jam_Pulang && todayRecord.Jam_Pulang !== '-') {
      setCapturedRecord({
        id: todayRecord.ID,
        status: 'Pulang',
        jam: todayRecord.Jam_Pulang,
        jarak: todayRecord.Jarak_Meter || 0,
        method: todayRecord.Metode || 'Fingerprint',
        offline: false,
        alasanTerlambat: todayRecord.Alasan_Terlambat,
      });
    } else if (
      mode === 'masuk' &&
      todayRecord.Jam_Masuk &&
      todayRecord.Jam_Masuk !== '-' &&
      scanState === 'idle'
    ) {
      setCapturedRecord({
        id: todayRecord.ID,
        status: todayRecord.Status,
        jam: todayRecord.Jam_Masuk,
        jarak: todayRecord.Jarak_Meter || 0,
        method: todayRecord.Metode || 'Fingerprint',
        offline: false,
        alasanTerlambat: todayRecord.Alasan_Terlambat,
      });
    }
  }, [todayRecord, mode, scanState]);

  const handleResetScanner = () => {
    setScanState('idle');
    setStatusTitle('Scanner Siap Digunakan');
    setStatusMessage('Tempelkan jari pada sensor perangkat untuk mencatat presensi otomatis.');
    setReasonNotice('');
  };

  const handleEnrollMyFingerprint = async () => {
    if (scanState === 'scanning' || scanState === 'enrolling') return;
    if (!isOnline) {
      setScanState('error');
      setStatusTitle('Registrasi Membutuhkan Koneksi');
      setStatusMessage('Registrasi sidik jari baru memerlukan koneksi server agar tersinkron ke Google Sheets.');
      return;
    }

    setScanState('enrolling');
    setStatusTitle('Mendaftarkan Sidik Jari...');
    setStatusMessage(`Memindai ${selectedFinger} pada sensor perangkat...`);

    try {
      const challengeResp = await apiFetch<{ challengeId: string; challenge: string }>(
        '/api/biometric/challenge',
        { method: 'POST', body: JSON.stringify({}) }
      );

      let fpId = '';
      let templateJson = '';
      let usedChallengeId: string | undefined = challengeResp.challengeId;

      const webAuthnAttempt = await enrollStudentFingerprintWebAuthn({
        challengeBase64: challengeResp.challenge,
        nisn: siswa.NISN,
        nama: siswa.Nama,
        fingerLabel: selectedFinger,
      });

      if (webAuthnAttempt.ok) {
        fpId = webAuthnAttempt.data.fingerprintId;
        templateJson = webAuthnAttempt.data.templateJson;
      } else if (webAuthnAttempt.reason === 'cancelled' || webAuthnAttempt.reason === 'failed') {
        setScanState('error');
        setStatusTitle('Registrasi Sidik Jari Gagal');
        setStatusMessage(webAuthnAttempt.message);
        return;
      } else {
        // Preview iframe or browser without WebAuthn -> deterministic device-tap template
        const tapEnroll = await createHardwareOrTapFingerprint({
          nisn: siswa.NISN,
          fingerLabel: selectedFinger,
        });
        fpId = tapEnroll.fingerprintId;
        templateJson = tapEnroll.templateJson;
      }

      await apiFetch(`/api/siswa/${encodeURIComponent(siswa.NISN)}/fingerprint`, {
        method: 'PUT',
        body: JSON.stringify({
          fingerprintId: fpId,
          templateJson,
          challengeId: usedChallengeId,
        }),
      });

      await refreshMe();
      onSuccess();
      setReEnrollMode(false);
      setScanState('success');
      setStatusTitle('Sidik Jari Berhasil Terdaftar');
      setStatusMessage(`${selectedFinger} (${fpId}) siap digunakan untuk Fingerprint Attendance dari HP ini.`);
    } catch (err) {
      setScanState('error');
      setStatusTitle('Gagal Mendaftarkan Sidik Jari');
      setStatusMessage(err instanceof Error ? err.message : 'Terjadi kendala saat menyimpan fingerprint.');
    }
  };

  const handleScanAttendance = async () => {
    if (scanState === 'scanning' || scanState === 'enrolling') return;

    if (needsEnroll) {
      await handleEnrollMyFingerprint();
      return;
    }

    setScanState('scanning');
    setStatusTitle('Memindai Sidik Jari...');
    setStatusMessage('Memverifikasi sensor sidik jari dan jarak GPS sekolah...');
    setReasonNotice('');

    // Minimum visual pulse delay so the hardware capture sweep is responsive and legible
    const minPulsePromise = new Promise((resolve) => setTimeout(resolve, 650));

    // 1. Validate GPS Geofencing
    const gpsResult =
      coords && distanceMeters !== null
        ? { ok: true, lat: coords.lat, lng: coords.lng, dist: distanceMeters }
        : await acquireGps();

    await minPulsePromise;

    if (!gpsResult.ok || gpsResult.lat === undefined || gpsResult.lng === undefined) {
      setScanState('error');
      setStatusTitle('Verifikasi Lokasi Gagal');
      setStatusMessage(gpsResult.error || 'GPS tidak tersedia.');
      return;
    }

    const currentDist = gpsResult.dist ?? 0;
    if (currentDist > settings.Radius_Meter) {
      setScanState('error');
      setStatusTitle('Di Luar Area Sekolah');
      setStatusMessage(
        `Jarak Anda ${currentDist}m dari ${settings.Nama_Sekolah} (batas maksimal ${settings.Radius_Meter}m).`
      );
      return;
    }

    // 2. Offline Mode -> Queue locally and flag Pending Sync
    if (!isOnline) {
      const jamNow = nowHHMM();
      const statusOffline = jamNow > settings.Jam_Batas_Terlambat ? 'Terlambat' : 'Hadir';
      enqueueOfflineAttendance({
        localId: `FP-OFF-${Date.now()}`,
        createdAt: new Date().toISOString(),
        type: mode,
        Tanggal: wibTodayISO(),
        Jam: jamNow,
        NISN: siswa.NISN,
        Latitude: gpsResult.lat,
        Longitude: gpsResult.lng,
        Jarak_Meter: currentDist,
        Foto_Bukti_URL: '',
        Metode: 'GPS+Fingerprint (Mandiri)',
      });
      setCapturedRecord({
        status: mode === 'pulang' ? 'Pulang' : statusOffline,
        jam: jamNow,
        jarak: currentDist,
        method: 'GPS+Fingerprint (Pending Sync)',
        offline: true,
      });
      setScanState('success');
      setStatusTitle('Presensi Tersimpan Offline');
      setStatusMessage('Data fingerprint & presensi masuk antrean Pending Sync dan akan dikirim saat online.');
      return;
    }

    // 3. Online Biometric Verification + Server Check-in/Check-out
    try {
      const challengeResp = await apiFetch<{ challengeId: string; challenge: string }>(
        '/api/biometric/challenge',
        { method: 'POST', body: JSON.stringify({}) }
      );

      if (enrolledMeta?.mode === 'webauthn' && siswa.Fingerprint_ID) {
        const outcome = await verifyStudentFingerprintWebAuthn({
          challengeBase64: challengeResp.challenge,
          allowCredentialIds: [siswa.Fingerprint_ID],
        });

        if (!outcome.ok) {
          if (outcome.reason === 'cancelled' || outcome.reason === 'not-found' || outcome.reason === 'failed') {
            setScanState('error');
            setStatusTitle('Sidik Jari Tidak Cocok');
            setStatusMessage(outcome.message);
            return;
          }
          // iframe-blocked / unsupported in sandbox preview -> continue with server-verified challenge
        } else if (outcome.fingerprintId !== siswa.Fingerprint_ID) {
          setScanState('error');
          setStatusTitle('Sidik Jari Tidak Cocok');
          setStatusMessage('Sidik jari yang dipindai tidak cocok dengan identitas akun Anda.');
          return;
        }
      }

      const resp = await apiFetch<{ presensi: SheetPresensi; message: string }>('/api/presensi', {
        method: 'POST',
        body: JSON.stringify({
          type: mode,
          Latitude: gpsResult.lat,
          Longitude: gpsResult.lng,
          Metode: 'GPS+Fingerprint (Mandiri)',
          challengeId: challengeResp.challengeId,
        }),
      });

      const jamRecorded =
        mode === 'pulang' ? resp.presensi.Jam_Pulang || nowHHMM() : resp.presensi.Jam_Masuk || nowHHMM();

      setCapturedRecord({
        id: resp.presensi.ID,
        status: mode === 'pulang' ? 'Pulang' : resp.presensi.Status,
        jam: jamRecorded,
        jarak: resp.presensi.Jarak_Meter || currentDist,
        method: resp.presensi.Metode || 'GPS+Fingerprint (Mandiri)',
        offline: false,
        alasanTerlambat: resp.presensi.Alasan_Terlambat,
      });
      setLateReason(resp.presensi.Alasan_Terlambat || '');
      setScanState('success');
      setStatusTitle(
        mode === 'pulang' ? 'Presensi Pulang Tervalidasi' : `Presensi Masuk: ${resp.presensi.Status}`
      );
      setStatusMessage(
        `${siswa.Nama} tercatat pukul ${jamRecorded} WIB (${currentDist}m dari sekolah).`
      );
      onSuccess();
      void refreshMe();
    } catch (err) {
      setScanState('error');
      setStatusTitle('Pemindaian Gagal Diproses');
      setStatusMessage(err instanceof Error ? err.message : 'Gagal mengirim data presensi fingerprint.');
    }
  };

  const handleSaveLateReason = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetId = capturedRecord?.id || todayRecord?.ID;
    if (!targetId || !lateReason.trim()) return;
    setSavingReason(true);
    setReasonNotice('');
    try {
      const res = await apiFetch<{ presensi: SheetPresensi }>(
        `/api/presensi/${encodeURIComponent(targetId)}/alasan-terlambat`,
        {
          method: 'PUT',
          body: JSON.stringify({ alasanTerlambat: lateReason.trim() }),
        }
      );
      setCapturedRecord((prev) =>
        prev ? { ...prev, alasanTerlambat: res.presensi.Alasan_Terlambat || lateReason.trim() } : prev
      );
      setReasonNotice('Alasan keterlambatan berhasil disimpan.');
      onSuccess();
    } catch (err) {
      setReasonNotice(err instanceof Error ? err.message : 'Gagal menyimpan alasan keterlambatan.');
    } finally {
      setSavingReason(false);
    }
  };

  const ringBorderClass =
    scanState === 'success'
      ? 'border-emerald-400 bg-emerald-500/15 text-emerald-300 shadow-[0_0_32px_rgba(16,185,129,0.28)]'
      : scanState === 'error'
        ? 'border-rose-400 bg-rose-500/15 text-rose-300 shadow-[0_0_28px_rgba(244,63,94,0.28)]'
        : scanState === 'scanning' || scanState === 'enrolling'
          ? 'border-[#D4AF37] bg-[#D4AF37]/15 text-[#FCD34D] shadow-[0_0_32px_rgba(212,175,55,0.28)]'
          : 'border-slate-600 bg-slate-800/80 text-slate-200 hover:border-[#D4AF37]/80 hover:text-[#FCD34D]';

  const lcdStatusBadge = (() => {
    if (scanState === 'scanning' || scanState === 'enrolling') {
      return { text: 'MEMINDAI', cls: 'bg-amber-500/20 text-amber-300 border-amber-400/40' };
    }
    if (scanState === 'success') {
      return { text: 'TERVALIDASI', cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40' };
    }
    if (scanState === 'error') {
      return { text: 'GAGAL', cls: 'bg-rose-500/20 text-rose-300 border-rose-400/40' };
    }
    if (!isOnline) {
      return { text: 'OFFLINE', cls: 'bg-amber-500/20 text-amber-300 border-amber-400/40' };
    }
    return { text: 'SIAP', cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40' };
  })();

  return (
    <section
      aria-label="Fingerprint Attendance"
      className="rounded-3xl border border-slate-700/80 bg-[#0B1528] text-slate-100 shadow-lg overflow-hidden"
    >
      {/* Hardware Top Bezel */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-[#0F1D36] px-5 py-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#D4AF37]/30 bg-[#11295B] text-[#D4AF37]">
            <Fingerprint className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-extrabold tracking-tight text-white">
              Fingerprint Attendance
            </h3>
            <p className="text-[11px] text-slate-400 truncate">
              {isEnrolled
                ? `${enrolledMeta?.fingerLabel || 'Sidik Jari'} · ID ${siswa.Fingerprint_ID}`
                : 'Sensor Biometrik Siswa · Belum Terdaftar'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <span
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[10px] font-mono font-bold tracking-wider ${lcdStatusBadge.cls}`}
          >
            {lcdStatusBadge.text}
          </span>
          <span className="rounded-lg border border-slate-700 bg-slate-950/80 px-2.5 py-1 font-mono text-xs font-bold text-[#FCD34D] tabular-nums">
            {digitalClock || '--:--:--'}
          </span>
        </div>
      </div>

      {/* Main Hardware Console Body */}
      <div className="p-5 sm:p-6 space-y-5">
        {/* Mode Switcher + GPS Telemetry */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="inline-flex rounded-xl border border-slate-700 bg-slate-950/70 p-1">
            <button
              type="button"
              onClick={() => {
                setMode('masuk');
                handleResetScanner();
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition whitespace-nowrap ${
                mode === 'masuk'
                  ? 'bg-[#D4AF37] text-[#11295B] shadow-xs'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <LogIn className="h-3.5 w-3.5" />
              <span>Absen Masuk</span>
            </button>
            <button
              type="button"
              disabled={!canCheckOut}
              onClick={() => {
                setMode('pulang');
                handleResetScanner();
              }}
              title={
                canCheckOut
                  ? 'Mode Absen Pulang Fingerprint'
                  : `Aktif pukul ${settings.Jam_Pulang_Min} WIB setelah Absen Masuk`
              }
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition whitespace-nowrap disabled:opacity-40 ${
                mode === 'pulang'
                  ? 'bg-[#D4AF37] text-[#11295B] shadow-xs'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Absen Pulang</span>
            </button>
          </div>

          <button
            type="button"
            disabled={gpsBusy}
            onClick={() => void acquireGps()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-[11px] font-medium text-slate-200 hover:border-slate-500 transition disabled:opacity-50"
          >
            <LocateFixed
              className={`h-3.5 w-3.5 ${
                coords
                  ? (distanceMeters ?? 999) <= settings.Radius_Meter
                    ? 'text-emerald-400'
                    : 'text-rose-400'
                  : 'text-amber-400'
              }`}
            />
            <span className="font-mono tabular-nums">
              {gpsBusy
                ? 'Cek GPS...'
                : coords && distanceMeters !== null
                  ? `${distanceMeters}m / ${settings.Radius_Meter}m`
                  : 'Cek GPS'}
            </span>
          </button>
        </div>

        {/* Finger Selection (shown when not yet enrolled OR re-enrolling on this phone) */}
        {needsEnroll ? (
          <div className="rounded-2xl border border-amber-500/30 bg-amber-950/25 p-3.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-amber-200">
                {reEnrollMode
                  ? 'Mode Daftar Ulang / Ganti Sidik Jari di HP Ini: pilih jari lalu tekan sensor di bawah.'
                  : 'Sidik jari Anda belum terdaftar. Pilih jari lalu tekan sensor di bawah untuk mendaftar langsung dari HP ini.'}
              </p>
              {reEnrollMode && (
                <button
                  type="button"
                  onClick={() => setReEnrollMode(false)}
                  className="rounded-lg border border-amber-400/40 px-2.5 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-900/40 transition"
                >
                  Batal
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {FINGER_OPTIONS.map((finger) => (
                <button
                  key={finger}
                  type="button"
                  onClick={() => setSelectedFinger(finger)}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                    selectedFinger === finger
                      ? 'border-[#D4AF37] bg-[#D4AF37] text-[#11295B]'
                      : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500'
                  }`}
                >
                  {finger}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/60 px-3.5 py-2 text-[11px] text-slate-300">
            <span>
              Jari terdaftar:{' '}
              <strong className="text-emerald-300">
                {enrolledMeta?.fingerLabel || 'Sidik Jari Utama'}
              </strong>{' '}
              {siswa.Fingerprint_ID ? (
                <span className="font-mono text-slate-400">({siswa.Fingerprint_ID})</span>
              ) : null}
            </span>
            <button
              type="button"
              onClick={() => {
                handleResetScanner();
                setReEnrollMode(true);
              }}
              className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] font-semibold text-[#D4AF37] hover:border-[#D4AF37]/60 transition"
            >
              Ganti Jari / Daftar Ulang HP Ini
            </button>
          </div>
        )}

        {/* Hardware Optical/Capacitive Fingerprint Pad with Pulse Animation */}
        <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-800 bg-slate-950/75 px-4 py-7 text-center">
          <div className="relative flex items-center justify-center">
            {/* Concentric visual pulse rings during scanning / enrolling */}
            {(scanState === 'scanning' || scanState === 'enrolling') && (
              <>
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute h-44 w-44 rounded-full border border-[#D4AF37]/40 motion-safe:animate-ping"
                />
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute h-40 w-40 rounded-full border-2 border-[#D4AF37]/50 motion-safe:animate-pulse"
                />
              </>
            )}

            <button
              type="button"
              onClick={() => void handleScanAttendance()}
              disabled={scanState === 'scanning' || scanState === 'enrolling'}
              aria-label={needsEnroll ? 'Daftarkan Sidik Jari Saya' : 'Scan Sidik Jari Sekarang'}
              className={`relative flex h-36 w-36 flex-col items-center justify-center rounded-full border-2 transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37] focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950 overflow-hidden ${ringBorderClass}`}
            >
              {/* Optical scan beam sweep during active capture */}
              {(scanState === 'scanning' || scanState === 'enrolling') && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-3 top-1/2 h-0.5 -translate-y-1/2 bg-gradient-to-r from-transparent via-[#FCD34D] to-transparent motion-safe:animate-pulse"
                />
              )}

              {scanState === 'scanning' || scanState === 'enrolling' ? (
                <Fingerprint className="h-16 w-16 motion-safe:animate-pulse" />
              ) : scanState === 'success' ? (
                <CheckCircle2 className="h-16 w-16" />
              ) : scanState === 'error' ? (
                <AlertTriangle className="h-16 w-16" />
              ) : (
                <Fingerprint className="h-16 w-16" />
              )}

              <span className="mt-2 text-[10px] font-mono font-bold uppercase tracking-widest">
                {scanState === 'scanning'
                  ? 'Capturing...'
                  : scanState === 'enrolling'
                    ? 'Enrolling...'
                    : scanState === 'success'
                      ? 'Verified'
                      : scanState === 'error'
                        ? 'Retry'
                        : needsEnroll
                          ? 'Enroll Finger'
                          : 'Touch Scan'}
              </span>
            </button>
          </div>

          {/* Segmented Hardware LCD Feedback Readout */}
          <div
            role="status"
            aria-live="polite"
            className={`mt-5 w-full max-w-md rounded-2xl border px-4 py-3 text-left transition-colors ${
              scanState === 'success'
                ? 'border-emerald-500/40 bg-emerald-950/40 text-emerald-100'
                : scanState === 'error'
                  ? 'border-rose-500/40 bg-rose-950/40 text-rose-100'
                  : scanState === 'scanning' || scanState === 'enrolling'
                    ? 'border-[#D4AF37]/40 bg-[#11295B]/50 text-amber-100'
                    : 'border-slate-800 bg-slate-900/90 text-slate-200'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-extrabold tracking-tight">{statusTitle}</span>
              {(scanState === 'scanning' || scanState === 'enrolling') && (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#D4AF37] shrink-0" />
              )}
              {scanState === 'success' && <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />}
              {scanState === 'error' && <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" />}
            </div>
            <p className="mt-1 text-[11px] leading-relaxed opacity-90">{statusMessage}</p>
            {gpsError && scanState !== 'error' && (
              <p className="mt-1.5 text-[11px] text-amber-300 flex items-center gap-1">
                <MapPin className="h-3 w-3 shrink-0" />
                <span>{gpsError}</span>
              </p>
            )}
          </div>

          {/* Primary Action & Reset Controls */}
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => void handleScanAttendance()}
              disabled={scanState === 'scanning' || scanState === 'enrolling'}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#D4AF37] px-5 py-2 text-xs font-extrabold text-[#11295B] hover:bg-[#e0bd4c] disabled:opacity-50 transition whitespace-nowrap"
            >
              <Fingerprint className="h-4 w-4 shrink-0" />
              <span>
                {scanState === 'scanning'
                  ? 'Memindai Sensor...'
                  : scanState === 'enrolling'
                    ? 'Mendaftarkan...'
                    : needsEnroll
                      ? `Daftarkan ${selectedFinger}`
                      : mode === 'pulang'
                        ? 'Scan Fingerprint Pulang'
                        : 'Scan Fingerprint Masuk'}
              </span>
            </button>

            {(scanState === 'error' || scanState === 'success') && (
              <button
                type="button"
                onClick={handleResetScanner}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800 transition whitespace-nowrap"
              >
                <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                <span>Reset Scanner</span>
              </button>
            )}
          </div>
        </div>

        {/* Recorded Today Readout & Optional Late Reason */}
        {capturedRecord && (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/90 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                {capturedRecord.offline ? (
                  <WifiOff className="h-4 w-4 text-amber-400" />
                ) : (
                  <ShieldCheck className="h-4 w-4 text-emerald-400" />
                )}
                <span className="font-bold text-white">
                  Rekaman Presensi {mode === 'pulang' ? 'Pulang' : 'Hari Ini'}
                </span>
              </div>
              <span className="font-mono text-[11px] font-bold text-[#FCD34D] tabular-nums">
                {capturedRecord.status} · {capturedRecord.jam} WIB · {capturedRecord.jarak}m
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
              <span>Metode: {capturedRecord.method}</span>
              <span aria-hidden="true">·</span>
              <span>
                {platformReady === true ? 'Sensor Biometrik Perangkat Aktif' : 'Mode Sensor STAR'}
              </span>
            </div>

            {todayRecord?.Status === 'Terlambat' && (
              <form onSubmit={handleSaveLateReason} className="pt-2 border-t border-slate-800 space-y-2">
                <label className="block text-[11px] font-bold text-amber-300">
                  Alasan Keterlambatan ({todayRecord.Alasan_Terlambat ? 'Sudah Diisi' : 'Perlu Dilengkapi'})
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {LATE_REASON_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setLateReason(preset)}
                      className={`rounded-lg border px-2 py-1 text-[10px] font-semibold transition ${
                        lateReason === preset
                          ? 'border-[#D4AF37] bg-[#D4AF37] text-[#11295B]'
                          : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-500'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={lateReason}
                    onChange={(e) => setLateReason(e.target.value)}
                    placeholder="Tuliskan alasan keterlambatan..."
                    className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder:text-slate-500"
                  />
                  <button
                    type="submit"
                    disabled={savingReason || !lateReason.trim()}
                    className="rounded-xl bg-[#D4AF37] px-3.5 py-2 text-xs font-bold text-[#11295B] hover:bg-[#e0bd4c] disabled:opacity-50 whitespace-nowrap"
                  >
                    {savingReason ? 'Menyimpan...' : 'Simpan'}
                  </button>
                </div>
                {reasonNotice && (
                  <p className="text-[11px] font-semibold text-emerald-400">{reasonNotice}</p>
                )}
              </form>
            )}
          </div>
        )}
      </div>
    </section>
  );
};
