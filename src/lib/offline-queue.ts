import type { OfflineAttendancePayload } from '../types/star';

const OFFLINE_QUEUE_KEY = 'star_offline_attendance_queue';

export function getOfflineQueue(): OfflineAttendancePayload[] {
  try {
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as OfflineAttendancePayload[]) : [];
  } catch {
    return [];
  }
}

function notifyQueueChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('star-offline-queue-changed'));
  }
}

export function enqueueOfflineAttendance(item: OfflineAttendancePayload): OfflineAttendancePayload[] {
  const queue = getOfflineQueue();
  queue.push(item);
  localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue));
  notifyQueueChanged();
  return queue;
}

export function clearOfflineQueue(): void {
  localStorage.removeItem(OFFLINE_QUEUE_KEY);
  notifyQueueChanged();
}
