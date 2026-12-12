import React, { useState } from 'react';
import { BarChart3, ChevronDown, ChevronUp } from 'lucide-react';
import type { WeeklyChartDay } from '../../types/star';

export const WeeklyAttendanceChart: React.FC<{ days: WeeklyChartDay[] }> = ({ days }) => {
  const [minimized, setMinimized] = useState(true);

  const maxTotal = Math.max(
    1,
    ...days.map((d) => d.hadir + d.terlambat + d.izinSakit + d.alpa)
  );
  const sumHadir = days.reduce((acc, d) => acc + d.hadir, 0);
  const sumTerlambat = days.reduce((acc, d) => acc + d.terlambat, 0);
  const sumIzin = days.reduce((acc, d) => acc + d.izinSakit, 0);
  const sumAlpa = days.reduce((acc, d) => acc + d.alpa, 0);

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#1E3A8A]/10 dark:bg-[#D4AF37]/15 text-[#1E3A8A] dark:text-[#D4AF37]">
            <BarChart3 className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Grafik Kehadiran Mingguan</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {minimized
                ? `7 hari terakhir: Hadir ${sumHadir} · Terlambat ${sumTerlambat} · Izin/Sakit ${sumIzin} · Alpa ${sumAlpa}`
                : 'Distribusi status presensi 7 hari terakhir'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {!minimized && (
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 dark:text-slate-300">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#1E3A8A]" /> Hadir
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#D4AF37]" /> Terlambat
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-sky-500" /> Izin/Sakit
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-rose-500" /> Alpa
              </span>
            </div>
          )}

          <button
            type="button"
            onClick={() => setMinimized((v) => !v)}
            aria-expanded={!minimized}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition whitespace-nowrap"
          >
            {minimized ? (
              <>
                <ChevronDown className="h-3.5 w-3.5" />
                <span>Tampilkan Grafik</span>
              </>
            ) : (
              <>
                <ChevronUp className="h-3.5 w-3.5" />
                <span>Minimize</span>
              </>
            )}
          </button>
        </div>
      </div>

      {!minimized && (
        <div className="mt-6 grid grid-cols-7 gap-2 sm:gap-4 items-end h-52 pt-4 border-b border-slate-100 dark:border-slate-800">
          {days.map((d) => {
            const total = d.hadir + d.terlambat + d.izinSakit + d.alpa;
            const heightPct = total > 0 ? Math.max(8, Math.round((total / maxTotal) * 100)) : 0;
            const hPct = total > 0 ? (d.hadir / total) * 100 : 0;
            const tPct = total > 0 ? (d.terlambat / total) * 100 : 0;
            const iPct = total > 0 ? (d.izinSakit / total) * 100 : 0;
            const aPct = total > 0 ? (d.alpa / total) * 100 : 0;

            return (
              <div key={d.tanggal} className="group flex h-full flex-col items-center justify-end gap-2">
                <div className="relative flex w-full max-w-[44px] flex-1 items-end justify-center">
                  {total > 0 ? (
                    <div
                      className="flex w-full flex-col-reverse overflow-hidden rounded-t-lg transition-transform duration-200 group-hover:scale-[1.03]"
                      style={{ height: `${heightPct}%` }}
                      title={`${d.tanggal}: Hadir ${d.hadir}, Terlambat ${d.terlambat}, Izin/Sakit ${d.izinSakit}, Alpa ${d.alpa}`}
                    >
                      {d.hadir > 0 && <div style={{ height: `${hPct}%` }} className="w-full bg-[#1E3A8A]" />}
                      {d.terlambat > 0 && <div style={{ height: `${tPct}%` }} className="w-full bg-[#D4AF37]" />}
                      {d.izinSakit > 0 && <div style={{ height: `${iPct}%` }} className="w-full bg-sky-500" />}
                      {d.alpa > 0 && <div style={{ height: `${aPct}%` }} className="w-full bg-rose-500" />}
                    </div>
                  ) : (
                    <div className="h-1 w-full rounded bg-slate-100 dark:bg-slate-800" />
                  )}
                </div>
                <div className="text-center">
                  <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 tabular-nums">{total}</p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">{d.label}</p>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
