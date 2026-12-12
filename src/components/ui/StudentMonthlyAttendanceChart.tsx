import React, { useMemo, useState } from 'react';
import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BarChart3, CalendarCheck2 } from 'lucide-react';
import { useTheme } from '../../context/ThemeContext';
import { wibMonthISO } from '../../lib/wib-date';
import type { SheetPresensi } from '../../types/star';

interface StudentMonthlyAttendanceChartProps {
  presensiList: SheetPresensi[];
  studentName?: string;
  onOpenRiwayat?: () => void;
}

interface MonthlyAttendancePoint {
  monthKey: string;
  label: string;
  fullLabel: string;
  hadir: number;
  terlambat: number;
  izinSakit: number;
  alpa: number;
  total: number;
  kehadiranPct: number | null;
  tepatWaktuPct: number | null;
}

const SHORT_MONTHS_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const FULL_MONTHS_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

function shiftMonthKey(baseYear: number, baseMonthZeroIndexed: number, deltaMonths: number): { year: number; month: number; key: string } {
  const d = new Date(baseYear, baseMonthZeroIndexed + deltaMonths, 1);
  const year = d.getFullYear();
  const month = d.getMonth();
  const key = `${year}-${String(month + 1).padStart(2, '0')}`;
  return { year, month, key };
}

interface CustomTooltipPayloadItem {
  payload?: MonthlyAttendancePoint;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: CustomTooltipPayloadItem[];
}

const MonthlyTooltip: React.FC<CustomTooltipProps> = ({ active, payload }) => {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0]?.payload;
  if (!item) return null;

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-xs shadow-lg">
      <p className="font-bold text-slate-900 dark:text-white">{item.fullLabel}</p>
      {item.total === 0 ? (
        <p className="mt-1 text-slate-500 dark:text-slate-400">Belum ada catatan presensi</p>
      ) : (
        <div className="mt-1.5 space-y-1">
          <div className="flex items-center justify-between gap-4">
            <span className="text-slate-600 dark:text-slate-300">Kehadiran</span>
            <span className="font-mono font-bold text-[#1E3A8A] dark:text-sky-400 tabular-nums">
              {item.kehadiranPct}%
            </span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-slate-600 dark:text-slate-300">Tepat Waktu</span>
            <span className="font-mono font-bold text-amber-600 dark:text-[#D4AF37] tabular-nums">
              {item.tepatWaktuPct}%
            </span>
          </div>
          <div className="mt-1.5 pt-1.5 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 gap-x-4 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            <span>Hadir: {item.hadir}</span>
            <span>Terlambat: {item.terlambat}</span>
            <span>Izin/Sakit: {item.izinSakit}</span>
            <span>Alpa: {item.alpa}</span>
          </div>
        </div>
      )}
    </div>
  );
};

