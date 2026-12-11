/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import React from 'react';
import { AppShell } from './components/AppShell';
import { LoginView } from './components/LoginView';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { withBasePath } from './lib/base-path';

const StarRouter: React.FC = () => {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen bg-[#11295B] dark:bg-slate-950 flex flex-col items-center justify-center text-white gap-4 px-4">
        <img
          src={withBasePath('/assets/aistudio/Gemini_Generated_Image_grui3grui3grui3g_b56b68ad.jpg')}
          alt="Logo STAR"
          className="h-20 w-20 rounded-full object-cover border-2 border-[#D4AF37]"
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
