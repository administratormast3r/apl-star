import React, { useState } from 'react';
import { Download, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC<{ variant?: 'light' | 'navy' }> = ({
  variant = 'navy',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  const btnClass =
    variant === 'light'
      ? 'inline-flex items-center gap-2 rounded-xl border border-white/25 bg-white/10 px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/20 transition whitespace-nowrap shrink-0 min-h-[40px]'
      : 'inline-flex items-center gap-2 rounded-xl bg-[#D4AF37] px-3.5 py-2 text-xs font-semibold text-[#11295B] shadow-sm hover:bg-[#c59f2e] transition whitespace-nowrap shrink-0 min-h-[40px]';

  const handleClick = async () => {
    if (isInstallable) {
      await install();
    } else {
      setShowGuide(true);
    }
  };

  return (
    <>
      <button type="button" onClick={handleClick} className={btnClass}>
        <Download className="h-4 w-4" />
        <span>{isIOS ? 'Install di iPhone' : 'Install Aplikasi'}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 text-slate-900 dark:text-slate-100 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#1E3A8A] text-[#D4AF37]">
                  <Smartphone className="h-5 w-5" />
                </div>
                <div>
                  <h3 id="pwa-install-title" className="text-base font-bold text-slate-900 dark:text-white">
                    Pasang Aplikasi STAR di HP Anda
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Akses cepat dari Home Screen &amp; mode offline otomatis
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200"
                aria-label="Tutup panduan"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-5 space-y-4 text-sm text-slate-700 dark:text-slate-300">
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-4">
                <p className="font-semibold text-[#1E3A8A] dark:text-[#D4AF37]">Untuk Pengguna iPhone / iPad (Safari)</p>
                <ol className="mt-2 list-decimal space-y-1.5 pl-4 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  <li>Buka aplikasi STAR menggunakan browser <strong>Safari</strong>.</li>
                  <li>
                    Ketuk ikon <span className="inline-flex items-center gap-1 font-semibold text-slate-900 dark:text-white"><Share className="h-3.5 w-3.5" /> Bagikan (Share)</span> di bilah bawah Safari.
                  </li>
                  <li>Gulir ke bawah dan pilih <strong>Add to Home Screen</strong> (Tambahkan ke Layar Utama).</li>
                  <li>Ketuk <strong>Add</strong> di pojok kanan atas. Ikon STAR akan muncul seperti aplikasi native.</li>
                </ol>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-4">
                <p className="font-semibold text-[#1E3A8A] dark:text-[#D4AF37]">Untuk Pengguna Android (Chrome / Edge)</p>
                <ol className="mt-2 list-decimal space-y-1.5 pl-4 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  <li>Ketuk tombol <strong>Menu (⋮)</strong> di pojok kanan atas browser Chrome.</li>
                  <li>Pilih <strong>Install app</strong> atau <strong>Add to Home screen</strong>.</li>
                  <li>Konfirmasi pemasangan dan buka STAR langsung dari layar utama.</li>
                </ol>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-5 w-full rounded-xl bg-[#1E3A8A] py-2.5 text-sm font-semibold text-white hover:bg-[#172e6e] transition"
            >
              Saya Mengerti
            </button>
          </div>
        </div>
      )}
    </>
  );
};
