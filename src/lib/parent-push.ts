import { withBasePath } from './base-path';
import type { ParentNotification } from '../types/star';

type ApiFetchFn = <T>(url: string, init?: RequestInit) => Promise<T>;

export function isParentPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'Notification' in window &&
    'serviceWorker' in navigator
  );
}

export function isWebPushManagerSupported(): boolean {
  return isParentPushSupported() && 'PushManager' in window;
}

export function getBrowserNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function ensureNotificationServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }
  try {
    let reg = await navigator.serviceWorker.getRegistration();
    if (!reg) {
      reg = await navigator.serviceWorker.register(withBasePath('/sw-notifications.js'));
    }
    const readyReg = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<ServiceWorkerRegistration>((resolve) =>
        setTimeout(() => resolve(reg as ServiceWorkerRegistration), 2500)
      ),
    ]);
    return readyReg || reg;
  } catch {
    return null;
  }
}

export async function getExistingPushSubscription(): Promise<PushSubscription | null> {
  if (!isWebPushManagerSupported()) return null;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg || !reg.pushManager) return null;
    return await reg.pushManager.getSubscription();
  } catch {
    return null;
  }
}

export async function subscribeParentPushNotifications(apiFetch: ApiFetchFn): Promise<{
  ok: boolean;
  pushRegistered: boolean;
  permission: NotificationPermission | 'unsupported';
  message: string;
}> {
  if (!isParentPushSupported()) {
    return {
      ok: false,
      pushRegistered: false,
      permission: 'unsupported',
      message: 'Browser atau perangkat ini belum mendukung notifikasi PWA.',
    };
  }

  let permission = Notification.permission;
  if (permission === 'default') {
    permission = await Notification.requestPermission();
  }

  if (permission !== 'granted') {
    return {
      ok: false,
      pushRegistered: false,
      permission,
      message:
        permission === 'denied'
          ? 'Izin notifikasi diblokir browser. Aktifkan melalui pengaturan situs/aplikasi di HP Anda.'
          : 'Izin notifikasi belum diberikan.',
    };
  }

  const reg = await ensureNotificationServiceWorker();
  if (!reg || !('pushManager' in reg)) {
    return {
      ok: true,
      pushRegistered: false,
      permission,
      message: 'Notifikasi browser aktif saat aplikasi terbuka (Push Manager latar belakang tidak tersedia di browser ini).',
    };
  }

  try {
    const { publicKey } = await apiFetch<{ publicKey: string }>(
      '/api/parent-notifications/vapid-public-key'
    );
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      });
    }
    const subJson = sub.toJSON();
    await apiFetch('/api/parent-notifications/subscribe', {
      method: 'POST',
      body: JSON.stringify({ subscription: subJson }),
    });
    return {
      ok: true,
      pushRegistered: true,
      permission,
      message: 'Notifikasi HP Orang Tua aktif! Pemberitahuan kehadiran siswa akan masuk ke HP ini secara real-time.',
    };
  } catch {
    return {
      ok: true,
      pushRegistered: false,
      permission,
      message: 'Notifikasi real-time aktif saat aplikasi terbuka (mode latar belakang tidak didukung lingkungan preview/browser ini).',
    };
  }
}

export async function unsubscribeParentPushNotifications(apiFetch: ApiFetchFn): Promise<void> {
  const existing = await getExistingPushSubscription();
  const endpoint = existing?.endpoint || '';
  if (existing) {
    try {
      await existing.unsubscribe();
    } catch {
      // ignore
    }
  }
  await apiFetch('/api/parent-notifications/subscribe', {
    method: 'DELETE',
    body: JSON.stringify({ endpoint }),
  });
}

export async function showSystemNotification(notif: ParentNotification): Promise<void> {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;

  try {
    const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : undefined;
    if (reg && 'showNotification' in reg) {
      await reg.showNotification(notif.Title, {
        body: notif.Message,
        icon: withBasePath('/pwa-192x192.png'),
        badge: withBasePath('/pwa-192x192.png'),
        tag: notif.ID,
        data: { url: withBasePath('/'), tab: 'notifikasi' },
      });
      return;
    }
  } catch {
    // fallback to Notification constructor
  }

  try {
    const n = new Notification(notif.Title, {
      body: notif.Message,
      icon: withBasePath('/pwa-192x192.png'),
      tag: notif.ID,
    });
    n.onclick = () => {
      window.focus();
      window.dispatchEvent(new CustomEvent('star-open-tab', { detail: 'notifikasi' }));
      n.close();
    };
  } catch {
    // ignore environments where direct Notification constructor is disallowed
  }
}
