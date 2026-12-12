import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { CheckCircle2, ImageUp, PenTool, QrCode, RefreshCw, Trash2, Upload, X } from 'lucide-react';
import type { SignatureMode } from '../../types/star';

interface SignatureBuilderProps {
  roleLabel: string;
  nama: string;
  nip?: string;
  ttdMode: SignatureMode;
  ttdImageUrl: string;
  onChange: (next: { TTD_Mode: SignatureMode; TTD_Image_URL: string }) => void;
  compact?: boolean;
}

const MAX_DATA_URL_CHARS = 44000;

async function compressSignatureImage(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('File harus berupa gambar (PNG, JPG, atau WEBP).');
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Gagal membaca file gambar tanda tangan.'));
      el.src = objectUrl;
    });

    const maxW = 360;
    const maxH = 150;
    const ratio = Math.min(maxW / Math.max(1, img.width), maxH / Math.max(1, img.height), 1);
    const width = Math.max(40, Math.round(img.width * ratio));
    const height = Math.max(24, Math.round(img.height * ratio));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Browser tidak mendukung pemrosesan gambar kanvas.');
    }
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const preferPng = file.type === 'image/png' || file.type === 'image/webp';
    let out = preferPng ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.86);

    if (out.length > MAX_DATA_URL_CHARS) {
      // Fallback scale down slightly or compress JPEG on white background to guarantee DB/Sheets size limit
      const smaller = document.createElement('canvas');
      smaller.width = Math.max(40, Math.round(width * 0.72));
      smaller.height = Math.max(24, Math.round(height * 0.72));
      const sctx = smaller.getContext('2d');
      if (sctx) {
        if (!preferPng) {
          sctx.fillStyle = '#ffffff';
          sctx.fillRect(0, 0, smaller.width, smaller.height);
        }
        sctx.drawImage(canvas, 0, 0, smaller.width, smaller.height);
        out = preferPng ? smaller.toDataURL('image/png') : smaller.toDataURL('image/jpeg', 0.8);
        if (out.length > MAX_DATA_URL_CHARS) {
          sctx.fillStyle = '#ffffff';
          sctx.fillRect(0, 0, smaller.width, smaller.height);
          sctx.drawImage(canvas, 0, 0, smaller.width, smaller.height);
          out = smaller.toDataURL('image/jpeg', 0.75);
        }
      }
    }

    if (out.length > MAX_DATA_URL_CHARS) {
      throw new Error('Ukuran gambar TTD setelah dikompresi masih terlalu besar. Gunakan gambar berlatar bersih/polos.');
    }
    return out;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export const SignatureBuilder: React.FC<SignatureBuilderProps> = ({
  roleLabel,
  nama,
  nip,
  ttdMode,
  ttdImageUrl,
  onChange,
  compact = false,
}) => {
  const [qrPreview, setQrPreview] = useState('');
  const [qrNonce, setQrNonce] = useState(0);
  const [uploadError, setUploadError] = useState('');
  const [uploadBusy, setUploadBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const effectiveMode: SignatureMode = ttdMode === 'image' && ttdImageUrl ? 'image' : 'barcode';

  useEffect(() => {
    let active = true;
    const payload = `STAR-TTD|${roleLabel.toUpperCase()}|${(nama || 'Pejabat').trim()}|NIP:${(nip || '-').trim()}|VER:${qrNonce}`;
    void QRCode.toDataURL(payload, { width: 160, margin: 1 }).then((url) => {
      if (active) setQrPreview(url);
    });
    return () => {
      active = false;
    };
  }, [roleLabel, nama, nip, qrNonce]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadError('');
    setUploadBusy(true);
    try {
      const dataUrl = await compressSignatureImage(file);
      onChange({ TTD_Mode: 'image', TTD_Image_URL: dataUrl });
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Gagal memproses gambar tanda tangan.');
    } finally {
      setUploadBusy(false);
    }
  };

  return (
    <div className={`space-y-3 ${compact ? 'text-xs' : 'text-xs'}`}>
      {/* Mode Switcher */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => {
            setQrNonce((n) => n + 1);
            onChange({ TTD_Mode: 'barcode', TTD_Image_URL: ttdImageUrl });
          }}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold border transition ${
            effectiveMode === 'barcode'
              ? 'border-[#1E3A8A] bg-[#1E3A8A] text-[#D4AF37] dark:border-[#D4AF37] dark:bg-[#D4AF37] dark:text-[#11295B] shadow-xs'
              : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
          }`}
        >
          <QrCode className="h-3.5 w-3.5" />
          <span>Buat TTD Barcode (QR)</span>
        </button>

        <button
          type="button"
          disabled={uploadBusy}
          onClick={() => fileInputRef.current?.click()}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold border transition ${
            effectiveMode === 'image'
              ? 'border-emerald-600 bg-emerald-600 text-white shadow-xs'
              : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
          }`}
        >
          <Upload className="h-3.5 w-3.5" />
          <span>{uploadBusy ? 'Memproses...' : 'Upload Gambar TTD'}</span>
        </button>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={(e) => void handleFileChange(e)}
          className="hidden"
        />

        {ttdImageUrl && effectiveMode === 'barcode' && (
          <button
            type="button"
            onClick={() => onChange({ TTD_Mode: 'image', TTD_Image_URL: ttdImageUrl })}
            className="inline-flex items-center gap-1 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-2 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100"
          >
            <ImageUp className="h-3.5 w-3.5" />
            <span>Pakai Gambar Tersimpan</span>
          </button>
        )}

        {effectiveMode === 'barcode' && (
          <button
            type="button"
            onClick={() => setQrNonce((n) => n + 1)}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-300 dark:border-slate-700 px-2.5 py-2 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            title="Buat ulang pratinjau QR Barcode"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Refresh Barcode</span>
          </button>
        )}

        {ttdImageUrl && (
          <button
            type="button"
            onClick={() => onChange({ TTD_Mode: 'barcode', TTD_Image_URL: '' })}
            className="inline-flex items-center gap-1 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 px-2.5 py-2 text-[11px] font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-100"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Hapus Gambar</span>
          </button>
        )}
      </div>

      {uploadError && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-[11px] text-rose-700 dark:text-rose-300">
          {uploadError}
        </div>
      )}

      {/* Live Preview Box matching PDF Report Output */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/50 p-3.5">
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-200">
            <PenTool className="h-3.5 w-3.5 text-[#1E3A8A] dark:text-[#D4AF37]" />
            <span>Pratinjau TTD di Cetak Laporan</span>
          </span>
          <span
            className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
              effectiveMode === 'image'
                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                : 'bg-blue-100 text-[#1E3A8A] dark:bg-blue-950/60 dark:text-[#D4AF37]'
            }`}
          >
            {effectiveMode === 'image' ? 'Aktif: Gambar TTD' : 'Aktif: Barcode QR'}
          </span>
        </div>

        <div className="mx-auto max-w-[240px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 text-center space-y-2 shadow-2xs">
          <p className="text-[11px] font-extrabold text-[#1E3A8A] dark:text-[#D4AF37] truncate">
            {roleLabel || 'Pejabat Sekolah'}
          </p>
          <div className="mx-auto flex h-20 w-40 items-center justify-center rounded-lg border border-dashed border-slate-200 bg-white p-1.5">
            {effectiveMode === 'image' && ttdImageUrl ? (
              <img
                src={ttdImageUrl}
                alt={`Gambar TTD ${nama || roleLabel}`}
                className="max-h-16 max-w-full object-contain"
              />
            ) : qrPreview ? (
              <img
                src={qrPreview}
                alt={`Barcode TTD ${nama || roleLabel}`}
                className="h-16 w-16 object-contain"
              />
            ) : (
              <span className="text-[10px] text-slate-400">Memuat QR...</span>
            )}
          </div>
          <div>
            <p className="text-[11px] font-bold text-slate-900 dark:text-white truncate">
              {nama || 'Nama Pejabat / Guru'}
            </p>
            {nip && nip !== '-' && (
              <p className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate">
                NIP. {nip}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

interface SignatureModalProps {
  open: boolean;
  title: string;
  subtitle?: string;
  roleLabel: string;
  nama: string;
  nip?: string;
  initialMode: SignatureMode;
  initialImageUrl: string;
  saving?: boolean;
  onClose: () => void;
  onSave: (next: { TTD_Mode: SignatureMode; TTD_Image_URL: string }) => Promise<void> | void;
}

export const SignatureModal: React.FC<SignatureModalProps> = ({
  open,
  title,
  subtitle,
  roleLabel,
  nama,
  nip,
  initialMode,
  initialImageUrl,
  saving = false,
  onClose,
  onSave,
}) => {
  const [mode, setMode] = useState<SignatureMode>(initialMode);
  const [imageUrl, setImageUrl] = useState<string>(initialImageUrl);

  useEffect(() => {
    if (!open) return;
    setMode(initialMode === 'image' && initialImageUrl ? 'image' : 'barcode');
    setImageUrl(initialImageUrl || '');
  }, [open, initialMode, initialImageUrl]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between bg-[#11295B] px-5 py-3.5 text-white">
          <div className="min-w-0">
            <h3 className="text-sm font-bold truncate">{title}</h3>
            {subtitle && <p className="text-[11px] text-[#FCD34D] truncate">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-300 hover:bg-white/10"
            aria-label="Tutup pengaturan TTD"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <SignatureBuilder
            roleLabel={roleLabel}
            nama={nama}
            nip={nip}
            ttdMode={mode}
            ttdImageUrl={imageUrl}
            onChange={(next) => {
              setMode(next.TTD_Mode);
              setImageUrl(next.TTD_Image_URL);
            }}
          />

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void onSave({ TTD_Mode: mode, TTD_Image_URL: imageUrl })}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#1E3A8A] px-4 py-2 text-xs font-bold text-white hover:bg-[#172e6e] disabled:opacity-50"
            >
              <CheckCircle2 className="h-4 w-4 text-[#D4AF37]" />
              <span>{saving ? 'Menyimpan...' : 'Simpan TTD & Terapkan ke Laporan'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
