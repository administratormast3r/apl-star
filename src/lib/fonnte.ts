import { withBasePath } from './base-path';
import type { WhatsAppLog } from '../types/star';

export async function sendWhatsAppViaServer(
  token: string,
  payload: {
    targetHp?: string;
    namaPenerima?: string;
    jenis?: string;
    message?: string;
    nisn?: string;
    mode?: 'teguran_terlambat' | 'custom';
  }
): Promise<WhatsAppLog> {
  const res = await fetch(withBasePath('/api/notifications/whatsapp'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Gagal mengirim WhatsApp melalui Fonnte.');
  }
  return data as WhatsAppLog;
}
