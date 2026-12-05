import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Bell,
  Camera,
  CheckCircle2,
  Clock,
  Keyboard,
  QrCode,
  RefreshCw,
  Search,
  ShieldCheck,
  UserCheck,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Html5Qrcode } from 'html5-qrcode';
import { useAuth } from '../../context/AuthContext';
import type { AttendanceStatus, SheetPresensi, SheetSiswa } from '../../types/star';

interface GateOfficerScannerProps {
  onNavigate?: (tabId: string) => void;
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
  waStatus?: string;
  alreadyRecorded?: boolean;
}

export const GateOfficerScanner: React.FC<GateOfficerScannerProps> = () => {
  const { apiFetch, user, guru } = useAuth();
  const [scanMode, setScanMode] = useState<'masuk' | 'pulang'>('masuk');
  const [scanResult, setScanResult] = useState<ScanResultItem | null>(null);
  const [sessionLogs, setSessionLogs] = useState<ScanResultItem[]>([]);
  const [manualInput, setManualInput] = useState('');
  const [processing, setProcessing] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [cameraActive, setCameraActive] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [currentTime, setCurrentTime] = useState('');
  const [filterQuery, setFilterQuery] = useState('');

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const lastScannedCodeRef = useRef<{ code: string; time: number }>({ code: '', time: 0 });
  const processingRef = useRef(false);
  const scanModeRef = useRef<'masuk' | 'pulang'>(scanMode);

  useEffect(() => {
    scanModeRef.current = scanMode;
  }, [scanMode]);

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

  // Load today's scanned school-area records so navigating tabs doesn't clear the log
  useEffect(() => {
    const today = new Date().toISOString().slice(0, 10);
    let active = true;
    void apiFetch<SheetPresensi[]>(`/api/presensi?tanggal=${today}`)
      .then((rows) => {
        if (!active) return;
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
            waStatus: 'Tercatat',
          }));
        setSessionLogs(dailyRows);
      })
      .catch(() => {
        // ignore initial load error
      });
    return () => {
      active = false;
    };
  }, [apiFetch]);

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
          osc.frequency.setValueAtTime(880, ctx.currentTime); // A5
          osc.frequency.setValueAtTime(1174.66, ctx.currentTime + 0.08); // D6
          gain.gain.setValueAtTime(0.3, ctx.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.25);
          osc.start();
          osc.stop(ctx.currentTime + 0.25);
        } else if (type === 'warn') {
          osc.frequency.setValueAtTime(587.33, ctx.currentTime); // D5
          osc.frequency.setValueAtTime(440, ctx.currentTime + 0.1); // A4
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

  const processBarcode = useCallback(
    async (code: string) => {
      const trimmed = code.trim();
      if (!trimmed || processingRef.current) return;

      const activeMode = scanModeRef.current;

      // Debounce duplicate scans within 3 seconds
      const now = Date.now();
      if (
        lastScannedCodeRef.current.code === `${activeMode}:${trimmed}` &&
        now - lastScannedCodeRef.current.time < 3000
      ) {
        return;
      }
      lastScannedCodeRef.current = { code: `${activeMode}:${trimmed}`, time: now };

      processingRef.current = true;
      setProcessing(true);
      setErrorMessage('');

      try {
        const resp = await apiFetch<{
          presensi: SheetPresensi;
          siswa: SheetSiswa;
          alreadyRecorded?: boolean;
          waLog?: { Status: string } | null;
          message: string;
        }>('/api/presensi/scan-gerbang', {
          method: 'POST',
          body: JSON.stringify({ barcodeOrNisn: trimmed, mode: activeMode }),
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
          waStatus: resp.waLog?.Status,
          alreadyRecorded: resp.alreadyRecorded,
        };

        setScanResult(item);
        if (resp.alreadyRecorded) {
          playBeep('warn');
        } else {
          playBeep('success');
          setSessionLogs((prev) => [item, ...prev.filter((p) => p.nisn !== item.nisn)]);
        }
      } catch (err) {
        playBeep('error');
        setErrorMessage(err instanceof Error ? err.message : 'Gagal memproses barcode siswa.');
      } finally {
        processingRef.current = false;
        setProcessing(false);
      }
    },
    [apiFetch, playBeep]
  );

  const processBarcodeRef = useRef(processBarcode);
  useEffect(() => {
    processBarcodeRef.current = processBarcode;
  }, [processBarcode]);

  // Initialize Camera Scanner cleanly (stable ref prevents restarting camera mid-scan or mode switch)
  const stopCamera = useCallback(async () => {
    try {
      if (scannerRef.current && scannerRef.current.isScanning) {
        await scannerRef.current.stop();
      }
    } catch {
      // ignore
    } finally {
      setCameraActive(false);
    }
  }, []);

  const startCamera = useCallback(async () => {
    try {
      setErrorMessage('');
      const scannerId = 'gate-officer-qr-reader';
      const el = document.getElementById(scannerId);
      if (!el) return;

      if (!scannerRef.current) {
        scannerRef.current = new Html5Qrcode(scannerId);
      }

      if (scannerRef.current.isScanning) {
        setCameraActive(true);
        return;
      }

      const cameras = await Html5Qrcode.getCameras();
      if (!cameras || cameras.length === 0) {
        setErrorMessage('Tidak ada kamera yang terdeteksi pada perangkat.');
        return;
      }

      // Prefer back camera if available
      const backCam = cameras.find(
        (c) =>
          c.label.toLowerCase().includes('back') ||
          c.label.toLowerCase().includes('rear') ||
          c.label.toLowerCase().includes('belakang')
      );
      const cameraId = backCam ? backCam.id : cameras[0].id;

      await scannerRef.current.start(
        cameraId,
        {
          fps: 15,
          qrbox: { width: 260, height: 260 },
          aspectRatio: 1.0,
        },
        (decodedText) => {
          void processBarcodeRef.current(decodedText);
        },
        () => {
          // Frame scan error (normal during camera stream)
        }
      );
      setCameraActive(true);
    } catch (err) {
      setCameraActive(false);
      setErrorMessage(
        err instanceof Error
          ? `Gagal mengakses kamera: ${err.message}`
          : 'Gagal membuka kamera perangkat.'
      );
    }
  }, []);

  useEffect(() => {
    void startCamera();
    return () => {
      void stopCamera();
    };
  }, [startCamera, stopCamera]);

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualInput.trim()) return;
    await processBarcode(manualInput.trim());
    setManualInput('');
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
              Scan Barcode / QR Siswa (Area Sekolah)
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

        {/* Mode Selector for Officer (WKS / Walas / Guru) */}
        <div className="mt-4 pt-4 border-t border-white/15 flex flex-wrap items-center justify-between gap-3 relative z-10">
          <div className="flex items-center gap-2">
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
          <p className="text-[11px] text-blue-200">
            {scanMode === 'masuk'
              ? 'Mencatat jam masuk di area sekolah & kirim WA Hadir/Terlambat'
              : 'Mencatat jam kepulangan siswa & kirim WA Pulang'}
          </p>
        </div>
      </div>

      {/* Main Scanner Section */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Camera & Scanner Viewport */}
        <div className="lg:col-span-7 space-y-4">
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
                    onClick={() => void stopCamera()}
                    className="inline-flex items-center gap-1 rounded-xl border border-rose-300 dark:border-rose-800 px-2.5 py-1 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                  >
                    Matikan
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void startCamera()}
                    className="inline-flex items-center gap-1 rounded-xl bg-[#1E3A8A] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#172e6e]"
                  >
                    <RefreshCw className="h-3 w-3" /> Nyalakan
                  </button>
                )}
              </div>
            </div>

            {/* Scanner Container */}
            <div className="relative overflow-hidden rounded-2xl border-2 border-dashed border-[#1E3A8A]/30 dark:border-[#D4AF37]/30 bg-slate-950 min-h-[300px] flex items-center justify-center">
              <div id="gate-officer-qr-reader" className="w-full h-full" />
              {processing && (
                <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-slate-950/70 backdrop-blur-xs text-white p-4 text-center">
                  <Clock className="h-10 w-10 animate-spin text-[#D4AF37] mb-2" />
                  <p className="text-sm font-bold">Merekam Presensi &amp; Mengirim WA Orang Tua...</p>
                </div>
              )}
            </div>

            <p className="text-center text-[11px] text-slate-500 dark:text-slate-400">
              Arahkan kamera ke <strong>QR Code / Barcode Kartu Siswa</strong> atau layar HP siswa yang sudah tiba di area sekolah.
            </p>

            {/* Manual NISN Fallback Input */}
            <form onSubmit={handleManualSubmit} className="pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2 mb-2">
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
            </form>
          </div>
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
                    <p className="text-[10px] opacity-75">Notifikasi Orang Tua</p>
                    <p className="text-xs font-semibold flex items-center gap-1 mt-0.5">
                      <Bell className="h-3 w-3 text-[#1E3A8A] dark:text-[#D4AF37]" />
                      <span>{scanResult.waStatus || 'Terkirim via WA'}</span>
                    </p>
                  </div>
                </div>

                <p className="text-[11px] opacity-80 pt-1">
                  Dicatat oleh Petugas Sekolah: <strong>{officerName}</strong> ({officerRole})
                </p>
              </div>
            </div>
          ) : (
            <div className="rounded-3xl border border-dashed border-slate-300 dark:border-slate-800 bg-white/50 dark:bg-slate-900/50 p-8 text-center text-slate-400 space-y-2">
              <QrCode className="mx-auto h-12 w-12 opacity-40 text-[#1E3A8A] dark:text-[#D4AF37]" />
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                Menunggu Scan Barcode Siswa
              </p>
              <p className="text-xs text-slate-500 max-w-xs mx-auto">
                Dekatkan barcode siswa ke kamera atau masukkan NISN siswa secara manual di kolom input.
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
              Presensi otomatis sinkron ke Spreadsheet &amp; terkirim ke WhatsApp Orang Tua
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
                <th className="px-3.5 py-2.5 font-semibold">Status</th>
                <th className="px-3.5 py-2.5 font-semibold">WhatsApp Ortu</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredLogs.map((log) => (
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
                  <td className="px-3.5 py-2.5 whitespace-nowrap">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        log.status === 'Hadir'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                      }`}
                    >
                      {log.status}
                    </span>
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
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                    {sessionLogs.length === 0
                      ? 'Belum ada siswa yang discan hari ini. Mulai arahkan kamera ke barcode siswa.'
                      : 'Tidak ada data siswa yang cocok dengan kata kunci pencarian.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
