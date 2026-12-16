import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  BarChart3,
  Bell,
  BookOpen,
  CalendarCheck2,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Cloud,
  CloudDownload,
  CloudOff,
  CloudUpload,
  Database,
  Eye,
  EyeOff,
  FileBarChart2,
  FileCheck2,
  Fingerprint,
  GraduationCap,
  Home,
  Info,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  PenTool,
  QrCode,
  RefreshCw,
  School,
  Send,
  Settings,
  ShieldCheck,
  Sun,
  User,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { getOfflineQueue } from '../lib/offline-queue';
import { DEFAULT_LOGO_PATH, resolveAssetImageUrl, withBasePath } from '../lib/base-path';
import { showSystemNotification } from '../lib/parent-push';
import type { ParentNotification, PermissionKey, UserRole } from '../types/star';
import { AboutView } from './AboutView';
import { AdminDashboard } from './dashboards/AdminDashboard';
import { LeadershipDashboard } from './dashboards/LeadershipDashboard';
import { StudentParentDashboard } from './dashboards/StudentParentDashboard';
import { WalasGuruDashboard } from './dashboards/WalasGuruDashboard';
import { BukuPanduanView } from './docs/BukuPanduanView';
import { GateOfficerScanner } from './attendance/GateOfficerScanner';
import { LaporanView } from './LaporanView';
import { RoleGuard } from './RoleGuard';
import { SignatureBuilder } from './ui/SignatureBuilder';
import type { SignatureMode } from '../types/star';

