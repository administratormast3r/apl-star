import React from 'react';
import { ShieldAlert, ArrowLeft } from 'lucide-react';
import type { UserRole } from '../types/star';

interface RoleGuardProps {
  userRole: UserRole;
  allowedRoles: UserRole[];
  onBackToHome: () => void;
  children: React.ReactNode;
}

export const RoleGuard: React.FC<RoleGuardProps> = ({
  userRole,
  allowedRoles,
  onBackToHome,
  children,
}) => {
  if (!allowedRoles.includes(userRole)) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-rose-200 dark:border-rose-900 bg-white dark:bg-slate-900 p-8 text-center shadow-sm">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400">
          <ShieldAlert className="h-7 w-7" />
        </div>
        <h2 className="mt-4 text-xl font-bold text-slate-900 dark:text-white">Akses Ditolak</h2>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
          Halaman ini tidak tersedia untuk peran <strong>{userRole}</strong>. Sistem RBAC STAR
          melindungi modul ini sesuai hak akses masing-masing pengguna.
        </p>
        <button
          type="button"
          onClick={onBackToHome}
          className="mt-6 inline-flex items-center gap-2 rounded-xl bg-[#1E3A8A] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#172e6e] transition"
        >
          <ArrowLeft className="h-4 w-4" />
          Kembali ke Beranda Saya
        </button>
      </div>
    );
  }

  return <>{children}</>;
};
