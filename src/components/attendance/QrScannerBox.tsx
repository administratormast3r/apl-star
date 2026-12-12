import { Html5Qrcode } from 'html5-qrcode';
import React, { useEffect, useId, useRef, useState } from 'react';
import { Camera, QrCode, Upload, XCircle } from 'lucide-react';

interface QrScannerBoxProps {
  onDecoded: (decodedText: string) => void;
  title?: string;
  subtitle?: string;
  continuous?: boolean;
}

export const QrScannerBox: React.FC<QrScannerBoxProps> = ({
  onDecoded,
  title = 'Scan QR Code Kartu Pelajar',
  subtitle = 'Arahkan kamera ke QR Code pada Kartu Siswa STAR Anda.',
  continuous = false,
}) => {
  const rawId = useId().replace(/:/g, '');
  const elementId = `star-qr-reader-${rawId}`;
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const transitionBusyRef = useRef(false);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState('');
  const lastDecodedRef = useRef<{ text: string; time: number }>({ text: '', time: 0 });
  const onDecodedRef = useRef(onDecoded);

  useEffect(() => {
    onDecodedRef.current = onDecoded;
  }, [onDecoded]);

  useEffect(() => {
    if (!error) return;
    const timer = window.setTimeout(() => setError(''), 5000);
    return () => window.clearTimeout(timer);
  }, [error]);

  const stopScanner = async () => {
    if (scannerRef.current) {
      try {
        if (scannerRef.current.isScanning) {
          await scannerRef.current.stop();
        }
        scannerRef.current.clear();
      } catch {
        // Ignore cleanup errors
      }
      scannerRef.current = null;
    }
    setScanning(false);
  };

  useEffect(() => {
    return () => {
      void stopScanner();
    };
  }, []);

  const handleDecoded = (text: string) => {
    const now = Date.now();
    if (continuous && lastDecodedRef.current.text === text && now - lastDecodedRef.current.time < 3000) {
      return;
    }
    lastDecodedRef.current = { text, time: now };
    onDecodedRef.current(text.trim());
    if (!continuous) {
      void stopScanner();
    }
  };

  const startCameraScan = async () => {
    if (transitionBusyRef.current) return;
    transitionBusyRef.current = true;
    setError('');
    try {
      await stopScanner();
      const html5Qr = new Html5Qrcode(elementId);
      scannerRef.current = html5Qr;

      const scanConfig = {
        fps: 12,
        qrbox: (viewfinderWidth: number, viewfinderHeight: number) => {
          const edge = Math.max(150, Math.min(240, Math.floor(Math.min(viewfinderWidth, viewfinderHeight) * 0.72)));
          return { width: edge, height: edge };
        },
      };

      const onSuccess = (decodedText: string) => handleDecoded(decodedText);
      const onMiss = () => {};

      let started = false;
      try {
        const cameras = await Html5Qrcode.getCameras();
        if (cameras && cameras.length > 0) {
          const backCam = cameras.find((c) => /back|rear|belakang|environment/i.test(c.label));
          const preferredId = (backCam || cameras[0]).id;
          await html5Qr.start(preferredId, scanConfig, onSuccess, onMiss);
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
      setScanning(true);
    } catch (err) {
      await stopScanner();
      setError(
        err instanceof Error
          ? `Kamera tidak dapat diakses (${err.message}). Anda dapat mengunggah foto QR Code di bawah.`
          : 'Gagal membuka kamera QR scanner.'
      );
    } finally {
      transitionBusyRef.current = false;
    }
  };

  const handleFileScan = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    try {
      await stopScanner();
      const html5Qr = new Html5Qrcode(elementId);
      const decoded = await html5Qr.scanFile(file, true);
      html5Qr.clear();
      handleDecoded(decoded);
    } catch {
      setError('QR Code tidak terbaca pada gambar tersebut. Pastikan gambar jelas.');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h4 className="text-sm font-bold text-slate-900 dark:text-white">{title}</h4>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>
        </div>
        <QrCode className="h-5 w-5 text-[#1E3A8A] dark:text-[#D4AF37] shrink-0" />
      </div>

      <div
        id={elementId}
        className="mt-4 min-h-[220px] w-full overflow-hidden rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-950/5 dark:bg-slate-950/60 flex items-center justify-center"
      >
        {!scanning && (
          <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
            Kamera QR belum aktif. Tekan tombol di bawah untuk memulai pemindaian.
          </div>
        )}
      </div>

      {error && (
        <div className="mt-3 flex items-start gap-2 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3 py-2.5 text-xs text-rose-700 dark:text-rose-200">
          <XCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-3">
        {!scanning ? (
          <button
            type="button"
            onClick={startCameraScan}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#1E3A8A] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#172e6e] transition"
          >
            <Camera className="h-4 w-4" />
            <span>Buka Kamera Scan QR</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void stopScanner()}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-rose-700 transition"
          >
            <span>Hentikan Kamera</span>
          </button>
        )}

        <label className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition">
          <Upload className="h-4 w-4" />
          <span>Upload Gambar QR</span>
          <input type="file" accept="image/*" onChange={handleFileScan} className="hidden" />
        </label>
      </div>
    </div>
  );
};
