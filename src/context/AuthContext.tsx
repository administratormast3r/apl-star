import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, ShieldAlert } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { withBasePath } from '../lib/base-path';
import { clearOfflineQueue, getOfflineQueue } from '../lib/offline-queue';
import {
  DEFAULT_ROLE_PERMISSIONS,
  type PermissionKey,
  type PublicUser,
  type SheetGuru,
  type SheetSettingSekolah,
  type SheetSiswa,
  type UserRole,
} from '../types/star';

interface AuthStatusResponse {
  needsBootstrap: boolean;
  hasUsers: boolean;
  schoolName: string;
  tahunAjaran?: string;
  semester?: 'Gasal' | 'Genap';
  periodKey?: string;
  databaseConnected?: boolean;
  logoUrl?: string;
  bannerUrl?: string;
}

export interface BlockingTaskInfo {
  title: string;
  detail?: string;
}

interface AuthContextValue {
  token: string | null;
  user: PublicUser | null;
  siswa: SheetSiswa | null;
  guru: SheetGuru | null;
  settings: SheetSettingSekolah | null;
  rolePermissions: Record<UserRole, PermissionKey[]>;
  authStatus: AuthStatusResponse | null;
  loading: boolean;
  offlineSyncCount: number;
  syncBusy: boolean;
  blockingTask: BlockingTaskInfo | null;
  runBlockingTask: <T>(title: string, fn: () => Promise<T> | T, detail?: string) => Promise<T>;
  hasPermission: (key: PermissionKey) => boolean;
  apiFetch: <T = unknown>(url: string, options?: RequestInit) => Promise<T>;
  login: (username: string, password: string) => Promise<void>;
  bootstrapAdmin: (params: {
    username: string;
    password: string;
    namaLengkap: string;
    noHp: string;
  }) => Promise<void>;
  logout: () => Promise<void>;
  refreshMe: () => Promise<void>;
  refreshAuthStatus: () => Promise<void>;
  refreshConnectivity: () => Promise<SheetSettingSekolah | null>;
  triggerSync: (direction: 'push' | 'pull' | 'ensureAndPush') => Promise<{ message: string }>;
  setTokenAndUserDirect: (token: string, user: PublicUser) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<PublicUser | null>(null);
  const [siswa, setSiswa] = useState<SheetSiswa | null>(null);
  const [guru, setGuru] = useState<SheetGuru | null>(null);
  const [settings, setSettings] = useState<SheetSettingSekolah | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [offlineSyncCount, setOfflineSyncCount] = useState(0);
  const [syncBusy, setSyncBusy] = useState(false);
  const [blockingTask, setBlockingTask] = useState<BlockingTaskInfo | null>(null);
  const blockingCounterRef = useRef(0);
  const isOnline = useOnlineStatus();

  const refreshAuthStatus = useCallback(async () => {
    try {
      const res = await fetch(withBasePath('/api/auth/status'), { credentials: 'include' });
      if (res.ok) {
        const data = (await res.json()) as AuthStatusResponse;
        setAuthStatus(data);
      }
    } catch {
      // Offline fallback when checking status
    }
  }, []);