export const StudentMonthlyAttendanceChart: React.FC<StudentMonthlyAttendanceChartProps> = ({
  presensiList,
  studentName,
  onOpenRiwayat,
}) => {
  const { theme } = useTheme();
  const [rangeMonths, setRangeMonths] = useState<6 | 12>(6);

  const isDark = theme === 'dark';

  const { chartData, recordedMonths, totals, avgKehadiran, avgTepatWaktu, bestMonth } = useMemo(() => {
    const grouped = new Map<string, SheetPresensi[]>();
    let latestMonthKey = wibMonthISO();

    for (const item of presensiList) {
      const mKey = String(item.Tanggal || '').slice(0, 7);
      if (!/^\d{4}-\d{2}$/.test(mKey)) continue;
      if (mKey > latestMonthKey) latestMonthKey = mKey;
      const arr = grouped.get(mKey);
      if (arr) {
        arr.push(item);
      } else {
        grouped.set(mKey, [item]);
      }
    }

    const [anchorYearStr, anchorMonthStr] = latestMonthKey.split('-');
    const anchorYear = Number(anchorYearStr) || new Date().getFullYear();
    const anchorMonthZero = (Number(anchorMonthStr) || new Date().getMonth() + 1) - 1;

    const points: MonthlyAttendancePoint[] = [];
    for (let i = -(rangeMonths - 1); i <= 0; i++) {
      const { year, month, key } = shiftMonthKey(anchorYear, anchorMonthZero, i);
      const logs = grouped.get(key) || [];
      const hadir = logs.filter((p) => p.Status === 'Hadir').length;
      const terlambat = logs.filter((p) => p.Status === 'Terlambat').length;
      const izinSakit = logs.filter((p) => p.Status === 'Izin' || p.Status === 'Sakit').length;
      const alpa = logs.filter((p) => p.Status === 'Alpa').length;
      const total = logs.length;

      points.push({
        monthKey: key,
        label: `${SHORT_MONTHS_ID[month]} '${String(year).slice(-2)}`,
        fullLabel: `${FULL_MONTHS_ID[month]} ${year}`,
        hadir,
        terlambat,
        izinSakit,
        alpa,
        total,
        kehadiranPct: total > 0 ? Math.round(((hadir + terlambat) / total) * 100) : null,
        tepatWaktuPct: total > 0 ? Math.round((hadir / total) * 100) : null,
      });
    }

    const active = points.filter((p) => p.total > 0);
    const sumHadir = active.reduce((acc, p) => acc + p.hadir, 0);
    const sumTerlambat = active.reduce((acc, p) => acc + p.terlambat, 0);
    const sumIzinSakit = active.reduce((acc, p) => acc + p.izinSakit, 0);
    const sumAlpa = active.reduce((acc, p) => acc + p.alpa, 0);
    const sumTotal = active.reduce((acc, p) => acc + p.total, 0);

    const avgKehadiranVal =
      sumTotal > 0 ? Math.round(((sumHadir + sumTerlambat) / sumTotal) * 100) : 0;
    const avgTepatWaktuVal = sumTotal > 0 ? Math.round((sumHadir / sumTotal) * 100) : 0;

    const topMonth =
      active.length > 0
        ? active.reduce((best, curr) => {
            const bestScore = (best.kehadiranPct ?? 0) * 1000 + (best.tepatWaktuPct ?? 0);
            const currScore = (curr.kehadiranPct ?? 0) * 1000 + (curr.tepatWaktuPct ?? 0);
            return currScore >= bestScore ? curr : best;
          })
        : null;

    return {
      chartData: points,
      recordedMonths: active.length,
      totals: {
        hadir: sumHadir,
        terlambat: sumTerlambat,
        izinSakit: sumIzinSakit,
        alpa: sumAlpa,
        total: sumTotal,
      },
      avgKehadiran: avgKehadiranVal,
      avgTepatWaktu: avgTepatWaktuVal,
      bestMonth: topMonth,
    };
  }, [presensiList, rangeMonths]);

  const getBarColor = (pct: number | null) => {
    if (pct === null) return isDark ? '#1E293B' : '#E2E8F0';
    if (pct >= 90) return isDark ? '#38BDF8' : '#1E3A8A';
    if (pct >= 75) return '#D4AF37';
    return '#EF4444';
  };

  return (
    <section
      aria-label="Grafik Persentase Kehadiran Bulanan"
      className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            Grafik Kedisiplinan &amp; Kehadiran Bulanan
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {studentName ? `${studentName} · ` : ''}
            Persentase kehadiran dan ketepatan waktu {rangeMonths} bulan terakhir · Target 90%
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
          <button
            type="button"
            onClick={() => setRangeMonths(6)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
              rangeMonths === 6
                ? 'bg-white dark:bg-slate-900 text-[#1E3A8A] dark:text-[#D4AF37] shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            6 Bulan
          </button>
          <button
            type="button"
            onClick={() => setRangeMonths(12)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
              rangeMonths === 12
                ? 'bg-white dark:bg-slate-900 text-[#1E3A8A] dark:text-[#D4AF37] shadow-xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            12 Bulan
          </button>
        </div>
      </div>

      {/* Legend */}
      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-slate-600 dark:text-slate-300">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-xs bg-[#1E3A8A] dark:bg-sky-400" />
          Kehadiran ≥ 90%
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-xs bg-[#D4AF37]" />
          Perlu Perhatian (75–89%)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-xs bg-rose-500" />
          Rendah (&lt; 75%)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-4 bg-[#D4AF37]" />
          Tren Tepat Waktu (%)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-4 border-t-2 border-dashed border-emerald-500" />
          Target 90%
        </span>
      </div>

      {recordedMonths === 0 ? (
        <div className="mt-5 flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 px-4 py-10 text-center">
          <BarChart3 className="h-8 w-8 text-slate-400 dark:text-slate-500" />
          <p className="mt-2.5 text-sm font-semibold text-slate-800 dark:text-slate-200">
            Belum ada catatan kehadiran pada periode ini
          </p>
          <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
            Grafik persentase kehadiran bulanan akan muncul otomatis setelah presensi masuk Anda dicatat oleh petugas sekolah.
          </p>
          {onOpenRiwayat && (
            <button
              type="button"
              onClick={onOpenRiwayat}
              className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-[#1E3A8A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#172e6e] transition-colors"
            >
              <CalendarCheck2 className="h-3.5 w-3.5 text-[#D4AF37]" />
              Buka Riwayat Absen
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="mt-5 h-64 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={chartData} margin={{ top: 10, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid
                  strokeDasharray="3 3"
                  vertical={false}
                  stroke={isDark ? '#1E293B' : '#E2E8F0'}
                />
                <XAxis
                  dataKey="label"
                  tick={{ fill: isDark ? '#94A3B8' : '#64748B', fontSize: 11 }}
                  axisLine={{ stroke: isDark ? '#334155' : '#CBD5E1' }}
                  tickLine={false}
                />
                <YAxis
                  domain={[0, 100]}
                  ticks={[0, 25, 50, 75, 90, 100]}
                  tickFormatter={(v) => `${v}%`}
                  tick={{ fill: isDark ? '#94A3B8' : '#64748B', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  content={<MonthlyTooltip />}
                  cursor={{ fill: isDark ? 'rgba(148, 163, 184, 0.08)' : 'rgba(30, 58, 138, 0.05)' }}
                />
                <ReferenceLine
                  y={90}
                  stroke="#10B981"
                  strokeDasharray="4 4"
                  strokeWidth={1.5}
                />
                <Bar
                  dataKey="kehadiranPct"
                  name="Kehadiran (%)"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={42}
                >
                  {chartData.map((entry) => (
                    <Cell key={entry.monthKey} fill={getBarColor(entry.kehadiranPct)} />
                  ))}
                </Bar>
                <Line
                  type="monotone"
                  dataKey="tepatWaktuPct"
                  name="Tepat Waktu (%)"
                  stroke="#D4AF37"
                  strokeWidth={2.5}
                  dot={{ r: 4, fill: '#D4AF37', stroke: isDark ? '#0F172A' : '#FFFFFF', strokeWidth: 1.5 }}
                  activeDot={{ r: 6, fill: '#D4AF37', stroke: '#1E3A8A', strokeWidth: 2 }}
                  connectNulls
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>

          {/* Summary Discipline Metrics Strip */}
          <div className="mt-5 grid grid-cols-2 gap-4 border-t border-slate-100 dark:border-slate-800 pt-4 sm:grid-cols-4">
            <div>
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Rata-rata Kehadiran
              </p>
              <p className="mt-0.5 text-lg font-extrabold text-[#1E3A8A] dark:text-sky-400 font-mono tabular-nums">
                {avgKehadiran}%
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Ketepatan Waktu
              </p>
              <p className="mt-0.5 text-lg font-extrabold text-amber-600 dark:text-[#D4AF37] font-mono tabular-nums">
                {avgTepatWaktu}%
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Bulan Terbaik
              </p>
              <p className="mt-0.5 text-sm font-bold text-slate-900 dark:text-white truncate">
                {bestMonth ? `${bestMonth.fullLabel} (${bestMonth.kehadiranPct}%)` : '-'}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Rekap {rangeMonths} Bulan ({totals.total} catatan)
              </p>
              <p className="mt-0.5 text-xs font-semibold text-slate-700 dark:text-slate-200 tabular-nums">
                H:{totals.hadir} · T:{totals.terlambat} · I/S:{totals.izinSakit} · A:{totals.alpa}
              </p>
            </div>
          </div>
        </>
      )}
    </section>
  );
};
