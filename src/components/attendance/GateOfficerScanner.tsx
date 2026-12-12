import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Bell,
  Camera,
  CheckCircle2,
  Clock,
  Fingerprint,
  Keyboard,
  Loader2,
  LocateFixed,
  MapPin,
  QrCode,
  RefreshCw,
  Search,
  ShieldCheck,
  Usb,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Html5Qrcode } from 'html5-qrcode';
import { useAuth } from '../../context/AuthContext';
import {
  checkPlatformFingerprintAvailability,
  computeUsbSensorToken,
  parseFingerprintTemplate,
  verifyStudentFingerprintWebAuthn,
} from '../../lib/fingerprint-biometric';
import { wibTodayISO } from '../../lib/wib-date';
import { formatNisn, type AttendanceStatus, type SheetPresensi, type SheetSiswa } from '../../types/star';
import { TablePagination } from '../ui/TablePagination';

interface GateOfficerScannerProps {
  onNavigate?: (tabId: string) => void;
}

interface FingerprintDirectoryItem {
  NISN: string;
  Nama: string;
  Kelas: string;
  Fingerprint_ID: string;
  Fingerprint_Template_JSON: string;
}

interface ScanResultItem {
  id: string;
  nisn: string;
  nama: string;
  kelas: string;
  jam: string;
  jamMasuk?: string;
  jamPulang?: string;
  mode: 'masuk' | 'pulang';
  status: AttendanceStatus;
  jarakMeter?: number;
  locationSource?: string;
  scanMethod?: 'barcode' | 'fingerprint';
  waStatus?: string;
  alreadyRecorded?: boolean;
  alasanTerlambat?: string;
}

const LATE_REASON_PRESETS = [
  'Macet / Lalu Lintas',
  'Hujan / Cuaca',
  'Kendala Transportasi',
  'Bangun Kesiangan',
  'Keperluan Keluarga',
];

