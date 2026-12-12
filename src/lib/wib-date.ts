/**
 * Consistent Asia/Jakarta (WIB) date and time formatting utilities
 * so attendance records never shift to yesterday during 00:00-06:59 WIB.
 */
export function wibTodayISO(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function wibMonthISO(date: Date = new Date()): string {
  return wibTodayISO(date).slice(0, 7);
}

export function wibNowHHMM(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const hour = parts.find((p) => p.type === 'hour')?.value || '00';
  const minute = parts.find((p) => p.type === 'minute')?.value || '00';
  return `${hour}:${minute}`;
}