function base64UrlToUint8Array(base64url: string): Uint8Array<ArrayBuffer> {
  const padded = base64url.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const base64 = padded + '='.repeat(padLen);
  const bin = atob(base64);
  const buffer = new ArrayBuffer(bin.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function arrayBufferToBase64Url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let bin = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

interface NavItem {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  roles: UserRole[];
  permission?: PermissionKey;
  group?: 'main' | 'settings' | 'bottom';
}

const NAV_ITEMS: NavItem[] = [
  // 1. Dashboard (First for all roles)
  {
    id: 'dashboard',
    label: 'Dashboard',
    icon: LayoutDashboard,
    roles: ['Admin', 'Kepsek', 'WKS', 'Walas', 'Guru_Mapel', 'Siswa', 'Ortu'],
    group: 'main',
  },

  // 2-4. Admin Data Master (Ordered: Dashboard, Data Siswa, Data Guru, Data Kelas, Laporan, Buku Panduan)
  { id: 'siswa', label: 'Data Siswa', icon: GraduationCap, roles: ['Admin'], permission: 'manage_siswa', group: 'main' },
  { id: 'guru', label: 'Data Guru', icon: Users, roles: ['Admin'], permission: 'manage_guru', group: 'main' },
  { id: 'kelas', label: 'Data Kelas', icon: School, roles: ['Admin'], permission: 'manage_kelas', group: 'main' },

  // Role-specific middle items (Kepsek / WKS / Walas / Guru_Mapel / Siswa / Ortu)
  { id: 'laporan-kehadiran', label: 'Grafik & Rekap Sekolah', icon: BarChart3, roles: ['Kepsek'], group: 'main' },
  { id: 'laporan-keterlambatan', label: 'Siswa Bermasalah', icon: AlertTriangle, roles: ['Kepsek'], group: 'main' },
  { id: 'rekap-tingkat', label: 'Rekap Per Tingkat', icon: ClipboardList, roles: ['Kepsek'], group: 'main' },
  { id: 'izin-guru', label: 'Approve Izin Guru', icon: FileCheck2, roles: ['Kepsek'], permission: 'approve_izin_guru', group: 'main' },

  // Scan Barcode & Fingerprint Area Sekolah (Petugas: WKS, Walas, Guru_Mapel, Admin)
  {
    id: 'scan-gerbang',
    label: 'Scan Barcode & Fingerprint',
    icon: QrCode,
    roles: ['WKS', 'Walas', 'Guru_Mapel', 'Admin'],
    group: 'main',
  },

  { id: 'monitoring-terlambat', label: 'Monitoring Terlambat', icon: AlertTriangle, roles: ['WKS'], group: 'main' },
  { id: 'pelanggaran', label: 'Data Pelanggaran', icon: ClipboardList, roles: ['WKS'], permission: 'manage_pelanggaran', group: 'main' },
  { id: 'rekap-izin', label: 'Rekap Izin/Sakit', icon: FileCheck2, roles: ['WKS'], group: 'main' },

  { id: 'absensi-kelas', label: 'Absensi Kelas Saya', icon: CalendarCheck2, roles: ['Walas'], group: 'main' },
  { id: 'rekap-bulanan', label: 'Rekap Bulanan', icon: BarChart3, roles: ['Walas'], permission: 'export_reports', group: 'main' },
  { id: 'izin-kelas', label: 'Izin Kelas Saya', icon: FileCheck2, roles: ['Walas'], permission: 'approve_izin_siswa', group: 'main' },
  { id: 'kirim-laporan', label: 'Kirim WA Orang Tua', icon: Send, roles: ['Walas'], permission: 'send_whatsapp', group: 'main' },

  { id: 'absensi-mapel', label: 'Absensi Per Mapel', icon: QrCode, roles: ['Guru_Mapel'], group: 'main' },
  { id: 'rekap-mapel', label: 'Rekap Kelas Diajar', icon: BarChart3, roles: ['Guru_Mapel'], group: 'main' },

  { id: 'riwayat', label: 'Riwayat Absen', icon: CalendarCheck2, roles: ['Siswa', 'Ortu'], group: 'main' },
  { id: 'izin', label: 'Ajukan Izin/Sakit', icon: FileCheck2, roles: ['Siswa', 'Ortu'], group: 'main' },
  { id: 'notifikasi', label: 'Notifikasi Kehadiran', icon: Bell, roles: ['Ortu'], group: 'main' },
  { id: 'profil', label: 'Profil', icon: User, roles: ['Siswa', 'Ortu'], group: 'main' },

  // 5. Laporan (After Data Kelas for Admin)
  {
    id: 'laporan',
    label: 'Laporan',
    icon: FileBarChart2,
    roles: ['Admin', 'Kepsek', 'WKS', 'Walas', 'Guru_Mapel', 'Siswa', 'Ortu'],
    permission: 'view_reports',
    group: 'main',
  },

  // 6. Buku Panduan (After Laporan)
  {
    id: 'buku-panduan',
    label: 'Buku Panduan',
    icon: BookOpen,
    roles: ['Admin', 'Kepsek', 'WKS', 'Walas', 'Guru_Mapel', 'Siswa', 'Ortu'],
    permission: 'view_guide',
    group: 'main',
  },

  // Admin Pengaturan Group (Dedicated Sub-Menus inside Side Menu Pengaturan)
  {
    id: 'pengaturan',
    label: 'Sekolah, Logo & TTD',
    icon: Settings,
    roles: ['Admin'],
    group: 'settings',
  },
  {
    id: 'pengaturan-sheet',
    label: 'Database & Fonnte',
    icon: Database,
    roles: ['Admin'],
    group: 'settings',
  },
  {
    id: 'pengaturan-backup',
    label: 'Backup & Restore',
    icon: Archive,
    roles: ['Admin'],
    group: 'settings',
  },
  {
    id: 'pengaturan-users',
    label: 'Manajemen User & Role',
    icon: ShieldCheck,
    roles: ['Admin'],
    group: 'settings',
  },

  // Pinned Bottom Tentang Aplikasi
  {
    id: 'tentang',
    label: 'Tentang Aplikasi',
    icon: Info,
    roles: ['Admin', 'Kepsek', 'WKS', 'Walas', 'Guru_Mapel', 'Siswa', 'Ortu'],
    group: 'bottom',
  },
];

export const AppShell: React.FC = () => {
  const {
    user,
    siswa,
    guru,
    settings,
    logout,
    apiFetch,
    offlineSyncCount,
    hasPermission,
    triggerSync,
    syncBusy,
    refreshMe,
    refreshConnectivity,
  } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const isOnline = useOnlineStatus();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('star_sidebar_collapsed') === '1';
    } catch {
      return false;
    }
  });
  const [settingsGroupOpen, setSettingsGroupOpen] = useState(true);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [pwRecommendDismissedFor, setPwRecommendDismissedFor] = useState<string>('');
  const [topSyncNotice, setTopSyncNotice] = useState('');
  const [localPendingCount, setLocalPendingCount] = useState<number>(() => getOfflineQueue().length);
  const [parentUnreadCount, setParentUnreadCount] = useState(0);
  const [liveParentToast, setLiveParentToast] = useState<ParentNotification | null>(null);
  const seenNotifIdsRef = useRef<Set<string>>(new Set());
  const profileDropdownRef = useRef<HTMLDivElement>(null);

  // Self-service password reset form state (tanpa perlu password lama)
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [pwBusy, setPwBusy] = useState(false);
  const [pwFeedback, setPwFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const defaultTab = 'dashboard';
  const uiStateKey = user ? `star_ui_state_${user.Username}` : '';

  const allowedNavItems = useMemo(() => {
    if (!user) return [];
    return NAV_ITEMS.filter((item) => {
      if (!item.roles.includes(user.Role)) return false;
      if (item.permission && user.Role !== 'Admin') {
        return hasPermission(item.permission);
      }
      return true;
    });
  }, [user, hasPermission]);

  const prevUsernameRef = useRef<string>(user?.Username || '');
  const [selfTtdMode, setSelfTtdMode] = useState<SignatureMode>('barcode');
  const [selfTtdImageUrl, setSelfTtdImageUrl] = useState<string>('');
  const [selfTtdBusy, setSelfTtdBusy] = useState(false);
  const [selfWaPhone, setSelfWaPhone] = useState<string>('');
  const [selfWaBusy, setSelfWaBusy] = useState(false);

  const [activeTab, setActiveTab] = useState<string>(() => {
    if (!uiStateKey) return defaultTab;
    try {
      const saved = localStorage.getItem(uiStateKey);
      if (saved) return saved;
    } catch {
      // ignore storage error
    }
    return defaultTab;
  });

  useEffect(() => {
    if (!user) return;
    if (prevUsernameRef.current !== user.Username) {
      prevUsernameRef.current = user.Username;
      setProfileMenuOpen(false);
      setProfileModalOpen(false);
      setActiveTab(defaultTab);
      return;
    }
    if (!allowedNavItems.some((item) => item.id === activeTab)) {
      setActiveTab(defaultTab);
    }
  }, [user, allowedNavItems, activeTab, defaultTab]);

  useEffect(() => {
    if (!profileModalOpen || !user) return;
    if (user.Role === 'Kepsek') {
      const mode =
        guru?.TTD_Mode === 'image' && guru?.TTD_Image_URL
          ? 'image'
          : settings?.TTD_Kepsek_Mode === 'image' && settings?.TTD_Kepsek_Image_URL
            ? 'image'
            : 'barcode';
      const img = guru?.TTD_Image_URL || settings?.TTD_Kepsek_Image_URL || '';
      setSelfTtdMode(mode);
      setSelfTtdImageUrl(img);
    } else if (user.Role === 'WKS') {
      const mode =
        guru?.TTD_Mode === 'image' && guru?.TTD_Image_URL
          ? 'image'
          : settings?.TTD_WKS_Mode === 'image' && settings?.TTD_WKS_Image_URL
            ? 'image'
            : 'barcode';
      const img = guru?.TTD_Image_URL || settings?.TTD_WKS_Image_URL || '';
      setSelfTtdMode(mode);
      setSelfTtdImageUrl(img);
    } else if (user.Role === 'Walas' || user.Role === 'Guru_Mapel') {
      setSelfTtdMode(guru?.TTD_Mode === 'image' && guru?.TTD_Image_URL ? 'image' : 'barcode');
      setSelfTtdImageUrl(guru?.TTD_Image_URL || '');
    } else if (user.Role === 'Siswa' || user.Role === 'Ortu') {
      setSelfWaPhone(siswa?.No_HP_Ortu || user.No_HP || '');
    }
  }, [profileModalOpen, user, guru, siswa, settings]);

  useEffect(() => {
    if (!uiStateKey || !activeTab) return;
    try {
      localStorage.setItem(uiStateKey, activeTab);
    } catch {
      // ignore storage error
    }
  }, [uiStateKey, activeTab]);

  useEffect(() => {
    try {
      localStorage.setItem('star_sidebar_collapsed', sidebarCollapsed ? '1' : '0');
    } catch {
      // ignore storage error
    }
  }, [sidebarCollapsed]);

  // Close profile dropdown on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (profileDropdownRef.current && !profileDropdownRef.current.contains(e.target as Node)) {
        setProfileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  // Keep local offline attendance/fingerprint queue count synchronized with header indicator
  useEffect(() => {
    const syncQueueCount = () => setLocalPendingCount(getOfflineQueue().length);
    window.addEventListener('star-offline-queue-changed', syncQueueCount);
    window.addEventListener('storage', syncQueueCount);
    return () => {
      window.removeEventListener('star-offline-queue-changed', syncQueueCount);
      window.removeEventListener('storage', syncQueueCount);
    };
  }, []);

  // Auto-dismiss all notification banners after 5 seconds
  useEffect(() => {
    if (!topSyncNotice) return;
    const t = setTimeout(() => setTopSyncNotice(''), 5000);
    return () => clearTimeout(t);
  }, [topSyncNotice]);

  useEffect(() => {
    if (!pwFeedback) return;
    const t = setTimeout(() => setPwFeedback(null), 5000);
    return () => clearTimeout(t);
  }, [pwFeedback]);

  // Real-time Parent / Student attendance notifications (SSE + Service Worker click handler)
  useEffect(() => {
    if (!user || (user.Role !== 'Ortu' && user.Role !== 'Siswa')) {
      setParentUnreadCount(0);
      setLiveParentToast(null);
      return;
    }

    let cancelled = false;
    void apiFetch<{ items: ParentNotification[]; unreadCount: number }>('/api/parent-notifications')
      .then((res) => {
        if (cancelled) return;
        setParentUnreadCount(res.unreadCount || 0);
        for (const item of res.items || []) {
          seenNotifIdsRef.current.add(item.ID);
        }
      })
      .catch(() => {});

    const es = new EventSource(withBasePath('/api/parent-notifications/stream'), { withCredentials: true });
    const handleIncoming = (ev: MessageEvent) => {
      try {
        const notif = JSON.parse(ev.data) as ParentNotification;
        if (!notif?.ID || seenNotifIdsRef.current.has(notif.ID)) return;
        seenNotifIdsRef.current.add(notif.ID);
        setParentUnreadCount((c) => c + 1);
        setLiveParentToast(notif);
        window.dispatchEvent(new CustomEvent('star-parent-notif', { detail: notif }));
        void showSystemNotification(notif);
      } catch {
        // ignore malformed SSE event
      }
    };
    es.addEventListener('attendance', handleIncoming as EventListener);

    const onUnreadSync = (ev: Event) => {
      const detail = (ev as CustomEvent<number>).detail;
      if (typeof detail === 'number') setParentUnreadCount(detail);
    };
    const onOpenTab = (ev: Event) => {
      const targetTab = (ev as CustomEvent<string>).detail;
      if (targetTab) setActiveTab(targetTab);
    };
    const onSwMessage = (ev: MessageEvent) => {
      const data = ev.data as { type?: string; tab?: string };
      if (data?.type === 'STAR_OPEN_TAB' && data.tab) {
        setActiveTab(data.tab);
      }
    };

    window.addEventListener('star-parent-notif-unread', onUnreadSync);
    window.addEventListener('star-open-tab', onOpenTab);
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', onSwMessage);
    }

    return () => {
      cancelled = true;
      es.close();
      window.removeEventListener('star-parent-notif-unread', onUnreadSync);
      window.removeEventListener('star-open-tab', onOpenTab);
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', onSwMessage);
      }
    };
  }, [user, apiFetch]);

  if (!user) return null;

  const activeNavObj = NAV_ITEMS.find((n) => n.id === activeTab);
  const allowedRolesForTab = activeNavObj ? activeNavObj.roles : [user.Role];

  const mainNavItems = allowedNavItems.filter((n) => n.group === 'main');
  const settingsNavItems = allowedNavItems.filter((n) => n.group === 'settings');
  const bottomNavItems = allowedNavItems.filter((n) => n.group === 'bottom');

  const roleDisplayName: Record<UserRole, string> = {
    Admin: 'Admin / Operator TU',
    Kepsek: 'Kepala Sekolah',
    WKS: 'WKS Kesiswaan',
    Walas: 'Wali Kelas',
    Guru_Mapel: 'Guru Mata Pelajaran',
    Siswa: 'Siswa',
    Ortu: 'Orang Tua',
  };

  const logoSrc = resolveAssetImageUrl(settings?.Logo_Sekolah_URL, DEFAULT_LOGO_PATH);

  const handleTransferData = async (direction: 'push' | 'pull') => {
    try {
      const res = await triggerSync(direction);
      setTopSyncNotice(res.message);
    } catch (err) {
      setTopSyncNotice(err instanceof Error ? err.message : 'Koneksi Spreadsheet belum terhubung.');
    }
  };

  const handleSelfChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwFeedback(null);
    if (newPassword.length < 6) {
      setPwFeedback({ type: 'err', text: 'Password baru minimal 6 karakter.' });
      return;
    }
    if (newPassword === user.Username) {
      setPwFeedback({ type: 'err', text: 'Demi keamanan, gunakan password baru yang berbeda dari username Anda.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwFeedback({ type: 'err', text: 'Konfirmasi password baru tidak sama.' });
      return;
    }
    setPwBusy(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ newPassword }),
      });
      await refreshMe();
      setPwFeedback({ type: 'ok', text: res.message || 'Password Anda berhasil diperbarui.' });
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      setPwFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal memperbarui password.',
      });
    } finally {
      setPwBusy(false);
    }
  };

  const syncStatus = settings?.Last_Sync_Status || 'Belum';
  const syncInterval = settings?.Auto_Sync_Interval_Min ?? 5;
  const formattedSyncTime = settings?.Last_Sync_At
    ? settings.Last_Sync_At.replace('T', ' ').slice(0, 16)
    : 'Belum sinkron';
  const serverPendingSync = settings?.Pending_Sheets_Sync ?? 0;
  const totalPendingSync = localPendingCount + serverPendingSync;
  const sheetsConnected = settings?.Sheets_Connected ?? true;
  const spreadsheetOnline =
    isOnline && sheetsConnected && (settings?.Spreadsheet_Online ?? true);
  const lastConnectivityTime = settings?.Last_Connectivity_Check_At
    ? new Date(settings.Last_Connectivity_Check_At).toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Asia/Jakarta',
      })
    : '-';
  const isSheetsPendingSync =
    !spreadsheetOnline || totalPendingSync > 0 || syncStatus === 'Gagal';
  const canManualPushSync = ['Admin', 'Kepsek', 'Walas'].includes(user.Role);

  const initials = (user.Nama_Lengkap || user.Username)
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  const accountSubtitle = (() => {
    switch (user.Role) {
      case 'Admin':
        return 'Admin / Operator TU';
      case 'Kepsek':
        return 'Kepala Sekolah';
      case 'WKS':
        return 'WKS Kesiswaan';
      case 'Walas':
        return guru?.Kelas_Wali ? `Walas ${guru.Kelas_Wali}` : 'Wali Kelas';
      case 'Guru_Mapel':
        return guru?.Mata_Pelajaran ? `Guru ${guru.Mata_Pelajaran}` : 'Guru Mapel';
      case 'Siswa':
        return siswa?.Kelas ? `Siswa • ${siswa.Kelas}` : 'Siswa';
      case 'Ortu':
        return siswa ? `Ortu • ${siswa.Nama.split(' ')[0]} (${siswa.Kelas})` : 'Orang Tua';
      default:
        return roleDisplayName[user.Role];
    }
  })();

  const canViewReports = user.Role === 'Admin' || hasPermission('view_reports');
  const canViewGuide = user.Role === 'Admin' || hasPermission('view_guide');
  const canScanGate = ['Admin', 'WKS', 'Walas', 'Guru_Mapel'].includes(user.Role);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col lg:flex-row overflow-x-hidden">
      {/* Mobile / Tablet Sidebar Backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/60 backdrop-blur-xs lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Responsive & Collapsible Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 bg-[#11295B] dark:bg-slate-900 text-white flex flex-col border-r border-white/10 transition-all duration-200 lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        } ${sidebarCollapsed ? 'lg:w-20 w-72' : 'w-72'}`}
      >
        {/* Brand Title Area: Nama Sekolah Menggantikan Judul Aplikasi + STAR & Slogan */}
        <div
          className={`flex border-b border-white/10 ${
            sidebarCollapsed
              ? 'items-start justify-between gap-2 px-4 py-4 lg:flex-col lg:items-center lg:gap-2.5 lg:px-2 lg:py-3.5'
              : 'items-start justify-between gap-2 px-4 py-4'
          }`}
        >
          <div
            className={`flex items-center gap-3 min-w-0 ${
              sidebarCollapsed ? 'lg:flex-col lg:justify-center lg:gap-1.5 lg:w-full' : ''
            }`}
          >
            <div className="h-10 w-10 rounded-full bg-white p-[2px] shrink-0 overflow-hidden shadow-xs">
              <img
                src={logoSrc}
                alt="Logo Sekolah"
                className="h-full w-full rounded-full object-contain bg-white"
                onError={(e) => {
                  const img = e.currentTarget;
                  if (!img.dataset.fallbackApplied) {
                    img.dataset.fallbackApplied = '1';
                    img.src = withBasePath(DEFAULT_LOGO_PATH);
                  }
                }}
                referrerPolicy="no-referrer"
              />
            </div>
            <div className={`min-w-0 ${sidebarCollapsed ? 'lg:hidden' : ''}`}>
              <p className="font-display text-[12.5px] font-extrabold tracking-tight text-white leading-snug">
                {settings?.Nama_Sekolah || 'SMA Tarakanita Citra Raya'} - STAR{' '}
                <span className="font-semibold text-[#FCD34D]">
                  (School of Tarakanita Attendance Record)
                </span>
              </p>
              <p className="text-[10px] italic text-slate-300 leading-tight mt-1">
                Kedisiplinan yang Terdata dengan Presisi.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white"
            aria-label="Tutup menu"
          >
            <X className="h-5 w-5" />
          </button>

          <button
            type="button"
            onClick={() => setSidebarCollapsed((v) => !v)}
            title={sidebarCollapsed ? 'Buka penuh side menu' : 'Perkecil side menu'}
            aria-label={sidebarCollapsed ? 'Buka penuh side menu' : 'Perkecil side menu'}
            className="hidden lg:flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white"
          >
            {sidebarCollapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          </button>
        </div>

        {/* Status Sinkron & Konektivitas Database Real-Time Khusus Admin */}
        {!sidebarCollapsed && user.Role === 'Admin' && (
          <div className="px-3 pt-3">
            <div className="rounded-xl border border-white/15 bg-white/5 p-3 text-[11px] space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-200">Database Spreadsheet</span>
                <span
                  className={`inline-flex items-center gap-1 font-bold ${
                    spreadsheetOnline ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`h-1.5 w-1.5 rounded-full ${
                      spreadsheetOnline ? 'bg-emerald-400' : 'bg-rose-400'
                    }`}
                  />
                  {spreadsheetOnline ? 'Online' : 'Offline'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 text-[10px]">
                <span className="text-slate-300">Status Sinkronisasi</span>
                <span
                  className={`font-bold ${
                    totalPendingSync > 0
                      ? 'text-amber-300'
                      : syncStatus === 'Sukses'
                        ? 'text-emerald-300'
                        : syncStatus === 'Gagal'
                          ? 'text-rose-300'
                          : 'text-amber-300'
                  }`}
                >
                  {totalPendingSync > 0 ? `Antrean (${totalPendingSync})` : syncStatus}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 text-[10px] text-slate-300">
                <span className="font-mono tabular-nums truncate">{formattedSyncTime}</span>
                <span className="shrink-0">
                  {lastConnectivityTime !== '-'
                    ? `Cek ${lastConnectivityTime}`
                    : syncInterval > 0
                      ? `Auto: ${syncInterval}m`
                      : 'Manual'}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Navigation Links (Reordered: Dashboard, Data Siswa, Data Guru, Data Kelas, Laporan, Buku Panduan) */}
        <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-1">
          {mainNavItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            const displayLabel = item.id === 'izin' && user.Role === 'Ortu' ? 'Ajukan Izin Anak' : item.label;
            return (
              <button
                key={item.id}
                type="button"
                title={displayLabel}
                onClick={() => {
                  setActiveTab(item.id);
                  setSidebarOpen(false);
                }}
                className={`flex w-full min-h-[42px] items-center gap-3 rounded-xl px-3 py-2 text-xs font-semibold transition ${
                  sidebarCollapsed ? 'lg:justify-center lg:px-0' : ''
                } ${
                  active
                    ? 'bg-[#D4AF37] text-[#11295B] shadow-sm'
                    : 'text-slate-200 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {!sidebarCollapsed && <span className="truncate flex-1 text-left">{displayLabel}</span>}
                {!sidebarCollapsed && item.id === 'notifikasi' && parentUnreadCount > 0 && (
                  <span className="ml-auto rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-extrabold text-white tabular-nums">
                    {parentUnreadCount > 99 ? '99+' : parentUnreadCount}
                  </span>
                )}
              </button>
            );
          })}

          {/* Admin Pengaturan Group (Dedicated Sub-Menus inside Side Menu Pengaturan) */}
          {settingsNavItems.length > 0 && (
            <div className="pt-2 mt-2 border-t border-white/10 space-y-1">
              {!sidebarCollapsed ? (
                <button
                  type="button"
                  onClick={() => setSettingsGroupOpen((o) => !o)}
                  className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-[11px] font-bold uppercase tracking-wider text-[#FCD34D] hover:bg-white/5"
                >
                  <span>Pengaturan</span>
                  {settingsGroupOpen ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                </button>
              ) : null}

              {(sidebarCollapsed || settingsGroupOpen) &&
                settingsNavItems.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      title={item.label}
                      onClick={() => {
                        setActiveTab(item.id);
                        setSidebarOpen(false);
                      }}
                      className={`flex w-full min-h-[40px] items-center gap-3 rounded-xl px-3 py-2 text-xs font-semibold transition ${
                        sidebarCollapsed ? 'lg:justify-center lg:px-0' : 'pl-4'
                      } ${
                        active
                          ? 'bg-[#D4AF37] text-[#11295B] shadow-sm'
                          : 'text-slate-200 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                    </button>
                  );
                })}
            </div>
          )}
        </nav>

        {/* Bottom Pinned Area: Tentang Aplikasi */}
        <div className="border-t border-white/10 p-3 space-y-2">
          {bottomNavItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                title={item.label}
                onClick={() => {
                  setActiveTab(item.id);
                  setSidebarOpen(false);
                }}
                className={`flex w-full min-h-[42px] items-center gap-3 rounded-xl px-3 py-2 text-xs font-semibold transition ${
                  sidebarCollapsed ? 'lg:justify-center lg:px-0' : ''
                } ${
                  active
                    ? 'bg-[#D4AF37] text-[#11295B] shadow-sm'
                    : 'bg-white/5 text-slate-200 hover:bg-white/15 hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 pb-20 lg:pb-0">
        {/* Top Bar with Kirim Data / Tarik Data & Top-Right User Profile Dropdown */}
        <header className="sticky top-0 z-30 flex items-center justify-between gap-2 sm:gap-4 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 px-3 py-2.5 backdrop-blur-md sm:px-6">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Buka menu navigasi"
            >
              <Menu className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => setSidebarCollapsed((v) => !v)}
              title={sidebarCollapsed ? 'Tampilkan label sidebar' : 'Perkecil sidebar'}
              className="hidden lg:flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {sidebarCollapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
            </button>
            <div className="min-w-0">
              <h1 className="font-display text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
                {activeNavObj?.label || 'Dashboard'}
              </h1>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate flex items-center gap-1.5">
                <span>{roleDisplayName[user.Role]}</span>
                <span>&middot;</span>
                <span className="font-bold text-[#1E3A8A] dark:text-[#D4AF37] bg-amber-100/60 dark:bg-amber-950/40 px-1.5 py-0.5 rounded text-[10px]">
                  TP {settings?.Tahun_Ajaran || '2025/2026'} ({settings?.Semester || 'Gasal'})
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {/* Google Sheets Real-time Connectivity Indicator (Auto-check every 1 minute) */}
            <button
              type="button"
              disabled={syncBusy}
              onClick={() => {
                if (!isOnline) {
                  setTopSyncNotice(
                    'Perangkat Offline. Data presensi & fingerprint tersimpan lokal dan akan otomatis terkirim saat online.'
                  );
                  return;
                }
                void refreshConnectivity().then((latest) => {
                  const onlineNow = latest ? latest.Spreadsheet_Online !== false : spreadsheetOnline;
                  if (onlineNow && totalPendingSync > 0 && canManualPushSync) {
                    void handleTransferData('push');
                  } else {
                    setTopSyncNotice(
                      onlineNow
                        ? `Database Spreadsheet: Online (dicek otomatis tiap 1 menit${
                            totalPendingSync > 0 ? ` · ${totalPendingSync} antrean sinkron` : ''
                          }).`
                        : 'Database Spreadsheet: Offline / belum terjangkau. Sistem memeriksa koneksi setiap 1 menit.'
                    );
                  }
                });
              }}
              title={
                spreadsheetOnline
                  ? `Database Spreadsheet: Online · Cek terakhir ${lastConnectivityTime} WIB (${formattedSyncTime})`
                  : `Database Spreadsheet: Offline${!isOnline ? ' (Perangkat Offline)' : ''}${totalPendingSync > 0 ? ` · ${totalPendingSync} antrean` : ''}`
              }
              aria-label={
                spreadsheetOnline
                  ? 'Status Koneksi Database Spreadsheet: Online'
                  : 'Status Koneksi Database Spreadsheet: Offline'
              }
              className={`inline-flex h-9 sm:h-10 items-center gap-1.5 rounded-xl border px-2.5 text-[11px] font-bold transition whitespace-nowrap shrink-0 ${
                !spreadsheetOnline
                  ? 'border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/50'
                  : isSheetsPendingSync
                    ? 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50'
                    : 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/40'
              }`}
            >
              {syncBusy ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin shrink-0" />
              ) : !spreadsheetOnline ? (
                <CloudOff className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <Cloud className="h-3.5 w-3.5 shrink-0" />
              )}
              <span
                aria-hidden="true"
                className={`h-2 w-2 rounded-full shrink-0 ${
                  !spreadsheetOnline
                    ? 'bg-rose-500 animate-pulse'
                    : totalPendingSync > 0
                      ? 'bg-amber-500 animate-pulse'
                      : 'bg-emerald-500'
                }`}
              />
              <span className="hidden sm:inline">
                {!spreadsheetOnline
                  ? `Offline${totalPendingSync > 0 ? ` (${totalPendingSync})` : ''}`
                  : totalPendingSync > 0
                    ? `Online · Sync (${totalPendingSync})`
                    : 'Online'}
              </span>
              <span className="sm:hidden">
                {!spreadsheetOnline ? 'Offline' : 'Online'}
              </span>
            </button>

            {/* Role-Specific Quick Action Buttons */}
            {user.Role === 'Admin' && (
              <>
                <button
                  type="button"
                  disabled={syncBusy}
                  onClick={() => void handleTransferData('push')}
                  title="Kirim Data ke Database Spreadsheet"
                  aria-label="Kirim Data ke Database Spreadsheet"
                  className="inline-flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-xl border border-[#1E3A8A]/25 dark:border-[#D4AF37]/40 bg-[#1E3A8A] dark:bg-[#D4AF37] text-white dark:text-[#11295B] hover:opacity-95 disabled:opacity-50 transition"
                >
                  <CloudUpload className={`h-4 w-4 shrink-0 ${syncBusy ? 'animate-pulse' : ''}`} />
                </button>
                <button
                  type="button"
                  disabled={syncBusy}
                  onClick={() => void handleTransferData('pull')}
                  title="Tarik Data dari Database Spreadsheet"
                  aria-label="Tarik Data dari Database Spreadsheet"
                  className="inline-flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 transition"
                >
                  <CloudDownload className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('scan-gerbang')}
                  title="Scan Barcode & Fingerprint"
                  aria-label="Scan Barcode & Fingerprint"
                  className={`hidden sm:inline-flex h-10 w-10 items-center justify-center rounded-xl border transition ${
                    activeTab === 'scan-gerbang'
                      ? 'border-[#1E3A8A] bg-[#1E3A8A] text-[#D4AF37] dark:border-[#D4AF37] dark:bg-[#D4AF37] dark:text-[#11295B]'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
                  }`}
                >
                  <QrCode className="h-4 w-4 shrink-0" />
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('pengaturan')}
                  title="Pengaturan Sekolah & Sistem"
                  aria-label="Pengaturan Sekolah & Sistem"
                  className={`inline-flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-xl border transition ${
                    activeTab.startsWith('pengaturan')
                      ? 'border-[#1E3A8A] bg-[#1E3A8A] text-[#D4AF37] dark:border-[#D4AF37] dark:bg-[#D4AF37] dark:text-[#11295B]'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
                  }`}
                >
                  <Settings className="h-4 w-4 shrink-0" />
                </button>
              </>
            )}

            {user.Role === 'Kepsek' && (
              <>
                <button
                  type="button"
                  disabled={syncBusy}
                  onClick={() => void handleTransferData('pull')}
                  title="Tarik Data Terbaru"
                  aria-label="Tarik Data Terbaru"
                  className="inline-flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 transition"
                >
                  <CloudDownload className={`h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400 ${syncBusy ? 'animate-pulse' : ''}`} />
                </button>
                {hasPermission('approve_izin_guru') && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('izin-guru')}
                    title="Approve Izin Guru"
                    aria-label="Approve Izin Guru"
                    className={`inline-flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-xl border transition ${
                      activeTab === 'izin-guru'
                        ? 'border-[#1E3A8A] bg-[#1E3A8A] text-[#D4AF37] dark:border-[#D4AF37] dark:bg-[#D4AF37] dark:text-[#11295B]'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
                    }`}
                  >
                    <FileCheck2 className="h-4 w-4 shrink-0" />
                  </button>
                )}
                {canViewReports && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('laporan')}
                    title="Laporan Sekolah"
                    aria-label="Laporan Sekolah"
                    className={`inline-flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-xl border transition ${
                      activeTab === 'laporan'
                        ? 'border-[#1E3A8A] bg-[#1E3A8A] text-[#D4AF37] dark:border-[#D4AF37] dark:bg-[#D4AF37] dark:text-[#11295B]'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
                    }`}
                  >
                    <FileBarChart2 className="h-4 w-4 shrink-0" />
                  </button>
                )}
              </>
            )}

            {user.Role === 'WKS' && (
              <>
                <button
                  type="button"
                  onClick={() => setActiveTab('scan-gerbang')}
                  title="Scan Barcode & Fingerprint"
                  aria-label="Scan Barcode & Fingerprint"
                  className={`inline-flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-xl border transition ${
                    activeTab === 'scan-gerbang'
                      ? 'border-[#1E3A8A] bg-[#1E3A8A] text-[#D4AF37] dark:border-[#D4AF37] dark:bg-[#D4AF37] dark:text-[#11295B]'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
                  }`}
                >
                  <QrCode className="h-4 w-4 shrink-0" />
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('monitoring-terlambat')}
                  title="Monitoring Siswa Terlambat"
                  aria-label="Monitoring Siswa Terlambat"
                  className={`inline-flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-xl border transition ${
                    activeTab === 'monitoring-terlambat'
                      ? 'border-[#1E3A8A] bg-[#1E3A8A] text-[#D4AF37] dark:border-[#D4AF37] dark:bg-[#D4AF37] dark:text-[#11295B]'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-amber-600 dark:text-amber-400 hover:bg-slate-50 dark:hover:bg-slate-700'
                  }`}
                >
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                </button>
                {hasPermission('manage_pelanggaran') && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('pelanggaran')}
                    title="Data Pelanggaran Siswa"
                    aria-label="Data Pelanggaran Siswa"
                    className={`hidden sm:inline-flex h-10 w-10 items-center justify-center rounded-xl border transition ${
                      activeTab === 'pelanggaran'
                        ? 'border-[#1E3A8A] bg-[#1E3A8A] text-[#D4AF37] dark:border-[#D4AF37] dark:bg-[#D4AF37] dark:text-[#11295B]'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
                    }`}
                  >
                    <ClipboardList className="h-4 w-4 shrink-0" />
                  </button>
                )}
                {canViewReports && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('laporan')}
                    title="Laporan Kesiswaan"
                    aria-label="Laporan Kesiswaan"
                    className={`inline-flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-xl border transition ${
                      activeTab === 'laporan'
                        ? 'border-[#1E3A8A] bg-[#1E3A8A] text-[#D4AF37] dark:border-[#D4AF37] dark:bg-[#D4AF37] dark:text-[#11295B]'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
                    }`}
                  >
                    <FileBarChart2 className="h-4 w-4 shrink-0" />
                  </button>
                )}
              </>
            )}

            {user.Role === 'Walas' && (
              <>
                <button
                  type="button"
                  onClick={() => setActiveTab('scan-gerbang')}
                  title="Scan Barcode & Fingerprint"
                  aria-label="Scan Barcode & Fingerprint"
                  className={`inline-flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-xl border transition ${
                    activeTab === 'scan-gerbang'
                      ? 'border-[#1E3A8A] bg-[#1E3A8A] text-[#D4AF37] dark:border-[#D4AF37] dark:bg-[#D4AF37] dark:text-[#11295B]'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
                  }`}
                >
                  <QrCode className="h-4 w-4 shrink-0" />
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('absensi-kelas')}
                  title={guru?.Kelas_Wali ? `Absensi Kelas ${guru.Kelas_Wali}` : 'Absensi Kelas Saya'}
                  aria-label={guru?.Kelas_Wali ? `Absensi Kelas ${guru.Kelas_Wali}` : 'Absensi Kelas Saya'}
                  className={`inline-flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-xl border transition ${
                    activeTab === 'absensi-kelas'
                      ? 'border-[#1E3A8A] bg-[#1E3A8A] text-[#D4AF37] dark:border-[#D4AF37] dark:bg-[#D4AF37] dark:text-[#11295B]'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
                  }`}
                >
                  <CalendarCheck2 className="h-4 w-4 shrink-0" />
                </button>
                {hasPermission('approve_izin_siswa') && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('izin-kelas')}
                    title="Izin Kelas Saya"
                    aria-label="Izin Kelas Saya"
                    className={`hidden sm:inline-flex h-10 w-10 items-center justify-center rounded-xl border transition ${
                      activeTab === 'izin-kelas'
                        ? 'border-[#1E3A8A] bg-[#1E3A8A] text-[#D4AF37] dark:border-[#D4AF37] dark:bg-[#D4AF37] dark:text-[#11295B]'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
                    }`}
                  >
                    <FileCheck2 className="h-4 w-4 shrink-0" />
                  </button>
                )}
                {hasPermission('send_whatsapp') && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('kirim-laporan')}
                    title="Kirim WhatsApp ke Orang Tua"
                    aria-label="Kirim WhatsApp ke Orang Tua"
                    className={`inline-flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-xl border transition ${
                      activeTab === 'kirim-laporan'
                        ? 'border-[#1E3A8A] bg-[#1E3A8A] text-[#D4AF37] dark:border-[#D4AF37] dark:bg-[#D4AF37] dark:text-[#11295B]'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 hover:bg-slate-50 dark:hover:bg-slate-700'
                    }`}
                  >
                    <Send className="h-4 w-4 shrink-0" />
                  </button>
                )}
                {canViewReports && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('laporan')}
                    title="Laporan Kelas"
                    aria-label="Laporan Kelas"
                    className={`hidden md:inline-flex h-10 w-10 items-center justify-center rounded-xl border transition ${
                      activeTab === 'laporan'
                        ? 'border-[#1E3A8A] bg-[#1E3A8A] text-[#D4AF37] dark:border-[#D4AF37] dark:bg-[#D4AF37] dark:text-[#11295B]'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
                    }`}
                  >
                    <FileBarChart2 className="h-4 w-4 shrink-0" />
                  </button>
                )}
              </>
            )}

            {user.Role === 'Guru_Mapel' && (
              <>
                <button
                  type="button"
                  onClick={() => setActiveTab('scan-gerbang')}
                  title="Scan Barcode & Fingerprint"
                  aria-label="Scan Barcode & Fingerprint"
                  className={`inline-flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-xl border transition ${
                    activeTab === 'scan-gerbang'
                      ? 'border-[#1E3A8A] bg-[#1E3A8A] text-[#D4AF37] dark:border-[#D4AF37] dark:bg-[#D4AF37] dark:text-[#11295B]'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
                  }`}
                >
                  <QrCode className="h-4 w-4 shrink-0" />
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('absensi-mapel')}
                  title="Absensi Per Mapel"
                  aria-label="Absensi Per Mapel"
                  className={`inline-flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-xl border transition ${
                    activeTab === 'absensi-mapel'
                      ? 'border-[#1E3A8A] bg-[#1E3A8A] text-[#D4AF37] dark:border-[#D4AF37] dark:bg-[#D4AF37] dark:text-[#11295B]'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
                  }`}
                >
                  <CalendarCheck2 className="h-4 w-4 shrink-0" />
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('rekap-mapel')}
                  title="Rekap Kelas Diajar"
                  aria-label="Rekap Kelas Diajar"
                  className={`hidden sm:inline-flex h-10 w-10 items-center justify-center rounded-xl border transition ${
                    activeTab === 'rekap-mapel'
                      ? 'border-[#1E3A8A] bg-[#1E3A8A] text-[#D4AF37] dark:border-[#D4AF37] dark:bg-[#D4AF37] dark:text-[#11295B]'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
                  }`}
                >
                  <BarChart3 className="h-4 w-4 shrink-0" />
                </button>
                {canViewReports && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('laporan')}
                    title="Laporan Mapel"
                    aria-label="Laporan Mapel"
                    className={`inline-flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-xl border transition ${
                      activeTab === 'laporan'
                        ? 'border-[#1E3A8A] bg-[#1E3A8A] text-[#D4AF37] dark:border-[#D4AF37] dark:bg-[#D4AF37] dark:text-[#11295B]'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
                    }`}
                  >
                    <FileBarChart2 className="h-4 w-4 shrink-0" />
                  </button>
                )}
              </>
            )}

            {user.Role === 'Siswa' && (
              <>
                <button
                  type="button"
                  onClick={() => setActiveTab('izin')}
                  title="Ajukan Izin / Sakit"
                  aria-label="Ajukan Izin / Sakit"
                  className={`inline-flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-xl border transition ${
                    activeTab === 'izin'
                      ? 'border-[#1E3A8A] bg-[#1E3A8A] text-[#D4AF37] dark:border-[#D4AF37] dark:bg-[#D4AF37] dark:text-[#11295B]'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
                  }`}
                >
                  <FileCheck2 className="h-4 w-4 shrink-0" />
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('riwayat')}
                  title="Riwayat Absen"
                  aria-label="Riwayat Absen"
                  className={`inline-flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-xl border transition ${
                    activeTab === 'riwayat'
                      ? 'border-[#1E3A8A] bg-[#1E3A8A] text-[#D4AF37] dark:border-[#D4AF37] dark:bg-[#D4AF37] dark:text-[#11295B]'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
                  }`}
                >
                  <CalendarCheck2 className="h-4 w-4 shrink-0" />
                </button>
                {canViewReports && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('laporan')}
                    title="Laporan Kehadiran Saya"
                    aria-label="Laporan Kehadiran Saya"
                    className={`inline-flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-xl border transition ${
                      activeTab === 'laporan'
                        ? 'border-[#1E3A8A] bg-[#1E3A8A] text-[#D4AF37] dark:border-[#D4AF37] dark:bg-[#D4AF37] dark:text-[#11295B]'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
                    }`}
                  >
                    <FileBarChart2 className="h-4 w-4 shrink-0" />
                  </button>
                )}
              </>
            )}

            {user.Role === 'Ortu' && (
              <>
                <button
                  type="button"
                  onClick={() => setActiveTab('izin')}
                  title="Ajukan Izin / Sakit Anak"
                  aria-label="Ajukan Izin / Sakit Anak"
                  className={`inline-flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-xl border transition ${
                    activeTab === 'izin'
                      ? 'border-[#1E3A8A] bg-[#1E3A8A] text-[#D4AF37] dark:border-[#D4AF37] dark:bg-[#D4AF37] dark:text-[#11295B]'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
                  }`}
                >
                  <FileCheck2 className="h-4 w-4 shrink-0" />
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('notifikasi')}
                  title="Notifikasi Kehadiran HP"
                  aria-label="Notifikasi Kehadiran HP"
                  className={`relative inline-flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-xl border transition ${
                    activeTab === 'notifikasi'
                      ? 'border-[#1E3A8A] bg-[#1E3A8A] text-[#D4AF37] dark:border-[#D4AF37] dark:bg-[#D4AF37] dark:text-[#11295B]'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
                  }`}
                >
                  <Bell className="h-4 w-4 shrink-0" />
                  {parentUnreadCount > 0 && (
                    <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-600 px-1 text-[9px] font-extrabold text-white tabular-nums">
                      {parentUnreadCount > 9 ? '9+' : parentUnreadCount}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('riwayat')}
                  title="Riwayat Absen Anak"
                  aria-label="Riwayat Absen Anak"
                  className={`inline-flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-xl border transition ${
                    activeTab === 'riwayat'
                      ? 'border-[#1E3A8A] bg-[#1E3A8A] text-[#D4AF37] dark:border-[#D4AF37] dark:bg-[#D4AF37] dark:text-[#11295B]'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
                  }`}
                >
                  <CalendarCheck2 className="h-4 w-4 shrink-0" />
                </button>
                {canViewReports && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('laporan')}
                    title="Laporan Kehadiran Anak"
                    aria-label="Laporan Kehadiran Anak"
                    className={`inline-flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-xl border transition ${
                      activeTab === 'laporan'
                        ? 'border-[#1E3A8A] bg-[#1E3A8A] text-[#D4AF37] dark:border-[#D4AF37] dark:bg-[#D4AF37] dark:text-[#11295B]'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
                    }`}
                  >
                    <FileBarChart2 className="h-4 w-4 shrink-0" />
                  </button>
                )}
              </>
            )}

            <button
              type="button"
              onClick={toggleTheme}
              title={theme === 'dark' ? 'Ubah ke Tema Terang' : 'Ubah ke Tema Gelap'}
              aria-label={theme === 'dark' ? 'Ubah ke Tema Terang' : 'Ubah ke Tema Gelap'}
              className="inline-flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition"
            >
              {theme === 'dark' ? (
                <Sun className="h-4 w-4 text-[#D4AF37]" />
              ) : (
                <Moon className="h-4 w-4 text-[#1E3A8A]" />
              )}
            </button>

            {/* Top-Right Account Identity Pill & Dropdown Menu */}
            <div className="relative" ref={profileDropdownRef}>
              <button
                type="button"
                onClick={() => setProfileMenuOpen((v) => !v)}
                title={`${user.Nama_Lengkap} (${accountSubtitle})`}
                aria-label={`Menu Akun ${user.Nama_Lengkap}`}
                className="inline-flex h-9 sm:h-10 items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-1.5 sm:px-2.5 hover:bg-slate-50 dark:hover:bg-slate-700 transition"
                aria-expanded={profileMenuOpen}
                aria-haspopup="menu"
              >
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#1E3A8A] text-[11px] font-extrabold text-[#D4AF37] shrink-0">
                  {initials || <User className="h-3.5 w-3.5" />}
                </span>
                <span className="hidden md:flex flex-col items-start text-left leading-tight min-w-0">
                  <span className="text-[11px] font-bold text-slate-900 dark:text-white truncate max-w-[135px]">
                    {user.Nama_Lengkap}
                  </span>
                  <span className="text-[10px] font-medium text-[#1E3A8A] dark:text-[#D4AF37] truncate max-w-[135px]">
                    {accountSubtitle}
                  </span>
                </span>
                <ChevronDown className="hidden sm:block h-3.5 w-3.5 text-slate-400 shrink-0" />
              </button>

              {profileMenuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 mt-2 w-72 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl overflow-hidden z-50"
                >
                  <div className="bg-[#11295B] px-4 py-3.5 text-white">
                    <div className="flex items-center gap-3">
                      <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#D4AF37] text-xs font-extrabold text-[#11295B] shrink-0">
                        {initials || 'ST'}
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-bold truncate">{user.Nama_Lengkap}</p>
                        <p className="text-[11px] text-[#FCD34D] truncate">{roleDisplayName[user.Role]}</p>
                      </div>
                    </div>
                    <p className="mt-2 text-[10px] font-mono text-slate-300 truncate">
                      {user.Role === 'Siswa'
                        ? `NISN: ${siswa?.NISN || user.NISN_NIP_Terkait || '-'} • Kelas ${siswa?.Kelas || '-'}`
                        : user.Role === 'Ortu'
                          ? `Anak: ${siswa?.Nama || '-'} • Kelas ${siswa?.Kelas || '-'}`
                          : user.Role === 'Walas'
                            ? `NIP: ${user.NISN_NIP_Terkait || '-'} • Wali Kelas ${guru?.Kelas_Wali || '-'}`
                            : user.Role === 'Guru_Mapel'
                              ? `NIP: ${user.NISN_NIP_Terkait || '-'} • ${guru?.Mata_Pelajaran || 'Mapel'}`
                              : `ID: ${user.Username}${user.NISN_NIP_Terkait ? ` • ${user.NISN_NIP_Terkait}` : ''}`}
                    </p>
                  </div>

                  <div className="p-2 space-y-1 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        setPwFeedback(null);
                        setProfileModalOpen(true);
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 font-semibold text-[#1E3A8A] dark:text-[#D4AF37] bg-[#1E3A8A]/5 dark:bg-[#D4AF37]/10 hover:bg-[#1E3A8A]/10 dark:hover:bg-[#D4AF37]/20"
                    >
                      <KeyRound className="h-4 w-4 shrink-0" />
                      <span>Profil Saya &amp; Reset Password</span>
                    </button>

                    {(user.Role === 'Siswa' || user.Role === 'Ortu') && (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab('profil');
                          setProfileMenuOpen(false);
                        }}
                        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <User className="h-4 w-4 text-[#1E3A8A] dark:text-[#D4AF37]" />
                        <span>{user.Role === 'Ortu' ? 'Data Anak & Orang Tua' : 'Data Profil Siswa'}</span>
                      </button>
                    )}

                    {canScanGate && (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab('scan-gerbang');
                          setProfileMenuOpen(false);
                        }}
                        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <QrCode className="h-4 w-4 text-[#1E3A8A] dark:text-[#D4AF37]" />
                        <span>Scan Barcode &amp; Fingerprint</span>
                      </button>
                    )}

                    {user.Role === 'Admin' && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setActiveTab('pengaturan-users');
                            setProfileMenuOpen(false);
                          }}
                          className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <ShieldCheck className="h-4 w-4 text-[#1E3A8A] dark:text-[#D4AF37]" />
                          <span>Manajemen User &amp; Role</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setActiveTab('pengaturan');
                            setProfileMenuOpen(false);
                          }}
                          className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Settings className="h-4 w-4 text-[#1E3A8A] dark:text-[#D4AF37]" />
                          <span>Pengaturan Sekolah &amp; Sistem</span>
                        </button>
                      </>
                    )}

                    {user.Role === 'Kepsek' && hasPermission('approve_izin_guru') && (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab('izin-guru');
                          setProfileMenuOpen(false);
                        }}
                        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <FileCheck2 className="h-4 w-4 text-[#1E3A8A] dark:text-[#D4AF37]" />
                        <span>Approve Izin Guru</span>
                      </button>
                    )}

                    {user.Role === 'WKS' && (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab('monitoring-terlambat');
                          setProfileMenuOpen(false);
                        }}
                        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                        <span>Monitoring Siswa Terlambat</span>
                      </button>
                    )}

                    {user.Role === 'Walas' && (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab('absensi-kelas');
                          setProfileMenuOpen(false);
                        }}
                        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <CalendarCheck2 className="h-4 w-4 text-[#1E3A8A] dark:text-[#D4AF37]" />
                        <span>{guru?.Kelas_Wali ? `Absensi Kelas ${guru.Kelas_Wali}` : 'Absensi Kelas Saya'}</span>
                      </button>
                    )}

                    {user.Role === 'Guru_Mapel' && (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab('absensi-mapel');
                          setProfileMenuOpen(false);
                        }}
                        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <CalendarCheck2 className="h-4 w-4 text-[#1E3A8A] dark:text-[#D4AF37]" />
                        <span>Absensi Per Mapel</span>
                      </button>
                    )}

                    {user.Role === 'Siswa' && (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab('izin');
                          setProfileMenuOpen(false);
                        }}
                        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <FileCheck2 className="h-4 w-4 text-[#1E3A8A] dark:text-[#D4AF37]" />
                        <span>Ajukan Izin / Sakit</span>
                      </button>
                    )}

                    {user.Role === 'Ortu' && (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab('notifikasi');
                          setProfileMenuOpen(false);
                        }}
                        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Bell className="h-4 w-4 text-[#1E3A8A] dark:text-[#D4AF37]" />
                        <span>Notifikasi Kehadiran HP</span>
                        {parentUnreadCount > 0 && (
                          <span className="ml-auto rounded-full bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums">
                            {parentUnreadCount}
                          </span>
                        )}
                      </button>
                    )}

                    {canViewReports && (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab('laporan');
                          setProfileMenuOpen(false);
                        }}
                        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <FileBarChart2 className="h-4 w-4 text-[#1E3A8A] dark:text-[#D4AF37]" />
                        <span>
                          {user.Role === 'Siswa'
                            ? 'Laporan Kehadiran Saya'
                            : user.Role === 'Ortu'
                              ? 'Laporan Kehadiran Anak'
                              : 'Halaman Laporan'}
                        </span>
                      </button>
                    )}

                    {canViewGuide && (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab('buku-panduan');
                          setProfileMenuOpen(false);
                        }}
                        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <BookOpen className="h-4 w-4 text-[#1E3A8A] dark:text-[#D4AF37]" />
                        <span>Buku Panduan Lengkap</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('tentang');
                        setProfileMenuOpen(false);
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <Info className="h-4 w-4 text-[#1E3A8A] dark:text-[#D4AF37]" />
                      <span>Tentang Aplikasi</span>
                    </button>

                    <div className="my-1 border-t border-slate-200 dark:border-slate-800" />

                    <button
                      type="button"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        void logout();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                    >
                      <LogOut className="h-4 w-4" />
                      <span>Keluar dari Aplikasi</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Top Sync Quick Notice */}
        {topSyncNotice && (
          <div className="bg-[#1E3A8A] dark:bg-slate-800 px-4 py-2 text-xs font-medium text-white flex items-center justify-between">
            <span>{topSyncNotice}</span>
            <button type="button" onClick={() => setTopSyncNotice('')} className="underline ml-3">
              Tutup
            </button>
          </div>
        )}

        {/* Real-time Parent Attendance Notification Toast */}
        {liveParentToast && user.Role === 'Ortu' && (
          <div className="bg-emerald-600 dark:bg-emerald-700 px-4 py-2.5 text-xs text-white flex flex-wrap items-center justify-between gap-2 shadow-sm">
            <div className="flex items-center gap-2 min-w-0">
              <Bell className="h-4 w-4 shrink-0 text-[#FCD34D]" />
              <span className="font-bold truncate">{liveParentToast.Title}:</span>
              <span className="truncate">{liveParentToast.Message}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('notifikasi');
                  setLiveParentToast(null);
                }}
                className="rounded-lg bg-white px-2.5 py-1 text-[11px] font-bold text-emerald-800 hover:bg-emerald-50"
              >
                Lihat Notifikasi
              </button>
              <button
                type="button"
                onClick={() => setLiveParentToast(null)}
                className="rounded-lg p-1 hover:bg-white/15"
                aria-label="Tutup notifikasi"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Connectivity / Offline Sync Banner */}
        {(!isOnline || offlineSyncCount > 0) && (
          <div
            className={`px-4 py-2 text-xs font-medium flex items-center gap-2 ${
              !isOnline ? 'bg-amber-500 text-white' : 'bg-emerald-600 text-white'
            }`}
          >
            <WifiOff className="h-4 w-4 shrink-0" />
            <span>
              {!isOnline
                ? 'Mode Offline — Presensi disimpan di perangkat dan akan auto-sync saat online kembali.'
                : `${offlineSyncCount} presensi offline berhasil disinkronkan otomatis ke server.`}
            </span>
          </div>
        )}

        <main className="mx-auto w-full max-w-7xl flex-1 p-3 sm:p-6">
          <RoleGuard
            userRole={user.Role}
            allowedRoles={allowedRolesForTab}
            onBackToHome={() => setActiveTab(defaultTab)}
          >
            {activeTab === 'scan-gerbang' ? (
              <GateOfficerScanner onNavigate={setActiveTab} />
            ) : activeTab === 'laporan' ? (
              <LaporanView roleMode={user.Role} />
            ) : activeTab === 'buku-panduan' ? (
              <BukuPanduanView username={user.Username} />
            ) : activeTab === 'tentang' ? (
              <AboutView />
            ) : user.Role === 'Admin' ? (
              <AdminDashboard
                activeTab={activeTab}
                onOpenDocs={() => setActiveTab('buku-panduan')}
                onNavigate={setActiveTab}
              />
            ) : user.Role === 'Kepsek' || user.Role === 'WKS' ? (
              <LeadershipDashboard
                activeTab={activeTab}
                roleMode={user.Role}
                onNavigate={setActiveTab}
              />
            ) : user.Role === 'Walas' || user.Role === 'Guru_Mapel' ? (
              <WalasGuruDashboard
                activeTab={activeTab}
                roleMode={user.Role}
                onNavigate={setActiveTab}
              />
            ) : (
              <StudentParentDashboard
                activeTab={activeTab}
                roleMode={user.Role === 'Siswa' ? 'Siswa' : 'Ortu'}
                onNavigate={setActiveTab}
              />
            )}
          </RoleGuard>
        </main>
      </div>

      {/* User Profile & Self-Service Password Reset Modal (Req #14) */}
      {profileModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between bg-[#11295B] px-5 py-4 text-white">
              <div className="flex items-center gap-3 min-w-0">
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#D4AF37] text-xs font-extrabold text-[#11295B] shrink-0">
                  {initials || 'ST'}
                </span>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold truncate">Profil Pengguna &amp; Reset Password</h3>
                  <p className="text-[11px] text-[#FCD34D] truncate">{roleDisplayName[user.Role]}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setProfileModalOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-200 hover:bg-white/15"
                aria-label="Tutup profil"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-5 space-y-5 max-h-[80vh] overflow-y-auto">
              {/* Profile Details */}
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-4 text-xs space-y-2">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">Nama Lengkap</span>
                  <span className="font-bold text-slate-900 dark:text-white text-right">{user.Nama_Lengkap}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">Username Login</span>
                  <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">{user.Username}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">Peran Sistem (Role)</span>
                  <span className="font-bold text-[#1E3A8A] dark:text-[#D4AF37]">{roleDisplayName[user.Role]}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">NISN / NIP Terkait</span>
                  <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                    {user.NISN_NIP_Terkait || '-'}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">Nomor HP / WhatsApp</span>
                  <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                    {user.No_HP || '-'}
                  </span>
                </div>
                {siswa && (
                  <div className="flex justify-between gap-2 pt-1 border-t border-slate-200 dark:border-slate-700">
                    <span className="text-slate-500 dark:text-slate-400">
                      {user.Role === 'Ortu' ? 'Data Siswa (Anak)' : 'Kelas'}
                    </span>
                    <span className="font-semibold text-slate-800 dark:text-slate-200 text-right">
                      {user.Role === 'Ortu' ? `${siswa.Nama} (${siswa.Kelas})` : siswa.Kelas}
                    </span>
                  </div>
                )}
                {guru && (
                  <div className="flex justify-between gap-2 pt-1 border-t border-slate-200 dark:border-slate-700">
                    <span className="text-slate-500 dark:text-slate-400">Jabatan / Mapel</span>
                    <span className="font-semibold text-slate-800 dark:text-slate-200 text-right">
                      {guru.Role_Guru} {guru.Kelas_Wali ? `(${guru.Kelas_Wali})` : ''} &middot; {guru.Mata_Pelajaran || '-'}
                    </span>
                  </div>
                )}
              </div>

              {/* Editable Parent WhatsApp for Siswa & Ortu */}
              {(user.Role === 'Siswa' || user.Role === 'Ortu') && siswa && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setSelfWaBusy(true);
                    setPwFeedback(null);
                    try {
                      const res = await apiFetch<{ message: string; noHpOrtu: string }>(
                        '/api/siswa/my-parent-whatsapp',
                        {
                          method: 'PUT',
                          body: JSON.stringify({ No_HP_Ortu: selfWaPhone }),
                        }
                      );
                      setSelfWaPhone(res.noHpOrtu);
                      await refreshMe();
                      setPwFeedback({ type: 'ok', text: res.message });
                    } catch (err) {
                      setPwFeedback({
                        type: 'err',
                        text: err instanceof Error ? err.message : 'Gagal memperbarui No. WhatsApp orang tua.',
                      });
                    } finally {
                      setSelfWaBusy(false);
                    }
                  }}
                  className="rounded-2xl border border-blue-200 dark:border-blue-800/70 bg-blue-50/50 dark:bg-blue-950/30 p-4 text-xs space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-bold text-[#1E3A8A] dark:text-[#D4AF37]">
                      <MessageSquare className="h-4 w-4" />
                      <span>Ubah No. WhatsApp Orang Tua</span>
                    </span>
                    <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                      {siswa.No_HP_Ortu || '-'}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="tel"
                      value={selfWaPhone}
                      onChange={(e) => setSelfWaPhone(e.target.value)}
                      placeholder="081234567890 atau 6281234567890"
                      className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
                      required
                    />
                    <button
                      type="submit"
                      disabled={selfWaBusy || !selfWaPhone.trim()}
                      className="shrink-0 rounded-xl bg-[#1E3A8A] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#172e6e] disabled:opacity-50 transition"
                    >
                      {selfWaBusy ? 'Menyimpan...' : 'Simpan WA'}
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300">
                    Perubahan langsung tersimpan ke data Siswa &amp; akun Orang Tua di database serta Google Sheets.
                  </p>
                </form>
              )}

              {/* Biometric FaceID / TouchID Registration Section */}
              <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/60 dark:bg-emerald-950/30 p-4 text-xs space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 font-bold text-emerald-900 dark:text-emerald-300">
                    <Fingerprint className="h-4 w-4 text-emerald-600" />
                    <span>Login Biometrik (FaceID / TouchID)</span>
                  </span>
                  <span className="rounded bg-emerald-600 px-2 py-0.5 text-[9px] font-bold text-white">Opsional</span>
                </div>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                  Daftarkan sensor biometrik perangkat ini untuk login lebih cepat tanpa mengetik kata sandi.
                </p>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      if (!window.isSecureContext) {
                        setPwFeedback({
                          type: 'err',
                          text: 'Biometrik WebAuthn memerlukan HTTPS atau localhost. Buka lewat HTTPS/localhost untuk mendaftarkan FaceID/TouchID.',
                        });
                        return;
                      }
                      if (!window.PublicKeyCredential) {
                        setPwFeedback({
                          type: 'err',
                          text: 'Peramban ini tidak mendukung WebAuthn biometrik.',
                        });
                        return;
                      }
                      const chalRes = await apiFetch<{ challengeId: string; challenge: string }>(
                        '/api/auth/webauthn/challenge',
                        { method: 'POST', body: JSON.stringify({ username: user.Username }) }
                      );
                      const challengeBytes = base64UrlToUint8Array(chalRes.challenge);
                      const userIdBytes = new TextEncoder().encode(`STAR-USER-${user.Username}`);
                      const credential = (await navigator.credentials.create({
                        publicKey: {
                          challenge: challengeBytes,
                          rp: { name: 'STAR Biometric Login' },
                          user: {
                            id: userIdBytes,
                            name: user.Username,
                            displayName: user.Nama_Lengkap,
                          },
                          pubKeyCredParams: [
                            { type: 'public-key', alg: -7 },
                            { type: 'public-key', alg: -257 },
                          ],
                          authenticatorSelection: {
                            authenticatorAttachment: 'platform',
                            userVerification: 'required',
                            residentKey: 'preferred',
                          },
                          timeout: 45000,
                          attestation: 'none',
                        },
                      })) as PublicKeyCredential | null;

                      if (!credential || !credential.rawId) {
                        setPwFeedback({ type: 'err', text: 'Pendaftaran biometrik dibatalkan.' });
                        return;
                      }

                      const credentialId = arrayBufferToBase64Url(credential.rawId);
                      const pubKeyBytes = credential.response && 'getPublicKey' in credential.response && typeof (credential.response as any).getPublicKey === 'function'
                        ? (credential.response as any).getPublicKey()
                        : new ArrayBuffer(0);
                      const publicKeyBase64 = arrayBufferToBase64Url(pubKeyBytes);

                      await apiFetch('/api/auth/webauthn/register', {
                        method: 'POST',
                        body: JSON.stringify({
                          challengeId: chalRes.challengeId,
                          credentialId,
                          publicKeyBase64,
                        }),
                      });

                      setPwFeedback({
                        type: 'ok',
                        text: 'Biometrik FaceID / TouchID berhasil didaftarkan! Anda sekarang dapat masuk menggunakan biometrik.',
                      });
                    } catch (err) {
                      setPwFeedback({
                        type: 'err',
                        text: err instanceof Error ? err.message : 'Gagal mendaftarkan biometrik.',
                      });
                    }
                  }}
                  className="w-full flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 font-bold text-white hover:bg-emerald-700 transition"
                >
                  <Fingerprint className="h-4 w-4" />
                  <span>Daftarkan FaceID / TouchID Perangkat Ini</span>
                </button>
              </div>

              {/* Digital Signature Section for Kepsek, WKS, Walas & Guru Mapel */}
              {(user.Role === 'Kepsek' || user.Role === 'WKS' || user.Role === 'Walas' || user.Role === 'Guru_Mapel') && (
                <div className="rounded-2xl border border-[#1E3A8A]/20 dark:border-[#D4AF37]/30 bg-slate-50/80 dark:bg-slate-800/50 p-4 text-xs space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-bold text-[#1E3A8A] dark:text-[#D4AF37]">
                      <PenTool className="h-4 w-4" />
                      <span>Tanda Tangan Digital Cetak Laporan</span>
                    </span>
                    <span className="rounded-md bg-[#1E3A8A]/10 dark:bg-[#D4AF37]/15 px-2 py-0.5 text-[10px] font-bold text-[#1E3A8A] dark:text-[#D4AF37]">
                      {user.Role === 'Kepsek'
                        ? 'Kepala Sekolah'
                        : user.Role === 'WKS'
                          ? 'WKS Kesiswaan'
                          : user.Role === 'Walas'
                            ? `Walas ${guru?.Kelas_Wali || ''}`
                            : 'Guru Mapel'}
                    </span>
                  </div>
                  <SignatureBuilder
                    compact
                    roleLabel={
                      user.Role === 'Kepsek'
                        ? 'Kepala Sekolah'
                        : user.Role === 'WKS'
                          ? 'Wakil Kepala Sekolah'
                          : user.Role === 'Walas'
                            ? `Wali Kelas (${guru?.Kelas_Wali || '-'})`
                            : 'Guru Mapel'
                    }
                    nama={guru?.Nama_Guru || user.Nama_Lengkap}
                    nip={guru?.NIP || user.NISN_NIP_Terkait || ''}
                    ttdMode={selfTtdMode}
                    ttdImageUrl={selfTtdImageUrl}
                    onChange={(next) => {
                      setSelfTtdMode(next.TTD_Mode);
                      setSelfTtdImageUrl(next.TTD_Image_URL);
                    }}
                  />
                  <button
                    type="button"
                    disabled={selfTtdBusy}
                    onClick={async () => {
                      setSelfTtdBusy(true);
                      setPwFeedback(null);
                      try {
                        await apiFetch('/api/guru/my-signature', {
                          method: 'PUT',
                          body: JSON.stringify({
                            TTD_Mode: selfTtdMode,
                            TTD_Image_URL: selfTtdImageUrl,
                          }),
                        });
                        await refreshMe();
                        setPwFeedback({
                          type: 'ok',
                          text: 'Tanda tangan digital laporan berhasil disimpan & disinkronkan ke database.',
                        });
                      } catch (err) {
                        setPwFeedback({
                          type: 'err',
                          text: err instanceof Error ? err.message : 'Gagal menyimpan tanda tangan digital.',
                        });
                      } finally {
                        setSelfTtdBusy(false);
                      }
                    }}
                    className="w-full flex items-center justify-center gap-2 rounded-xl bg-[#1E3A8A] px-4 py-2.5 font-bold text-white hover:bg-[#172e6e] disabled:opacity-50 transition"
                  >
                    <CheckCircle2 className="h-4 w-4 text-[#D4AF37]" />
                    <span>{selfTtdBusy ? 'Menyimpan TTD...' : 'Simpan Tanda Tangan Laporan Saya'}</span>
                  </button>
                </div>
              )}

              {/* Change / Reset Password Form */}
              <form onSubmit={handleSelfChangePassword} className="space-y-3">
                <div className="flex items-center gap-2">
                  <KeyRound className="h-4 w-4 text-[#1E3A8A] dark:text-[#D4AF37]" />
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                    Reset / Ganti Password Akun Saya
                  </h4>
                </div>

                {pwFeedback && (
                  <div
                    className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium ${
                      pwFeedback.type === 'ok'
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200'
                        : 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-200'
                    }`}
                  >
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>{pwFeedback.text}</span>
                  </div>
                )}

                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Masukkan password baru Anda secara langsung tanpa perlu memasukkan password lama.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Password Baru (Min 6)
                    </label>
                    <div className="relative">
                      <input
                        type={showNewPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="Minimal 6 karakter"
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 py-2 pl-3 pr-9 text-xs text-slate-900 dark:text-white"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPassword((v) => !v)}
                        aria-label={showNewPassword ? 'Sembunyikan password baru' : 'Lihat password baru'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                      >
                        {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Ulangi Password Baru
                    </label>
                    <div className="relative">
                      <input
                        type={showConfirmPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Konfirmasi password"
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 py-2 pl-3 pr-9 text-xs text-slate-900 dark:text-white"
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword((v) => !v)}
                        aria-label={
                          showConfirmPassword ? 'Sembunyikan konfirmasi password' : 'Lihat konfirmasi password'
                        }
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                      >
                        {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setProfileModalOpen(false)}
                    className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    Tutup
                  </button>
                  <button
                    type="submit"
                    disabled={pwBusy}
                    className="rounded-xl bg-[#1E3A8A] px-4 py-2 text-xs font-bold text-white hover:bg-[#172e6e] disabled:opacity-50"
                  >
                    {pwBusy ? 'Menyimpan...' : 'Simpan Password Baru'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* First-Login Password Change Recommendation Modal */}
      {Boolean(user.Must_Change_Password) &&
        pwRecommendDismissedFor !== user.Username &&
        !profileModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-xs">
            <div className="w-full max-w-md rounded-3xl border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xl overflow-hidden">
              <div className="bg-[#11295B] px-5 py-4 text-white flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#D4AF37] text-[#11295B] shrink-0">
                    <KeyRound className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold truncate">Rekomendasi Keamanan Akun</h3>
                    <p className="text-[11px] text-[#FCD34D] truncate">
                      Login Pertama Kali &middot; {user.Username}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setPwRecommendDismissedFor(user.Username)}
                  className="flex h-8 w-8 items-center justify-center rounded-xl text-slate-200 hover:bg-white/15"
                  aria-label="Ingatkan nanti"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <form onSubmit={handleSelfChangePassword} className="p-5 space-y-4">
                <div className="rounded-2xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-3.5 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
                  <strong>Password awal akun Anda masih sama dengan username ({user.Username}).</strong>{' '}
                  Demi keamanan data presensi dan akun Anda, sangat disarankan untuk segera mengubah password sekarang.
                </div>

                {pwFeedback && (
                  <div
                    className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium ${
                      pwFeedback.type === 'ok'
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200'
                        : 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-200'
                    }`}
                  >
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>{pwFeedback.text}</span>
                  </div>
                )}

                <div className="space-y-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Password Baru (Minimal 6 Karakter, Beda dari Username)
                    </label>
                    <div className="relative">
                      <input
                        type={showNewPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="Buat password baru yang aman"
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 py-2.5 pl-3 pr-9 text-xs text-slate-900 dark:text-white"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPassword((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                      >
                        {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Konfirmasi Password Baru
                    </label>
                    <div className="relative">
                      <input
                        type={showConfirmPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Ulangi password baru"
                        className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 py-2.5 pl-3 pr-9 text-xs text-slate-900 dark:text-white"
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                      >
                        {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setPwRecommendDismissedFor(user.Username)}
                    className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    Ingatkan Nanti
                  </button>
                  <button
                    type="submit"
                    disabled={pwBusy}
                    className="rounded-xl bg-[#1E3A8A] px-4 py-2 text-xs font-bold text-white hover:bg-[#172e6e] disabled:opacity-50"
                  >
                    {pwBusy ? 'Menyimpan...' : 'Ubah Password Sekarang'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

      {/* Mobile & Tablet Bottom Tab Bar */}
      <nav className="fixed bottom-0 left-0 right-0 z-30 grid grid-cols-4 border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md pb-safe lg:hidden">
        {allowedNavItems.slice(0, 4).map((item) => {
          const Icon = item.icon || Home;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`relative flex h-14 flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition ${
                active
                  ? 'text-[#1E3A8A] dark:text-[#D4AF37]'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Icon className="h-5 w-5" />
              {item.id === 'notifikasi' && parentUnreadCount > 0 && (
                <span className="absolute top-1.5 right-4 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-600 px-1 text-[9px] font-extrabold text-white tabular-nums">
                  {parentUnreadCount > 9 ? '9+' : parentUnreadCount}
                </span>
              )}
              <span className="truncate max-w-[78px]">{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