  // Restore HttpOnly cookie session on app open so accidental closes return straight to last action
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        await refreshAuthStatus();
        const res = await fetch(withBasePath('/api/auth/restore'), {
          method: 'GET',
          credentials: 'include',
          headers: { 'X-Requested-With': 'STAR-PWA' },
        });
        if (res.ok && active) {
          const data = (await res.json()) as { token: string; user: PublicUser };
          setToken(data.token);
          setUser(data.user);
        }
      } catch {
        // Offline or unauthenticated
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [refreshAuthStatus]);

  const apiFetch = useCallback(
    async <T = unknown,>(url: string, options: RequestInit = {}): Promise<T> => {
      const headers = new Headers(options.headers || {});
      headers.set('X-Requested-With', 'STAR-PWA');
      if (!headers.has('Content-Type') && options.body && !(options.body instanceof FormData)) {
        headers.set('Content-Type', 'application/json');
      }
      if (token) {
        headers.set('Authorization', `Bearer ${token}`);
      }
      const res = await fetch(withBasePath(url), { ...options, headers, credentials: 'include' });
      const text = await res.text();
      let json: unknown = {};
      try {
        json = text ? JSON.parse(text) : {};
      } catch {
        json = { error: text };
      }
      if (!res.ok) {
        const msg =
          typeof json === 'object' && json !== null && 'error' in json
            ? String((json as { error: unknown }).error)
            : `HTTP ${res.status}`;
        throw new Error(msg);
      }
      return json as T;
    },
    [token]
  );

  const refreshMe = useCallback(async () => {
    if (!token) return;
    const data = await apiFetch<{
      user: PublicUser;
      siswa: SheetSiswa | null;
      guru: SheetGuru | null;
      settings: SheetSettingSekolah;
    }>('/api/auth/me');
    setUser(data.user);
    setSiswa(data.siswa);
    setGuru(data.guru);
    setSettings(data.settings);
  }, [apiFetch, token]);

  const refreshConnectivity = useCallback(async (): Promise<SheetSettingSekolah | null> => {
    if (!token) return null;
    try {
      const res = await apiFetch<{ online: boolean; settings: SheetSettingSekolah }>(
        '/api/system/connectivity-check',
        { method: 'POST' }
      );
      if (res.settings) {
        setSettings(res.settings);
        return res.settings;
      }
    } catch {
      // Fallback to reading cached settings if check fails
      try {
        const latest = await apiFetch<SheetSettingSekolah>('/api/settings');
        setSettings(latest);
        return latest;
      } catch {
        // ignore offline errors
      }
    }
    return null;
  }, [apiFetch, token]);

  useEffect(() => {
    if (token) {
      void refreshMe();
    }
  }, [token, refreshMe]);

  // Real-time SSE stream for Database / Google Sheets status + 60s fallback poll
  useEffect(() => {
    if (!token || !isOnline) return;
    let es: EventSource | null = null;
    try {
      es = new EventSource(withBasePath('/api/system/events'), { withCredentials: true });
      es.addEventListener('db-status', (ev: Event) => {
        try {
          const msgEv = ev as MessageEvent<string>;
          const next = JSON.parse(msgEv.data) as SheetSettingSekolah;
          if (next && typeof next === 'object') {
            setSettings(next);
          }
        } catch {
          // ignore malformed SSE event
        }
      });
    } catch {
      // ignore if EventSource fails to initialize
    }

    const timer = setInterval(() => {
      void apiFetch<SheetSettingSekolah>('/api/settings')
        .then(setSettings)
        .catch(() => {});
    }, 60000);

    return () => {
      es?.close();
      clearInterval(timer);
    };
  }, [token, isOnline, apiFetch]);

  // Auto-sync offline attendance queue when online and authenticated
  useEffect(() => {
    if (!isOnline || !token) return;
    const queue = getOfflineQueue();
    if (queue.length === 0) return;

    void (async () => {
      try {
        const res = await apiFetch<{ synced: number }>('/api/presensi/sync', {
          method: 'POST',
          body: JSON.stringify({ items: queue }),
        });
        if (res.synced > 0) {
          clearOfflineQueue();
          setOfflineSyncCount((c) => c + res.synced);
          await refreshMe();
        }
      } catch {
        // Keep queue for next retry
      }
    })();
  }, [isOnline, token, apiFetch, refreshMe]);

  const login = async (username: string, password: string) => {
    const res = await fetch(withBasePath('/api/auth/login'), {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'STAR-PWA',
      },
      body: JSON.stringify({ username, password }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Login gagal.');
    }
    setToken(data.token);
    setUser(data.user);
  };

  const bootstrapAdmin = async (params: {
    username: string;
    password: string;
    namaLengkap: string;
    noHp: string;
  }) => {
    const res = await fetch(withBasePath('/api/auth/bootstrap'), {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'STAR-PWA',
      },
      body: JSON.stringify(params),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Aktivasi admin gagal.');
    }
    setToken(data.token);
    setUser(data.user);
    setAuthStatus((prev) => ({
      needsBootstrap: false,
      hasUsers: true,
      schoolName: settings?.Nama_Sekolah || prev?.schoolName || 'STAR',
      databaseConnected: prev?.databaseConnected,
      logoUrl: prev?.logoUrl,
      bannerUrl: prev?.bannerUrl,
    }));
  };

  const logout = async () => {
    const currentUsername = user?.Username;
    try {
      await fetch(withBasePath('/api/auth/logout'), {
        method: 'POST',
        credentials: 'include',
        headers: { 'X-Requested-With': 'STAR-PWA' },
      });
    } catch {
      // ignore network error on logout
    }
    if (currentUsername) {
      try {
        localStorage.removeItem(`star_ui_state_${currentUsername}`);
      } catch {
        // ignore storage error
      }
    }
    setToken(null);
    setUser(null);
    setSiswa(null);
    setGuru(null);
  };

  const runBlockingTask = useCallback(
    async <T,>(title: string, fn: () => Promise<T> | T, detail?: string): Promise<T> => {
      blockingCounterRef.current += 1;
      setBlockingTask({ title, detail });
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      // Yield briefly so the blocking overlay renders cleanly before heavy synchronous PDF/Excel work
      await new Promise((resolve) => setTimeout(resolve, 45));
      try {
        return await fn();
      } finally {
        blockingCounterRef.current = Math.max(0, blockingCounterRef.current - 1);
        if (blockingCounterRef.current === 0) {
          setBlockingTask(null);
        }
      }
    },
    []
  );

  useEffect(() => {
    if (!blockingTask) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const blockKeys = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
    };
    const blockUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };

    window.addEventListener('keydown', blockKeys, true);
    window.addEventListener('keyup', blockKeys, true);
    window.addEventListener('keypress', blockKeys, true);
    window.addEventListener('beforeunload', blockUnload);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', blockKeys, true);
      window.removeEventListener('keyup', blockKeys, true);
      window.removeEventListener('keypress', blockKeys, true);
      window.removeEventListener('beforeunload', blockUnload);
    };
  }, [blockingTask]);

  const triggerSync = useCallback(
    async (direction: 'push' | 'pull' | 'ensureAndPush') => {
      const label =
        direction === 'pull'
          ? 'Menarik Data dari Google Sheets...'
          : 'Menyinkronkan Data ke Google Sheets...';
      return runBlockingTask(
        label,
        async () => {
          setSyncBusy(true);
          try {
            const res = await apiFetch<{ message: string; settings?: SheetSettingSekolah }>('/api/sheets/sync', {
              method: 'POST',
              body: JSON.stringify({ direction }),
            });
            if (res.settings) {
              setSettings(res.settings);
            } else {
              await refreshMe();
            }
            return { message: res.message };
          } finally {
            setSyncBusy(false);
          }
        },
        'Sedang memproses komunikasi 13-Sheet dengan Google Spreadsheet.'
      );
    },
    [apiFetch, refreshMe, runBlockingTask]
  );

  const rolePermissions = useMemo(() => {
    return settings?.Role_Permissions || DEFAULT_ROLE_PERMISSIONS;
  }, [settings]);

  const hasPermission = useCallback(
    (key: PermissionKey): boolean => {
      if (!user) return false;
      const list = rolePermissions[user.Role] || DEFAULT_ROLE_PERMISSIONS[user.Role] || [];
      return list.includes(key);
    },
    [user, rolePermissions]
  );

  const setTokenAndUserDirect = useCallback((nextToken: string, nextUser: PublicUser) => {
    setToken(nextToken);
    setUser(nextUser);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        token,
        user,
        siswa,
        guru,
        settings,
        rolePermissions,
        authStatus,
        loading,
        offlineSyncCount,
        syncBusy,
        blockingTask,
        runBlockingTask,
        hasPermission,
        apiFetch,
        login,
        bootstrapAdmin,
        logout,
        refreshMe,
        refreshAuthStatus,
        refreshConnectivity,
        triggerSync,
        setTokenAndUserDirect,
      }}
    >
      {children}
      {blockingTask && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-busy="true"
          aria-labelledby="star-blocking-title"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          onMouseDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4 select-none cursor-wait"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 shadow-2xl text-center space-y-4">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#1E3A8A]/10 dark:bg-[#D4AF37]/15 text-[#1E3A8A] dark:text-[#D4AF37]">
              <Loader2 className="h-8 w-8 animate-spin" />
            </div>
            <div className="space-y-1.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#1E3A8A] dark:text-[#D4AF37]">
                Proses Sedang Berjalan
              </p>
              <h3
                id="star-blocking-title"
                className="font-display text-base font-extrabold text-slate-900 dark:text-white"
              >
                {blockingTask.title}
              </h3>
              {blockingTask.detail && (
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {blockingTask.detail}
                </p>
              )}
            </div>
            <div className="flex items-center justify-center gap-2 rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 px-3.5 py-2.5 text-[11px] font-semibold text-amber-800 dark:text-amber-200">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              <span>
                Layar dikunci sementara. Jangan klik menu lain atau menutup halaman hingga proses selesai.
              </span>
            </div>
          </div>
        </div>
      )}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