export const GateOfficerScanner: React.FC<GateOfficerScannerProps> = () => {
  const { apiFetch, user, guru } = useAuth();
  const [scanMode, setScanMode] = useState<'masuk' | 'pulang'>('masuk');
  const [scannerTab, setScannerTab] = useState<'barcode' | 'fingerprint'>('barcode');
  const [scanResult, setScanResult] = useState<ScanResultItem | null>(null);
  const [sessionLogs, setSessionLogs] = useState<ScanResultItem[]>([]);
  const [manualInput, setManualInput] = useState('');
  const [preFillAlasanTerlambat, setPreFillAlasanTerlambat] = useState('');
  const [reasonDraft, setReasonDraft] = useState('');
  const [savingReason, setSavingReason] = useState(false);
  const [reasonFeedback, setReasonFeedback] = useState('');
  const [processing, setProcessing] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [cameraActive, setCameraActive] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [currentTime, setCurrentTime] = useState('');
  const [filterQuery, setFilterQuery] = useState('');
  const [logsPage, setLogsPage] = useState(1);
  const [logsPageSize, setLogsPageSize] = useState(10);

  // Officer GPS location state
  const [officerCoords, setOfficerCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [gpsBusy, setGpsBusy] = useState(false);

  // Officer Fingerprint Scan state
  const [platformSensorReady, setPlatformSensorReady] = useState<boolean | null>(null);
  const [fingerprintDirectory, setFingerprintDirectory] = useState<FingerprintDirectoryItem[]>([]);
  const [fpSearchQuery, setFpSearchQuery] = useState('');
  const [usbReaderInput, setUsbReaderInput] = useState('');
  const [fpStatusInfo, setFpStatusInfo] = useState('');

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const cameraBusyRef = useRef(false);
  const lastScannedCodeRef = useRef<{ code: string; time: number }>({ code: '', time: 0 });
  const processingRef = useRef(false);
  const scanModeRef = useRef<'masuk' | 'pulang'>(scanMode);
  const officerCoordsRef = useRef<{ lat: number; lng: number } | null>(officerCoords);
  const preFillAlasanRef = useRef('');

  useEffect(() => {
    if (!errorMessage) return;
    const timer = window.setTimeout(() => setErrorMessage(''), 5000);
    return () => window.clearTimeout(timer);
  }, [errorMessage]);

  useEffect(() => {
    if (!reasonFeedback) return;
    const timer = window.setTimeout(() => setReasonFeedback(''), 5000);
    return () => window.clearTimeout(timer);
  }, [reasonFeedback]);

  useEffect(() => {
    if (!fpStatusInfo) return;
    const timer = window.setTimeout(() => setFpStatusInfo(''), 5000);
    return () => window.clearTimeout(timer);
  }, [fpStatusInfo]);

  useEffect(() => {
    scanModeRef.current = scanMode;
  }, [scanMode]);

  useEffect(() => {
    officerCoordsRef.current = officerCoords;
  }, [officerCoords]);

  useEffect(() => {
    preFillAlasanRef.current = preFillAlasanTerlambat;
  }, [preFillAlasanTerlambat]);

  const parsedFingerprintDirectory = useMemo(() => {
    return fingerprintDirectory
      .filter((item) => Boolean(item.Fingerprint_ID || item.Fingerprint_Template_JSON))
      .map((item) => ({
        ...item,
        meta: parseFingerprintTemplate(item.Fingerprint_Template_JSON),
      }));
  }, [fingerprintDirectory]);

  const filteredFingerprintDirectory = useMemo(() => {
    const q = fpSearchQuery.trim().toLowerCase();
    if (!q) return parsedFingerprintDirectory;
    return parsedFingerprintDirectory.filter(
      (item) =>
        item.Nama.toLowerCase().includes(q) ||
        item.NISN.toLowerCase().includes(q) ||
        item.Kelas.toLowerCase().includes(q) ||
        item.Fingerprint_ID.toLowerCase().includes(q)
    );
  }, [parsedFingerprintDirectory, fpSearchQuery]);

  // Acquire officer device GPS
  const refreshOfficerGps = useCallback(() => {
    if (!navigator.geolocation) return;
    setGpsBusy(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsBusy(false);
        setOfficerCoords({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
        });
      },
      () => {
        setGpsBusy(false);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 15000 }
    );
  }, []);

  useEffect(() => {
    refreshOfficerGps();
  }, [refreshOfficerGps]);

  // Live clock
  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      setCurrentTime(
        now.toLocaleTimeString('id-ID', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        })
      );
    };
    updateTime();
    const interval = setInterval(updateTime, 1000);
    return () => clearInterval(interval);
  }, []);

  // Load today's scanned school-area records & enrolled student fingerprints
  const loadDirectoryAndTodayLogs = useCallback(async () => {
    const today = wibTodayISO();
    try {
      const [rows, enrolledList] = await Promise.all([
        apiFetch<SheetPresensi[]>(`/api/presensi?tanggal=${today}`),
        apiFetch<FingerprintDirectoryItem[]>('/api/siswa/fingerprint-directory').catch(
          () => [] as FingerprintDirectoryItem[]
        ),
      ]);
      const dailyRows = rows
        .filter((r) => !r.Mata_Pelajaran && r.Jam_Masuk && r.Jam_Masuk !== '-')
        .map<ScanResultItem>((r) => ({
          id: r.ID,
          nisn: r.NISN,
          nama: r.Nama,
          kelas: r.Kelas,
          jam: r.Jam_Pulang && r.Jam_Pulang !== '-' ? r.Jam_Pulang : r.Jam_Masuk,
          jamMasuk: r.Jam_Masuk,
          jamPulang: r.Jam_Pulang && r.Jam_Pulang !== '-' ? r.Jam_Pulang : undefined,
          mode: r.Jam_Pulang && r.Jam_Pulang !== '-' ? 'pulang' : 'masuk',
          status: r.Status,
          jarakMeter: r.Jarak_Meter,
          locationSource: r.Metode?.includes('GPS Barcode')
            ? 'GPS Barcode Siswa'
            : r.Metode?.includes('GPS Petugas')
            ? 'GPS Petugas'
            : 'Area Sekolah',
          scanMethod: r.Metode?.includes('Fingerprint') ? 'fingerprint' : 'barcode',
          waStatus: 'Tercatat',
          alasanTerlambat: r.Alasan_Terlambat,
        }));
      setSessionLogs(dailyRows);
      setFingerprintDirectory(enrolledList);
    } catch {
      // ignore initial load error
    }
  }, [apiFetch]);

  useEffect(() => {
    void loadDirectoryAndTodayLogs();
  }, [loadDirectoryAndTodayLogs]);

  // Check platform fingerprint availability when switching to fingerprint tab
  useEffect(() => {
    if (scannerTab !== 'fingerprint') return;
    let active = true;
    void checkPlatformFingerprintAvailability().then((avail) => {
      if (active) setPlatformSensorReady(avail);
    });
    return () => {
      active = false;
    };
  }, [scannerTab]);

  // Audio feedback using Web Audio API
  const playBeep = useCallback(
    (type: 'success' | 'warn' | 'error') => {
      if (!soundEnabled) return;
      try {
        const AudioContextClass =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioContextClass) return;
        const ctx = new AudioContextClass();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.connect(gain);
        gain.connect(ctx.destination);

        if (type === 'success') {
          osc.frequency.setValueAtTime(880, ctx.currentTime);
          osc.frequency.setValueAtTime(1174.66, ctx.currentTime + 0.08);
          gain.gain.setValueAtTime(0.3, ctx.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.25);
          osc.start();
          osc.stop(ctx.currentTime + 0.25);
        } else if (type === 'warn') {
          osc.frequency.setValueAtTime(587.33, ctx.currentTime);
          osc.frequency.setValueAtTime(440, ctx.currentTime + 0.1);
          gain.gain.setValueAtTime(0.3, ctx.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.3);
          osc.start();
          osc.stop(ctx.currentTime + 0.3);
        } else {
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(220, ctx.currentTime);
          gain.gain.setValueAtTime(0.3, ctx.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.35);
          osc.start();
          osc.stop(ctx.currentTime + 0.35);
        }
      } catch {
        // audio context blocked or unavailable
      }
    },
    [soundEnabled]
  );

  const submitScanToServer = useCallback(
    async (params: {
      code?: string;
      fingerprintId?: string;
      challengeId?: string;
      scanMethod: 'barcode' | 'fingerprint';
    }) => {
      const trimmed = (params.code || '').trim();
      const fpId = (params.fingerprintId || '').trim();
      const dedupeKey = trimmed || fpId;
      if (!dedupeKey || processingRef.current) return;

      const activeMode = scanModeRef.current;

      // Debounce duplicate scans within 3 seconds
      const now = Date.now();
      if (
        lastScannedCodeRef.current.code === `${activeMode}:${params.scanMethod}:${dedupeKey}` &&
        now - lastScannedCodeRef.current.time < 3000
      ) {
        return;
      }
      lastScannedCodeRef.current = { code: `${activeMode}:${params.scanMethod}:${dedupeKey}`, time: now };

      processingRef.current = true;
      setProcessing(true);
      setErrorMessage('');

      try {
        const coords = officerCoordsRef.current;
        const preAlasan = activeMode === 'masuk' ? preFillAlasanRef.current.trim() : '';
        const resp = await apiFetch<{
          presensi: SheetPresensi;
          siswa: SheetSiswa;
          alreadyRecorded?: boolean;
          locationSource?: string;
          jarakMeter?: number;
          waLog?: { Status: string } | null;
          message: string;
        }>('/api/presensi/scan-gerbang', {
          method: 'POST',
          body: JSON.stringify({
            barcodeOrNisn: trimmed || undefined,
            fingerprintId: fpId || undefined,
            challengeId: params.challengeId,
            mode: activeMode,
            scanMethod: params.scanMethod,
            officerLat: coords?.lat,
            officerLng: coords?.lng,
            alasanTerlambat: preAlasan || undefined,
          }),
        });

        const item: ScanResultItem = {
          id: resp.presensi.ID || String(Date.now()),
          nisn: resp.siswa.NISN,
          nama: resp.siswa.Nama,
          kelas: resp.siswa.Kelas,
          jam: (activeMode === 'pulang' ? resp.presensi.Jam_Pulang : resp.presensi.Jam_Masuk) || '-',
          jamMasuk: resp.presensi.Jam_Masuk,
          jamPulang:
            resp.presensi.Jam_Pulang && resp.presensi.Jam_Pulang !== '-'
              ? resp.presensi.Jam_Pulang
              : undefined,
          mode: activeMode,
          status: resp.presensi.Status,
          jarakMeter: resp.jarakMeter ?? resp.presensi.Jarak_Meter,
          locationSource: resp.locationSource || 'Area Sekolah',
          scanMethod: params.scanMethod,
          waStatus: resp.waLog?.Status,
          alreadyRecorded: resp.alreadyRecorded,
          alasanTerlambat: resp.presensi.Alasan_Terlambat,
        };

        setScanResult(item);
        setReasonDraft(item.alasanTerlambat || '');
        setReasonFeedback('');
        if (resp.alreadyRecorded) {
          playBeep('warn');
        } else {
          playBeep('success');
          if (preAlasan) setPreFillAlasanTerlambat('');
          setSessionLogs((prev) => [item, ...prev.filter((p) => p.nisn !== item.nisn)]);
        }
      } catch (err) {
        playBeep('error');
        setErrorMessage(err instanceof Error ? err.message : 'Gagal memproses presensi siswa.');
      } finally {
        processingRef.current = false;
        setProcessing(false);
      }
    },
    [apiFetch, playBeep]
  );

  const submitScanRef = useRef(submitScanToServer);
  useEffect(() => {
    submitScanRef.current = submitScanToServer;
  }, [submitScanToServer]);

  // Barcode camera lifecycle
  const stopBarcodeCamera = useCallback(async () => {
    try {
      if (scannerRef.current) {
        if (scannerRef.current.isScanning) {
          await scannerRef.current.stop();
        }
        scannerRef.current.clear();
        scannerRef.current = null;
      }
    } catch {
      // ignore
    } finally {
      setCameraActive(false);
    }
  }, []);

  const startBarcodeCamera = useCallback(async () => {
    if (cameraBusyRef.current) return;
    cameraBusyRef.current = true;
    try {
      setErrorMessage('');
      const scannerId = 'gate-officer-qr-reader';
      const el = document.getElementById(scannerId);
      if (!el) return;

      await stopBarcodeCamera();
      const html5Qr = new Html5Qrcode(scannerId);
      scannerRef.current = html5Qr;

      const scanConfig = {
        fps: 15,
        qrbox: (viewfinderWidth: number, viewfinderHeight: number) => {
          const edge = Math.max(160, Math.min(260, Math.floor(Math.min(viewfinderWidth, viewfinderHeight) * 0.72)));
          return { width: edge, height: edge };
        },
      };
      const onSuccess = (decodedText: string) => {
        void submitScanRef.current({ code: decodedText, scanMethod: 'barcode' });
      };
      const onMiss = () => {};

      let started = false;
      try {
        const cameras = await Html5Qrcode.getCameras();
        if (cameras && cameras.length > 0) {
          const backCam = cameras.find((c) => /back|rear|belakang|environment/i.test(c.label));
          const cameraId = (backCam || cameras[0]).id;
          await html5Qr.start(cameraId, scanConfig, onSuccess, onMiss);
          started = true;
        }
      } catch {
        // Fallback to constraint-based camera selection below
      }

      if (!started) {
        try {
          await html5Qr.start({ facingMode: 'environment' }, scanConfig, onSuccess, onMiss);
        } catch {
          await html5Qr.start({ facingMode: 'user' }, scanConfig, onSuccess, onMiss);
        }
      }
      setCameraActive(true);
    } catch (err) {
      await stopBarcodeCamera();
      setErrorMessage(
        err instanceof Error
          ? `Gagal mengakses kamera: ${err.message}`
          : 'Gagal membuka kamera perangkat.'
      );
    } finally {
      cameraBusyRef.current = false;
    }
  }, [stopBarcodeCamera]);

  // Switch between Barcode camera and Fingerprint panel
  useEffect(() => {
    if (scannerTab === 'barcode') {
      void startBarcodeCamera();
    } else {
      void stopBarcodeCamera();
    }
    return () => {
      void stopBarcodeCamera();
    };
  }, [scannerTab, startBarcodeCamera, stopBarcodeCamera]);

  // Officer WebAuthn Fingerprint Scan (all enrolled WebAuthn credentials or a single student)
  const handleScanFingerprintWebAuthn = async (targetStudent?: FingerprintDirectoryItem & { meta?: ReturnType<typeof parseFingerprintTemplate> }) => {
    if (processingRef.current) return;
    if (parsedFingerprintDirectory.length === 0) {
      setErrorMessage(
        'Belum ada siswa yang memiliki data biometrik fingerprint terdaftar. Silakan daftarkan di menu Data Siswa terlebih dahulu.'
      );
      return;
    }

    setProcessing(true);
    setErrorMessage('');
    setFpStatusInfo('');

    try {
      const challengeResp = await apiFetch<{ challengeId: string; challenge: string }>(
        '/api/biometric/challenge',
        { method: 'POST', body: JSON.stringify({}) }
      );

      if (targetStudent && targetStudent.meta?.mode !== 'webauthn') {
        // Student enrolled via USB reader or school fingerprint device
        setProcessing(false);
        await submitScanToServer({
          code: targetStudent.NISN,
          fingerprintId: targetStudent.Fingerprint_ID || undefined,
          challengeId: challengeResp.challengeId,
          scanMethod: 'fingerprint',
        });
        setFpStatusInfo(
          `Sidik jari ${targetStudent.Nama} (${targetStudent.meta?.fingerLabel || 'Sensor Sekolah'}) terverifikasi.`
        );
        return;
      }

      const webAuthnIds = targetStudent
        ? [targetStudent.Fingerprint_ID]
        : parsedFingerprintDirectory
            .filter((item) => item.meta?.mode === 'webauthn' && item.Fingerprint_ID)
            .map((item) => item.Fingerprint_ID);

      if (webAuthnIds.length === 0) {
        setProcessing(false);
        setFpStatusInfo(
          'Siswa terdaftar menggunakan Scanner USB / Sensor Sekolah. Tempelkan jari pada USB reader atau pilih siswa pada daftar di bawah.'
        );
        return;
      }

      const outcome = await verifyStudentFingerprintWebAuthn({
        challengeBase64: challengeResp.challenge,
        allowCredentialIds: webAuthnIds,
      });

      setProcessing(false);

      if (!outcome.ok) {
        if (outcome.reason === 'iframe-blocked' || outcome.reason === 'unsupported') {
          setFpStatusInfo(outcome.message);
          if (targetStudent) {
            await submitScanToServer({
              code: targetStudent.NISN,
              fingerprintId: targetStudent.Fingerprint_ID || undefined,
              challengeId: challengeResp.challengeId,
              scanMethod: 'fingerprint',
            });
            return;
          }
        } else {
          playBeep('error');
          setErrorMessage(outcome.message);
        }
        return;
      }

      const matched = parsedFingerprintDirectory.find(
        (s) => s.Fingerprint_ID === outcome.fingerprintId
      );
      if (!matched) {
        playBeep('error');
        setErrorMessage('Sidik jari terbaca sensor, namun belum terdaftar pada data siswa.');
        return;
      }

      await submitScanToServer({
        code: matched.NISN,
        fingerprintId: matched.Fingerprint_ID,
        challengeId: challengeResp.challengeId,
        scanMethod: 'fingerprint',
      });
      setFpStatusInfo(`Sidik jari ${matched.Nama} (${matched.Kelas}) cocok via sensor perangkat.`);
    } catch (err) {
      setProcessing(false);
      playBeep('error');
      setErrorMessage(err instanceof Error ? err.message : 'Gagal memproses pemindaian fingerprint.');
    }
  };

  // USB / HID Fingerprint Reader lookup (scans Fingerprint_ID or raw hardware token)
  const handleUsbReaderSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = usbReaderInput.trim();
    if (!raw || processingRef.current) return;

    const cleanNisnToken = raw.split('|')[0].replace(/^STAR:/i, '').trim();
    const normNisnToken = formatNisn(cleanNisnToken);

    // 1. Direct Fingerprint_ID or NISN match
    const directMatch = parsedFingerprintDirectory.find(
      (s) =>
        s.Fingerprint_ID.trim().toLowerCase() === raw.toLowerCase() ||
        s.NISN === cleanNisnToken ||
        (normNisnToken && s.NISN === normNisnToken)
    );
    if (directMatch) {
      await submitScanToServer({
        code: directMatch.NISN,
        fingerprintId: directMatch.Fingerprint_ID || undefined,
        scanMethod: 'fingerprint',
      });
      setUsbReaderInput('');
      return;
    }

    // 2. Compute deterministic USB token against enrolled USB-mode students
    for (const student of parsedFingerprintDirectory) {
      const candidateToken = await computeUsbSensorToken(student.NISN, raw);
      if (student.Fingerprint_ID === candidateToken) {
        await submitScanToServer({
          code: student.NISN,
          fingerprintId: student.Fingerprint_ID,
          scanMethod: 'fingerprint',
        });
        setUsbReaderInput('');
        return;
      }
    }

    playBeep('error');
    setErrorMessage(
      `Kode fingerprint "${raw}" tidak cocok dengan siswa terdaftar mana pun. Pastikan siswa sudah enroll sidik jari.`
    );
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualInput.trim()) return;
    await submitScanToServer({ code: manualInput.trim(), scanMethod: 'barcode' });
    setManualInput('');
  };

  const handleSaveScanReason = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!scanResult || !reasonDraft.trim()) return;
    setSavingReason(true);
    setReasonFeedback('');
    try {
      const res = await apiFetch<{ presensi: SheetPresensi; message: string }>(
        `/api/presensi/${encodeURIComponent(scanResult.id)}/alasan-terlambat`,
        {
          method: 'PUT',
          body: JSON.stringify({ alasanTerlambat: reasonDraft.trim() }),
        }
      );
      const savedReason = res.presensi.Alasan_Terlambat || reasonDraft.trim();
      setScanResult((prev) => (prev ? { ...prev, alasanTerlambat: savedReason } : prev));
      setSessionLogs((prev) =>
        prev.map((log) => (log.id === scanResult.id ? { ...log, alasanTerlambat: savedReason } : log))
      );
      setReasonFeedback('Alasan keterlambatan tersimpan.');
    } catch (err) {
      setReasonFeedback(err instanceof Error ? err.message : 'Gagal menyimpan alasan keterlambatan.');
    } finally {
      setSavingReason(false);
    }
  };

  const officerName = guru?.Nama_Guru || user?.Nama_Lengkap || user?.Username || 'Petugas';
  const officerRole = user?.Role || 'Petugas';

  const hadirCount = sessionLogs.filter((s) => s.status === 'Hadir').length;
  const terlambatCount = sessionLogs.filter((s) => s.status === 'Terlambat').length;

  const filteredLogs = sessionLogs.filter((log) => {
    if (!filterQuery) return true;
    const q = filterQuery.toLowerCase();
    return (
      log.nama.toLowerCase().includes(q) ||
      log.nisn.toLowerCase().includes(q) ||
      log.kelas.toLowerCase().includes(q)
    );
  });

  const logsTotalPages = Math.max(1, Math.ceil(filteredLogs.length / logsPageSize));
  const safeLogsPage = Math.min(logsPage, logsTotalPages);
  const paginatedLogs = filteredLogs.slice(
    (safeLogsPage - 1) * logsPageSize,
    safeLogsPage * logsPageSize
  );

  return (
    <div className="space-y-6">
      {/* Officer Header Card */}
      <div className="rounded-3xl border border-[#1E3A8A]/20 dark:border-[#D4AF37]/30 bg-gradient-to-br from-[#11295B] via-[#1E3A8A] to-[#0A192F] p-5 sm:p-7 text-white shadow-xl relative overflow-hidden">
        <div className="absolute right-0 top-0 translate-x-10 -translate-y-10 w-64 h-64 bg-[#D4AF37]/10 rounded-full blur-3xl pointer-events-none" />

        <div className="flex flex-wrap items-center justify-between gap-4 relative z-10">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-[11px] font-bold text-[#FCD34D] backdrop-blur-xs">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Petugas Presensi Area Sekolah</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight">
              Scan Barcode &amp; Fingerprint Siswa (Area Sekolah)
            </h2>
            <p className="text-xs text-blue-200">
              Petugas Berjaga: <strong className="text-white">{officerName}</strong> ({officerRole})
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div className="rounded-2xl bg-white/10 px-4 py-2.5 backdrop-blur-xs text-right">
              <p className="text-[10px] text-blue-200 uppercase tracking-wider font-semibold">
                Jam Digital
              </p>
              <p className="text-xl font-mono font-extrabold text-[#FCD34D] tabular-nums">
                {currentTime || '--:--:--'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSoundEnabled((prev) => !prev)}
              title={soundEnabled ? 'Matikan Suara Beep' : 'Aktifkan Suara Beep'}
              className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/10 text-white hover:bg-white/20 transition backdrop-blur-xs"
            >
              {soundEnabled ? <Volume2 className="h-5 w-5 text-emerald-300" /> : <VolumeX className="h-5 w-5 text-slate-300" />}
            </button>
          </div>
        </div>

        {/* Mode Selector & Officer GPS */}
        <div className="mt-4 pt-4 border-t border-white/15 flex flex-wrap items-center justify-between gap-3 relative z-10">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-blue-200">Mode Presensi:</span>
            <div className="inline-flex rounded-xl bg-black/25 p-1">
              <button
                type="button"
                onClick={() => setScanMode('masuk')}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  scanMode === 'masuk'
                    ? 'bg-[#D4AF37] text-[#11295B] shadow-sm'
                    : 'text-white/80 hover:text-white'
                }`}
              >
                Absen Masuk (Pagi)
              </button>
              <button
                type="button"
                onClick={() => setScanMode('pulang')}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  scanMode === 'pulang'
                    ? 'bg-[#D4AF37] text-[#11295B] shadow-sm'
                    : 'text-white/80 hover:text-white'
                }`}
              >
                Absen Pulang (Sore)
              </button>
            </div>
          </div>

          <button
            type="button"
            disabled={gpsBusy}
            onClick={refreshOfficerGps}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 hover:bg-white/20 px-3 py-1.5 text-[11px] font-semibold text-blue-100 transition"
          >
            <LocateFixed className={`h-3.5 w-3.5 ${officerCoords ? 'text-emerald-300' : 'text-amber-300'}`} />
            <span>
              {gpsBusy
                ? 'Memperbarui GPS...'
                : officerCoords
                ? `GPS Petugas: ${officerCoords.lat.toFixed(5)}, ${officerCoords.lng.toFixed(5)}`
                : 'Aktifkan GPS Petugas'}
            </span>
          </button>
        </div>
      </div>

      {/* Main Scanner Section */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Camera Barcode or Fingerprint Scanner */}
        <div className="lg:col-span-7 space-y-4">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setErrorMessage('');
                setScannerTab('barcode');
              }}
              className={`inline-flex flex-1 items-center justify-center gap-2 rounded-2xl border px-4 py-3 text-xs font-bold transition ${
                scannerTab === 'barcode'
                  ? 'border-[#1E3A8A] bg-[#1E3A8A] text-white dark:border-[#D4AF37] dark:bg-[#D4AF37] dark:text-[#11295B] shadow-sm'
                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <QrCode className="h-4 w-4" />
              <span>Scan Barcode Siswa</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setErrorMessage('');
                setScannerTab('fingerprint');
              }}
              className={`inline-flex flex-1 items-center justify-center gap-2 rounded-2xl border px-4 py-3 text-xs font-bold transition ${
                scannerTab === 'fingerprint'
                  ? 'border-[#1E3A8A] bg-[#1E3A8A] text-white dark:border-[#D4AF37] dark:bg-[#D4AF37] dark:text-[#11295B] shadow-sm'
                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <Fingerprint className="h-4 w-4" />
              <span>Scan Fingerprint Siswa ({parsedFingerprintDirectory.length})</span>
            </button>
          </div>

          {scannerTab === 'barcode' ? (
            <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Camera className="h-4 w-4 text-[#1E3A8A] dark:text-[#D4AF37]" />
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Kamera Pemindai Barcode
                  </h3>
                </div>
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs">
                    <span
                      className={`h-2.5 w-2.5 rounded-full ${
                        cameraActive ? 'bg-emerald-500 animate-pulse' : 'bg-rose-500'
                      }`}
                    />
                    <span className="text-slate-600 dark:text-slate-300">
                      {cameraActive ? 'Kamera Siap' : 'Kamera Mati'}
                    </span>
                  </span>
                  {cameraActive ? (
                    <button
                      type="button"
                      onClick={() => void stopBarcodeCamera()}
                      className="inline-flex items-center gap-1 rounded-xl border border-rose-300 dark:border-rose-800 px-2.5 py-1 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                    >
                      Matikan
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void startBarcodeCamera()}
                      className="inline-flex items-center gap-1 rounded-xl bg-[#1E3A8A] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#172e6e]"
                    >
                      <RefreshCw className="h-3 w-3" /> Nyalakan
                    </button>
                  )}
                </div>
              </div>

              <div className="relative overflow-hidden rounded-2xl border-2 border-dashed border-[#1E3A8A]/30 dark:border-[#D4AF37]/30 bg-slate-950 min-h-[300px] flex items-center justify-center">
                <div id="gate-officer-qr-reader" className="w-full h-full" />
                {processing && (
                  <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-slate-950/70 backdrop-blur-xs text-white p-4 text-center">
                    <Clock className="h-10 w-10 animate-spin text-[#D4AF37] mb-2" />
                    <p className="text-sm font-bold">Merekam Presensi, Lokasi &amp; Mengirim WA Orang Tua...</p>
                  </div>
                )}
              </div>

              <p className="text-center text-[11px] text-slate-500 dark:text-slate-400">
                Arahkan kamera ke <strong>Barcode di layar HP siswa</strong> (lokasi otomatis terbaca dari barcode) atau kartu pelajar siswa.
              </p>

              {/* Manual NISN Fallback Input */}
              <form onSubmit={handleManualSubmit} className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                <div className="flex items-center gap-2">
                  <Keyboard className="h-4 w-4 text-slate-400" />
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                    Input Manual (Jika Siswa Lupa / Layar Terkendala)
                  </span>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={manualInput}
                    onChange={(e) => setManualInput(e.target.value)}
                    placeholder="Ketik NISN Siswa (contoh: 0071234501)..."
                    className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-xs text-slate-900 dark:text-white font-mono placeholder:font-sans"
                  />
                  <button
                    type="submit"
                    disabled={processing || !manualInput.trim()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#1E3A8A] dark:bg-[#D4AF37] px-4 py-2.5 text-xs font-bold text-white dark:text-[#11295B] hover:opacity-95 disabled:opacity-50 transition"
                  >
                    <ArrowRight className="h-4 w-4" />
                    <span>Presensi</span>
                  </button>
                </div>
                {scanMode === 'masuk' && (
                  <input
                    type="text"
                    value={preFillAlasanTerlambat}
                    onChange={(e) => setPreFillAlasanTerlambat(e.target.value)}
                    placeholder="Alasan keterlambatan (opsional, diisi jika siswa datang terlambat)..."
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-xs text-slate-900 dark:text-white"
                  />
                )}
              </form>
            </div>
          ) : (
            <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Fingerprint className="h-5 w-5 text-[#1E3A8A] dark:text-[#D4AF37]" />
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      Pemindai Sidik Jari Siswa (Petugas)
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Mencocokkan sidik jari dengan {parsedFingerprintDirectory.length} siswa terdaftar biometrik.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void loadDirectoryAndTodayLogs()}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Muat Ulang Data</span>
                </button>
              </div>

              {/* Sensor Visual Box & WebAuthn Trigger */}
              <div className="rounded-2xl border-2 border-dashed border-[#1E3A8A]/30 dark:border-[#D4AF37]/40 bg-gradient-to-b from-slate-50 to-white dark:from-slate-950/80 dark:to-slate-900 p-6 text-center space-y-3">
                <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-[#1E3A8A]/10 dark:bg-[#D4AF37]/15 text-[#1E3A8A] dark:text-[#D4AF37]">
                  {processing ? (
                    <Loader2 className="h-10 w-10 animate-spin" />
                  ) : (
                    <Fingerprint className="h-10 w-10" />
                  )}
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-bold text-slate-900 dark:text-white">
                    {processing
                      ? 'Memverifikasi Sidik Jari & Mencatat Lokasi...'
                      : 'Tempelkan Jari Siswa ke Sensor Fingerprint'}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                    {platformSensorReady === true
                      ? 'Sensor biometrik perangkat (Touch ID / Windows Hello / Android Biometric) terdeteksi siap.'
                      : 'Gunakan sensor WebAuthn perangkat, scanner USB fingerprint sekolah, atau verifikasi siswa terdaftar di bawah.'}
                  </p>
                </div>

                <button
                  type="button"
                  disabled={processing || parsedFingerprintDirectory.length === 0}
                  onClick={() => void handleScanFingerprintWebAuthn()}
                  className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-5 py-2.5 text-xs sm:text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50 transition shadow-sm"
                >
                  <Fingerprint className="h-4 w-4" />
                  <span>{processing ? 'Memproses...' : 'Scan Sidik Jari (Sensor Perangkat)'}</span>
                </button>

                {fpStatusInfo && (
                  <p className="text-[11px] font-medium text-[#1E3A8A] dark:text-[#D4AF37] bg-blue-50/80 dark:bg-blue-950/40 rounded-xl px-3 py-2">
                    {fpStatusInfo}
                  </p>
                )}
              </div>

              {scanMode === 'masuk' && (
                <input
                  type="text"
                  value={preFillAlasanTerlambat}
                  onChange={(e) => setPreFillAlasanTerlambat(e.target.value)}
                  placeholder="Alasan keterlambatan (opsional, diisi sebelum scan jika siswa terlambat)..."
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-xs text-slate-900 dark:text-white"
                />
              )}

              {/* USB / External Fingerprint Reader Input */}
              <form
                onSubmit={handleUsbReaderSubmit}
                className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2"
              >
                <div className="flex items-center gap-2">
                  <Usb className="h-4 w-4 text-[#1E3A8A] dark:text-[#D4AF37]" />
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                    Scanner Fingerprint USB / Input ID Sidik Jari
                  </span>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={usbReaderInput}
                    onChange={(e) => setUsbReaderInput(e.target.value)}
                    placeholder="Tempel jari di USB reader atau ketik Fingerprint_ID..."
                    className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-xs text-slate-900 dark:text-white font-mono placeholder:font-sans"
                  />
                  <button
                    type="submit"
                    disabled={processing || !usbReaderInput.trim()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#1E3A8A] dark:bg-[#D4AF37] px-4 py-2.5 text-xs font-bold text-white dark:text-[#11295B] hover:opacity-95 disabled:opacity-50 transition"
                  >
                    <ArrowRight className="h-4 w-4" />
                    <span>Verifikasi</span>
                  </button>
                </div>
              </form>

              {/* Quick Enrolled Fingerprint Directory */}
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                    Daftar Siswa Terdaftar Fingerprint ({filteredFingerprintDirectory.length})
                  </span>
                  <div className="relative min-w-[190px]">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                    <input
                      type="text"
                      value={fpSearchQuery}
                      onChange={(e) => setFpSearchQuery(e.target.value)}
                      placeholder="Cari nama / NISN / kelas..."
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pl-8 pr-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                </div>

                {filteredFingerprintDirectory.length > 0 ? (
                  <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 rounded-2xl border border-slate-200 dark:border-slate-800">
                    {filteredFingerprintDirectory.map((item) => (
                      <div
                        key={item.NISN}
                        className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs hover:bg-slate-50 dark:hover:bg-slate-800/50"
                      >
                        <div className="min-w-0">
                          <p className="font-bold text-slate-900 dark:text-white truncate">{item.Nama}</p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
                            {item.NISN} · {item.Kelas} · {item.meta?.fingerLabel || 'Sidik Jari'}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={processing}
                          onClick={() => void handleScanFingerprintWebAuthn(item)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700 disabled:opacity-50 whitespace-nowrap"
                        >
                          <Fingerprint className="h-3.5 w-3.5" />
                          <span>Scan Sidik Jari</span>
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-4 text-center text-xs text-slate-500 dark:text-slate-400">
                    {parsedFingerprintDirectory.length === 0
                      ? 'Belum ada siswa yang mendaftarkan sidik jari. Admin dapat mendaftarkan fingerprint siswa di menu Data Siswa.'
                      : 'Tidak ada siswa terdaftar fingerprint yang cocok dengan pencarian.'}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right: Last Scan Result & Status Flash */}
        <div className="lg:col-span-5 space-y-4">
          {errorMessage && (
            <div className="rounded-2xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 p-4 text-xs font-medium text-rose-700 dark:text-rose-200 flex items-start gap-2.5">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600" />
              <div>
                <p className="font-bold">Scan Ditolak</p>
                <p className="mt-0.5">{errorMessage}</p>
              </div>
            </div>
          )}

          {scanResult ? (
            <div
              className={`rounded-3xl border p-5 sm:p-6 shadow-md transition-all ${
                scanResult.alreadyRecorded
                  ? 'border-amber-300 dark:border-amber-700 bg-amber-50/90 dark:bg-amber-950/40 text-amber-900 dark:text-amber-100'
                  : scanResult.status === 'Terlambat'
                    ? 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-100'
                    : 'border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-100'
              }`}
            >
              <div className="flex items-center justify-between pb-3 border-b border-black/10 dark:border-white/10">
                <div className="flex items-center gap-2">
                  <CheckCircle2
                    className={`h-5 w-5 ${
                      scanResult.alreadyRecorded
                        ? 'text-amber-600 dark:text-amber-400'
                        : scanResult.status === 'Terlambat'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  />
                  <span className="text-xs font-bold uppercase tracking-wider">
                    {scanResult.alreadyRecorded
                      ? 'Sudah Presensi Sebelumnya'
                      : scanResult.mode === 'pulang'
                        ? 'Presensi Pulang Dicatat'
                        : 'Presensi Masuk Dicatat'}
                  </span>
                </div>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-extrabold ${
                    scanResult.status === 'Hadir'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-amber-500 text-slate-950'
                  }`}
                >
                  {scanResult.status}
                </span>
              </div>

              <div className="pt-4 space-y-2.5">
                <div>
                  <h4 className="text-xl font-extrabold">{scanResult.nama}</h4>
                  <p className="text-xs font-mono opacity-80 tabular-nums">
                    NISN: {scanResult.nisn} · Kelas {scanResult.kelas}
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs pt-1">
                  <div className="rounded-xl bg-white/60 dark:bg-black/20 p-2.5">
                    <p className="text-[10px] opacity-75">
                      {scanResult.mode === 'pulang' ? 'Waktu Pulang' : 'Waktu Masuk'}
                    </p>
                    <p className="text-base font-mono font-bold tabular-nums">
                      {scanResult.jam} WIB
                    </p>
                  </div>
                  <div className="rounded-xl bg-white/60 dark:bg-black/20 p-2.5">
                    <p className="text-[10px] opacity-75">Lokasi &amp; Jarak</p>
                    <p className="text-xs font-semibold flex items-center gap-1 mt-0.5">
                      <MapPin className="h-3 w-3 shrink-0 text-[#1E3A8A] dark:text-[#D4AF37]" />
                      <span className="truncate">
                        {scanResult.locationSource || 'Area Sekolah'} ({scanResult.jarakMeter ?? 0}m)
                      </span>
                    </p>
                  </div>
                </div>

                <div className="rounded-xl bg-white/60 dark:bg-black/20 p-2.5 text-xs flex items-center justify-between">
                  <span className="opacity-75">Notifikasi Orang Tua</span>
                  <span className="font-semibold flex items-center gap-1">
                    <Bell className="h-3 w-3 text-[#1E3A8A] dark:text-[#D4AF37]" />
                    <span>{scanResult.waStatus || 'Terkirim via WA'}</span>
                  </span>
                </div>

                <p className="text-[11px] opacity-80 pt-1">
                  Dicatat oleh Petugas: <strong>{officerName}</strong> ({officerRole}) via{' '}
                  <strong>{scanResult.scanMethod === 'fingerprint' ? 'Scan Fingerprint' : 'Scan Barcode'}</strong>
                </p>

                {scanResult.status === 'Terlambat' && (
                  <form
                    onSubmit={handleSaveScanReason}
                    className="mt-3 pt-3 border-t border-amber-300/60 dark:border-amber-700/60 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-bold text-amber-950 dark:text-amber-200">
                        Alasan Keterlambatan Siswa
                      </label>
                      {scanResult.alasanTerlambat && (
                        <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                          Tercatat
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {LATE_REASON_PRESETS.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setReasonDraft(preset)}
                          className={`rounded-lg border px-2 py-1 text-[11px] font-semibold transition ${
                            reasonDraft === preset
                              ? 'border-[#1E3A8A] bg-[#1E3A8A] text-white dark:border-[#D4AF37] dark:bg-[#D4AF37] dark:text-[#11295B]'
                              : 'border-amber-300 dark:border-amber-700 bg-white/80 dark:bg-slate-900/70 text-amber-900 dark:text-amber-200 hover:bg-white'
                          }`}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={reasonDraft}
                        onChange={(e) => setReasonDraft(e.target.value)}
                        placeholder="Tuliskan alasan siswa datang terlambat..."
                        className="flex-1 rounded-xl border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
                      />
                      <button
                        type="submit"
                        disabled={savingReason || !reasonDraft.trim()}
                        className="rounded-xl bg-[#1E3A8A] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#172e6e] disabled:opacity-50 whitespace-nowrap"
                      >
                        {savingReason ? 'Menyimpan...' : 'Simpan Alasan'}
                      </button>
                    </div>
                    {reasonFeedback && (
                      <p className="text-[11px] font-semibold text-slate-800 dark:text-amber-100">
                        {reasonFeedback}
                      </p>
                    )}
                  </form>
                )}
              </div>
            </div>
          ) : (
            <div className="rounded-3xl border border-dashed border-slate-300 dark:border-slate-800 bg-white/50 dark:bg-slate-900/50 p-8 text-center text-slate-400 space-y-2">
              {scannerTab === 'fingerprint' ? (
                <Fingerprint className="mx-auto h-12 w-12 opacity-40 text-[#1E3A8A] dark:text-[#D4AF37]" />
              ) : (
                <QrCode className="mx-auto h-12 w-12 opacity-40 text-[#1E3A8A] dark:text-[#D4AF37]" />
              )}
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                {scannerTab === 'fingerprint' ? 'Menunggu Scan Fingerprint Siswa' : 'Menunggu Scan Barcode Siswa'}
              </p>
              <p className="text-xs text-slate-500 max-w-xs mx-auto">
                {scannerTab === 'fingerprint'
                  ? 'Tempelkan jari siswa pada sensor WebAuthn/USB reader atau pilih siswa terdaftar.'
                  : 'Dekatkan barcode siswa ke kamera atau masukkan NISN siswa secara manual.'}
              </p>
            </div>
          )}

          {/* Officer Session Stats */}
          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 text-center">
              <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">Tercatat Hari Ini</p>
              <p className="text-2xl font-extrabold text-[#1E3A8A] dark:text-[#D4AF37] tabular-nums mt-0.5">
                {sessionLogs.length}
              </p>
            </div>
            <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/20 p-3.5 text-center">
              <p className="text-[11px] text-emerald-700 dark:text-emerald-300 font-medium">Hadir</p>
              <p className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums mt-0.5">
                {hadirCount}
              </p>
            </div>
            <div className="rounded-2xl border border-amber-200 dark:border-amber-800 bg-amber-50/50 dark:bg-amber-950/20 p-3.5 text-center">
              <p className="text-[11px] text-amber-700 dark:text-amber-300 font-medium">Terlambat</p>
              <p className="text-2xl font-extrabold text-amber-600 dark:text-amber-400 tabular-nums mt-0.5">
                {terlambatCount}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Session Logs Table */}
      <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3.5 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Riwayat Siswa yang Discan Hari Ini ({sessionLogs.length})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Presensi &amp; lokasi otomatis sinkron ke Spreadsheet dan terkirim ke WhatsApp Orang Tua
            </p>
          </div>
          <div className="relative min-w-[220px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={filterQuery}
              onChange={(e) => setFilterQuery(e.target.value)}
              placeholder="Cari nama, kelas, NISN..."
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-white"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300">
              <tr>
                <th className="px-3.5 py-2.5 font-semibold">NISN</th>
                <th className="px-3.5 py-2.5 font-semibold">Nama Siswa</th>
                <th className="px-3.5 py-2.5 font-semibold">Kelas</th>
                <th className="px-3.5 py-2.5 font-semibold">Masuk / Pulang</th>
                <th className="px-3.5 py-2.5 font-semibold">Jarak Lokasi</th>
                <th className="px-3.5 py-2.5 font-semibold">Status</th>
                <th className="px-3.5 py-2.5 font-semibold">WhatsApp Ortu</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {paginatedLogs.map((log) => (
                <tr key={log.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="px-3.5 py-2.5 font-mono text-slate-600 dark:text-slate-400">
                    {log.nisn}
                  </td>
                  <td className="px-3.5 py-2.5 font-bold text-slate-900 dark:text-white">
                    {log.nama}
                  </td>
                  <td className="px-3.5 py-2.5 text-slate-700 dark:text-slate-300 whitespace-nowrap">
                    {log.kelas}
                  </td>
                  <td className="px-3.5 py-2.5 font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                    {log.jamMasuk || log.jam} WIB
                    {log.jamPulang ? ` / ${log.jamPulang} WIB` : ''}
                  </td>
                  <td className="px-3.5 py-2.5 font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                    {log.jarakMeter ?? 0} m
                  </td>
                  <td className="px-3.5 py-2.5">
                    <div className="flex flex-col items-start gap-1">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          log.status === 'Hadir'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                        }`}
                      >
                        {log.status}
                      </span>
                      {log.status === 'Terlambat' && (
                        <button
                          type="button"
                          onClick={() => {
                            setScanResult(log);
                            setReasonDraft(log.alasanTerlambat || '');
                            setReasonFeedback('');
                          }}
                          className="text-left text-[11px] font-medium text-amber-800 dark:text-amber-300 hover:underline max-w-[190px] truncate"
                          title={log.alasanTerlambat || 'Klik untuk isi alasan keterlambatan'}
                        >
                          {log.alasanTerlambat ? `Alasan: ${log.alasanTerlambat}` : '+ Isi alasan terlambat'}
                        </button>
                      )}
                    </div>
                  </td>
                  <td className="px-3.5 py-2.5 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                    <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold">
                      <CheckCircle2 className="h-3 w-3" />
                      <span>{log.waStatus || 'Terkirim'}</span>
                    </span>
                  </td>
                </tr>
              ))}
              {filteredLogs.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-400">
                    {sessionLogs.length === 0
                      ? 'Belum ada siswa yang discan hari ini. Mulai scan barcode atau fingerprint siswa.'
                      : 'Tidak ada data siswa yang cocok dengan kata kunci pencarian.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <TablePagination
          currentPage={safeLogsPage}
          totalPages={logsTotalPages}
          pageSize={logsPageSize}
          totalItems={filteredLogs.length}
          onPageChange={setLogsPage}
          onPageSizeChange={setLogsPageSize}
        />
      </div>
    </div>
  );
};
