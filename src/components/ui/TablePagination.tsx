import React, { useEffect, useState } from 'react';

export const ALL_ROWS_PAGE_SIZE = 999999;

interface TablePaginationProps {
  currentPage: number;
  totalPages: number;
  pageSize: number;
  totalItems: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  pageSizeOptions?: number[];
}

export const TablePagination: React.FC<TablePaginationProps> = ({
  currentPage,
  totalPages,
  pageSize,
  totalItems,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [5, 10, 25, 50, 100],
}) => {
  const safePageSize = Math.max(1, pageSize || 10);
  const isShowAll = safePageSize >= ALL_ROWS_PAGE_SIZE;
  const computedTotalPages = isShowAll
    ? 1
    : Math.max(1, totalPages || Math.ceil(totalItems / safePageSize));
  const safeCurrentPage = Math.min(Math.max(1, currentPage), computedTotalPages);

  const isPreset = !isShowAll && pageSizeOptions.includes(safePageSize);
  const [customInputOpen, setCustomInputOpen] = useState(!isPreset && !isShowAll);
  const [customDraft, setCustomDraft] = useState(String(isShowAll ? 10 : safePageSize));

  useEffect(() => {
    if (!isShowAll) {
      setCustomDraft(String(safePageSize));
      if (!pageSizeOptions.includes(safePageSize)) {
        setCustomInputOpen(true);
      }
    } else {
      setCustomInputOpen(false);
    }
  }, [safePageSize, isShowAll, pageSizeOptions]);

  const startItem = totalItems === 0 ? 0 : (safeCurrentPage - 1) * safePageSize + 1;
  const endItem = isShowAll ? totalItems : Math.min(safeCurrentPage * safePageSize, totalItems);

  const selectValue = isShowAll
    ? 'ALL'
    : customInputOpen || !isPreset
      ? 'CUSTOM'
      : String(safePageSize);

  const applyCustomSize = () => {
    const parsed = Math.floor(Number(customDraft));
    if (!Number.isFinite(parsed) || parsed < 1) {
      setCustomDraft(String(isShowAll ? 10 : safePageSize));
      return;
    }
    const clamped = Math.min(parsed, 10000);
    setCustomDraft(String(clamped));
    onPageSizeChange(clamped);
    onPageChange(1);
    if (pageSizeOptions.includes(clamped)) {
      setCustomInputOpen(false);
    }
  };

  return (
    <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-4 py-3 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400">
      <div className="flex flex-wrap items-center gap-2">
        <span>Tampilkan</span>
        <select
          value={selectValue}
          aria-label="Jumlah baris per halaman"
          onChange={(e) => {
            const val = e.target.value;
            if (val === 'ALL') {
              setCustomInputOpen(false);
              onPageSizeChange(ALL_ROWS_PAGE_SIZE);
              onPageChange(1);
            } else if (val === 'CUSTOM') {
              setCustomInputOpen(true);
              setCustomDraft(String(isShowAll ? 10 : safePageSize));
            } else {
              setCustomInputOpen(false);
              onPageSizeChange(Number(val));
              onPageChange(1);
            }
          }}
          className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-1 focus:ring-blue-600"
        >
          {pageSizeOptions.map((opt) => (
            <option key={opt} value={String(opt)}>
              {opt}
            </option>
          ))}
          <option value="ALL">Semua ({totalItems})</option>
          <option value="CUSTOM">Jumlah Kustom...</option>
        </select>

        {customInputOpen && (
          <div className="inline-flex items-center gap-1">
            <input
              type="number"
              min={1}
              max={10000}
              value={customDraft}
              onChange={(e) => setCustomDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  applyCustomSize();
                }
              }}
              aria-label="Masukkan jumlah baris per halaman"
              className="w-16 px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono tabular-nums focus:outline-none focus:ring-1 focus:ring-blue-600"
            />
            <button
              type="button"
              onClick={applyCustomSize}
              className="px-2 py-1 rounded-lg bg-[#1E3A8A] text-white font-semibold hover:bg-[#172e6e] transition"
            >
              Terapkan
            </button>
          </div>
        )}
        <span>baris</span>
      </div>

      <div className="flex items-center gap-3">
        <span className="tabular-nums">
          Menampilkan {startItem} - {endItem} dari {totalItems}
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onPageChange(Math.max(1, safeCurrentPage - 1))}
            disabled={safeCurrentPage <= 1 || isShowAll}
            className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 disabled:cursor-not-allowed font-medium"
          >
            Prev
          </button>
          <span className="px-2 py-1 font-medium text-slate-900 dark:text-slate-100 tabular-nums">
            {safeCurrentPage} / {computedTotalPages}
          </span>
          <button
            type="button"
            onClick={() => onPageChange(Math.min(computedTotalPages, safeCurrentPage + 1))}
            disabled={safeCurrentPage >= computedTotalPages || totalItems === 0 || isShowAll}
            className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 disabled:cursor-not-allowed font-medium"
          >
            Next
          </button>
        </div>
      </div>
    </div>
  );
};

