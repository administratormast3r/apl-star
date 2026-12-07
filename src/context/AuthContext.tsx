import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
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
  databaseConnected?: boolean;
  logoUrl?: string;
  bannerUrl?: string;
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
  const isOnline = useOnlineStatus();

  const refreshAuthStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/status', { credentials: 'include' });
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
        const res = await fetch('/api/auth/restore', {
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
      const res = await fetch(url, { ...options, headers, credentials: 'include' });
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

  useEffect(() => {
    if (token) {
      void refreshMe();
    }
  }, [token, refreshMe]);

  // Periodically refresh settings so sidebar sync status reflects background auto-sync
  useEffect(() => {
    if (!token || !isOnline) return;
    const timer = setInterval(() => {
      void apiFetch<SheetSettingSekolah>('/api/settings')
        .then(setSettings)
        .catch(() => {});
    }, 30000);
    return () => clearInterval(timer);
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
    const res = await fetch('/api/auth/login', {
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
    const res = await fetch('/api/auth/bootstrap', {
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
      await fetch('/api/auth/logout', {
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

  const triggerSync = useCallback(
    async (direction: 'push' | 'pull' | 'ensureAndPush') => {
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
    [apiFetch, refreshMe]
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
        hasPermission,
        apiFetch,
        login,
        bootstrapAdmin,
        logout,
        refreshMe,
        refreshAuthStatus,
        triggerSync,
        setTokenAndUserDirect,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
