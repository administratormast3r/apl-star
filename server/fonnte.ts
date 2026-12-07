import type { WhatsAppLog } from '../src/types/star.ts';

export function formatPresensiMessage(params: {
  namaSiswa: string;
  tanggal: string;
  jamMasuk: string;
  status: string;
  jarakMeter: number;
  alasanTerlambat?: string;
}): string {
  const lines = [
    'STAR - Info Presensi',
    `Halo Bapak/Ibu Orang Tua dari ${params.namaSiswa},`,
    'Putra/Putri Anda telah melakukan presensi pada:',
    `📅 Tanggal: ${params.tanggal}`,
    `🕐 Jam Masuk: ${params.jamMasuk}`,
    `📍 Status: ${params.status}`,
    `🏫 Lokasi: Di Area Sekolah (Jarak ${Math.round(params.jarakMeter)} meter)`,
  ];
  if (params.alasanTerlambat?.trim()) {
    lines.push(`📝 Alasan Keterlambatan: ${params.alasanTerlambat.trim()}`);
  }
  lines.push('Kedisiplinan yang Terdata dengan Presisi.', 'Terima kasih.');
  return lines.join('\n');
}

export function formatAlpaMessage(namaSiswa: string): string {
  return `Halo Bapak/Ibu, Ananda ${namaSiswa} pada hari ini belum tercatat hadir. Mohon konfirmasi ke wali kelas. Terima kasih - STAR`;
}

export function formatTeguranTerlambatMessage(params: {
  namaSiswa: string;
  kelas: string;
  jumlahTerlambat: number;
}): string {
  return [
    'STAR - Peringatan Kedisiplinan',
    `Halo Bapak/Ibu Orang Tua dari ${params.namaSiswa} (${params.kelas}),`,
    `Berdasarkan catatan sistem, ananda tercatat terlambat sebanyak ${params.jumlahTerlambat} kali.`,
    'Mohon perhatian dan bimbingan agar ananda dapat hadir sebelum batas waktu masuk sekolah.',
    'Kedisiplinan yang Terdata dengan Presisi. - WKS Kesiswaan STAR',
  ].join('\n');
}

export async function dispatchFonnteWhatsApp(params: {
  token: string;
  targetHp: string;
  namaPenerima: string;
  jenis: string;
  message: string;
}): Promise<WhatsAppLog> {
  const id = `WA-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  const timestamp = new Date().toISOString();
  const cleanTarget = params.targetHp.replace(/[^\d+]/g, '');

  if (!cleanTarget) {
    return {
      ID: id,
      Timestamp: timestamp,
      Target_HP: params.targetHp,
      Nama_Penerima: params.namaPenerima,
      Jenis: params.jenis,
      Pesan: params.message,
      Status: 'Gagal',
      Detail: 'Nomor WhatsApp tujuan kosong atau tidak valid.',
    };
  }

  if (!params.token) {
    return {
      ID: id,
      Timestamp: timestamp,
      Target_HP: cleanTarget,
      Nama_Penerima: params.namaPenerima,
      Jenis: params.jenis,
      Pesan: params.message,
      Status: 'Simulasi',
      Detail: 'Fonnte Token belum diatur di server/setting. Pesan dicatat dalam log simulasi.',
    };
  }

  try {
    const form = new URLSearchParams();
    form.set('target', cleanTarget);
    form.set('message', params.message);
    form.set('countryCode', '62');

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const response = await fetch('https://api.fonnte.com/send', {
      method: 'POST',
      headers: {
        Authorization: params.token,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
      signal: controller.signal,
    });
    clearTimeout(timer);

    const bodyText = await response.text();
    if (!response.ok) {
      return {
        ID: id,
        Timestamp: timestamp,
        Target_HP: cleanTarget,
        Nama_Penerima: params.namaPenerima,
        Jenis: params.jenis,
        Pesan: params.message,
        Status: 'Gagal',
        Detail: `HTTP ${response.status}: ${bodyText.slice(0, 140)}`,
      };
    }

    return {
      ID: id,
      Timestamp: timestamp,
      Target_HP: cleanTarget,
      Nama_Penerima: params.namaPenerima,
      Jenis: params.jenis,
      Pesan: params.message,
      Status: 'Terkirim',
      Detail: bodyText.slice(0, 140),
    };
  } catch (err) {
    return {
      ID: id,
      Timestamp: timestamp,
      Target_HP: cleanTarget,
      Nama_Penerima: params.namaPenerima,
      Jenis: params.jenis,
      Pesan: params.message,
      Status: 'Gagal',
      Detail: err instanceof Error ? err.message : 'Gagal menghubungi API Fonnte.',
    };
  }
}
