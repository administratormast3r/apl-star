import React, { useEffect, useRef, useState } from 'react';
import { Camera, CheckCircle2, Loader2, RefreshCw, Upload, AlertTriangle } from 'lucide-react';
import { compareFaces, getFaceDescriptor, loadFaceModels } from '../../lib/face-recognition';

interface FaceVerificationBoxProps {
  studentName: string;
  storedDescriptorJson: string;
  onVerified: (params: {
    photoDataUrl: string;
    descriptor: number[];
    distance: number | null;
  }) => void;
}

export const FaceVerificationBox: React.FC<FaceVerificationBoxProps> = ({
  studentName,
  storedDescriptorJson,
  onVerified,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [modelsReady, setModelsReady] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState('');
  const [matchResult, setMatchResult] = useState<{
    matched: boolean;
    distance: number | null;
    message: string;
  } | null>(null);

  const parsedStoredDescriptor: number[] | null = (() => {
    if (!storedDescriptorJson) return null;
    try {
      const parsed = JSON.parse(storedDescriptorJson);
      return Array.isArray(parsed) && parsed.length > 0 ? (parsed as number[]) : null;
    } catch {
      return null;
    }
  })();

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    let active = true;
    loadFaceModels()
      .then(() => {
        if (active) setModelsReady(true);
      })
      .catch(() => {
        if (active) setError('Model pengenalan wajah gagal dimuat dari /models.');
      });

    return () => {
      active = false;
      stopCamera();
    };
  }, []);

  const startCamera = async () => {
    setError('');
    setMatchResult(null);
    try {
      stopCamera();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraActive(true);
    } catch (err) {
      setError(
        err instanceof Error
          ? `Kamera depan tidak tersedia (${err.message}). Gunakan unggah foto wajah di bawah.`
          : 'Tidak dapat mengakses kamera depan.'
      );
    }
  };

  const evaluateSource = async (
    sourceEl: HTMLVideoElement | HTMLImageElement,
    width: number,
    height: number
  ) => {
    setProcessing(true);
    setError('');
    setMatchResult(null);
    try {
      const canvas = canvasRef.current;
      if (!canvas) return;
      canvas.width = width || 480;
      canvas.height = height || 360;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(sourceEl, 0, 0, canvas.width, canvas.height);

      const detection = await getFaceDescriptor(canvas);
      if (!detection) {
        setError('Wajah tidak terdeteksi. Pastikan pencahayaan cukup dan wajah menghadap kamera.');
        return;
      }

      const { x, y, width: bw, height: bh } = detection.box;
      let isMatched = true;
      let distance: number | null = null;

      if (parsedStoredDescriptor) {
        const cmp = compareFaces(detection.descriptor, parsedStoredDescriptor);
        distance = cmp.distance;
        isMatched = cmp.matched;
      }

      // Draw bounding box + student name
      ctx.strokeStyle = isMatched ? '#10B981' : '#EF4444';
      ctx.lineWidth = 4;
      ctx.strokeRect(x, y, bw, bh);

      ctx.fillStyle = isMatched ? '#10B981' : '#EF4444';
      const label = isMatched ? `${studentName} (Cocok)` : 'Wajah Tidak Cocok';
      ctx.fillRect(x, Math.max(0, y - 28), Math.max(bw, 170), 28);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 14px sans-serif';
      ctx.fillText(label, x + 8, Math.max(18, y - 9));

      const photoDataUrl = canvas.toDataURL('image/jpeg', 0.78);

      if (!isMatched) {
        setMatchResult({
          matched: false,
          distance,
          message: `Wajah Tidak Cocok (Jarak Euclidean ${distance} > 0.6). Silakan ulangi.`,
        });
        return;
      }

      setMatchResult({
        matched: true,
        distance,
        message: parsedStoredDescriptor
          ? `Wajah terverifikasi cocok (Distance ${distance}).`
          : 'Wajah terdeteksi & didaftarkan sebagai bukti presensi.',
      });
      stopCamera();
      onVerified({
        photoDataUrl,
        descriptor: detection.descriptor,
        distance,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memproses verifikasi wajah.');
    } finally {
      setProcessing(false);
    }
  };

  const handleCaptureCamera = async () => {
    if (!videoRef.current) return;
    await evaluateSource(
      videoRef.current,
      videoRef.current.videoWidth || 480,
      videoRef.current.videoHeight || 360
    );
  };

  const handleUploadPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const img = new Image();
    img.onload = () => {
      void evaluateSource(img, img.naturalWidth, img.naturalHeight);
    };
    img.src = URL.createObjectURL(file);
    e.target.value = '';
  };

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h4 className="text-sm font-bold text-slate-900 dark:text-white">Verifikasi Wajah (Face Recognition)</h4>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Tiny Face Detector + Landmark 68 · Ambang jarak Euclidean &le; 0.6
          </p>
        </div>
        {!modelsReady && (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1E3A8A] dark:text-[#D4AF37]">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Memuat Model...
          </span>
        )}
      </div>

      {!parsedStoredDescriptor && (
        <div className="mt-3 rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-200">
          Profil deskriptor wajah Anda belum terdaftar di Sheet Siswa. Pengambilan foto ini akan
          sekaligus mendaftarkan wajah Anda atau dapat diperbarui Admin melalui 3-angle enrollment.
        </div>
      )}

      <div className="mt-4 relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-900 aspect-[4/3] flex items-center justify-center">
        <video
          ref={videoRef}
          muted
          playsInline
          className={`h-full w-full object-cover ${cameraActive ? 'block' : 'hidden'}`}
        />
        <canvas
          ref={canvasRef}
          className={`h-full w-full object-contain ${!cameraActive && matchResult ? 'block' : 'hidden'}`}
        />
        {!cameraActive && !matchResult && (
          <div className="p-6 text-center text-xs text-slate-300">
            Buka kamera depan atau unggah swafoto untuk verifikasi wajah.
          </div>
        )}
      </div>

      {error && (
        <div className="mt-3 flex items-start gap-2 rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3 py-2.5 text-xs text-rose-700 dark:text-rose-200">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {matchResult && (
        <div
          className={`mt-3 flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs font-medium ${
            matchResult.matched
              ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200'
              : 'border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-200'
          }`}
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{matchResult.message}</span>
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-3">
        {!cameraActive ? (
          <button
            type="button"
            disabled={!modelsReady || processing}
            onClick={startCamera}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#1E3A8A] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#172e6e] disabled:opacity-50 transition"
          >
            <Camera className="h-4 w-4" />
            <span>Buka Kamera Depan</span>
          </button>
        ) : (
          <button
            type="button"
            disabled={!modelsReady || processing}
            onClick={handleCaptureCamera}
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 transition"
          >
            {processing ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Menganalisis Wajah...</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="h-4 w-4" />
                <span>Ambil &amp; Verifikasi Wajah</span>
              </>
            )}
          </button>
        )}

        {matchResult && !matchResult.matched && (
          <button
            type="button"
            onClick={startCamera}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <RefreshCw className="h-4 w-4" /> Ulangi
          </button>
        )}

        <label className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition">
          <Upload className="h-4 w-4" />
          <span>Upload Foto Wajah</span>
          <input type="file" accept="image/*" onChange={handleUploadPhoto} className="hidden" />
        </label>
      </div>
    </div>
  );
};
