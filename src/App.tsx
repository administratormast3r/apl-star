/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import React from 'react';
import { AppShell } from './components/AppShell';
import { LoginView } from './components/LoginView';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { DEFAULT_LOGO_PATH, withBasePath } from './lib/base-path';

const StarRouter: React.FC = () => {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen bg-[#11295B] dark:bg-slate-950 flex flex-col items-center justify-center text-white gap-4 px-4">
        <img
          src={withBasePath(DEFAULT_LOGO_PATH)}
          alt="Logo STAR"
          onError={(e) => {
            e.currentTarget.onerror = null;
            e.currentTarget.src = withBasePath(DEFAULT_LOGO_PATH);
          }}
          className="h-20 w-20 rounded-full object-contain bg-white p-1 border-2 border-[#D4AF37]"
          referrerPolicy="no-referrer"
        />
        <p className="font-display text-sm font-semibold tracking-wide text-[#D4AF37] text-center">
          Memulihkan Sesi &amp; Memuat STAR Attendance Record...
        </p>
      </div>
    );
  }

  return user ? <AppShell /> : <LoginView />;
};

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <StarRouter />
      </AuthProvider>
    </ThemeProvider>
  );
}
