import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import QRCode from 'qrcode';
import * as XLSX from 'xlsx';
import { DEFAULT_LOGO_PATH, withBasePath } from './base-path';
import { wibTodayISO } from './wib-date';
import type {
  ActivityLog,
  PublicUser,
  SheetGuru,
  SheetIzin,
  SheetKelas,
  SheetPelanggaran,
  SheetPresensi,
  SheetSettingSekolah,
  SheetSiswa,
  SignatureMode,
  WhatsAppLog,
} from '../types/star';

function isAllClassesScope(kelas?: string): boolean {
  const clean = (kelas || '').trim().toLowerCase();
  return !clean || clean === 'semua kelas' || clean === 'seluruh sekolah' || clean === 'all';
}

function getSignatureImageFormat(dataUrl: string): 'PNG' | 'JPEG' {
  return dataUrl.startsWith('data:image/png') ? 'PNG' : 'JPEG';
}

async function measureImageNaturalSize(dataUrl: string): Promise<{ width: number; height: number } | null> {
  if (typeof Image === 'undefined') return null;
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth || 1, height: img.naturalHeight || 1 });
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

async function addSignatureToPdf(
  doc: jsPDF,
  opts: {
    mode: SignatureMode;
    imageUrl?: string;
    qrDataUrl?: string;
    useBarcodeFallback: boolean;
    boxCenterX: number;
    imgAreaTopY: number;
    maxImgW: number;
    maxImgH: number;
  }
): Promise<void> {
  if (opts.mode === 'image' && opts.imageUrl && opts.imageUrl.startsWith('data:image/')) {
    const size = await measureImageNaturalSize(opts.imageUrl);
    const natW = size?.width || 240;
    const natH = size?.height || 100;
    const ratio = Math.min(opts.maxImgW / natW, opts.maxImgH / natH);
    const drawW = Math.max(8, natW * ratio);
    const drawH = Math.max(6, natH * ratio);
    const drawX = opts.boxCenterX - drawW / 2;
    const drawY = opts.imgAreaTopY + (opts.maxImgH - drawH) / 2;
    doc.addImage(opts.imageUrl, getSignatureImageFormat(opts.imageUrl), drawX, drawY, drawW, drawH);
    return;
  }

  if (opts.useBarcodeFallback && opts.qrDataUrl) {
    const qrSize = Math.min(20, opts.maxImgH);
    doc.addImage(opts.qrDataUrl, 'PNG', opts.boxCenterX - qrSize / 2, opts.imgAreaTopY + (opts.maxImgH - qrSize) / 2, qrSize, qrSize);
  }
}

export interface RekapRow {
  nisn: string;
  nama: string;
  kelas: string;
  hadir: number;
  terlambat: number;
  izin: number;
  sakit: number;
  alpa: number;
  persentase: number;
}

export function buildRekapRows(siswaList: SheetSiswa[], presensiList: SheetPresensi[]): RekapRow[] {
  return siswaList.map((s) => {
    const logs = presensiList.filter((p) => p.NISN === s.NISN);
    const hadir = logs.filter((p) => p.Status === 'Hadir').length;
    const terlambat = logs.filter((p) => p.Status === 'Terlambat').length;
    const izin = logs.filter((p) => p.Status === 'Izin').length;
    const sakit = logs.filter((p) => p.Status === 'Sakit').length;
    const alpa = logs.filter((p) => p.Status === 'Alpa').length;
    const total = logs.length;
    const effectivePresent = hadir + terlambat;
    const persentase = total > 0 ? Math.round((effectivePresent / total) * 100) : 100;

    return {
      nisn: s.NISN,
      nama: s.Nama,
      kelas: s.Kelas,
      hadir,
      terlambat,
      izin,
      sakit,
      alpa,
      persentase,
    };
  });
}

export function exportRekapExcel(params: {
  setting: SheetSettingSekolah;
  kelas: string;
  bulanLabel: string;
  waliKelasNama: string;
  rows: RekapRow[];
}): string {
  const safeKelas = params.kelas.replace(/\s+/g, '-');
  const safeBulan = params.bulanLabel.replace(/\s+/g, '_');
  const ta = params.setting.Tahun_Ajaran || '2025/2026';
  const sem = params.setting.Semester || 'Gasal';
  const safeTa = ta.replace(/[\/\\]/g, '-');
  const fileName = `Rekap_Presensi_${safeTa}_${sem}_Kelas_${safeKelas}_Bulan_${safeBulan}.xlsx`;

  const isAll = isAllClassesScope(params.kelas);
  const sheetData: Array<Array<string | number>> = [
    [params.setting.Nama_Sekolah],
    [params.setting.Alamat_Sekolah],
    [`REKAPITULASI PRESENSI SISWA - STAR (TP ${ta} · Semester ${sem})`],
    ['Kelas', params.kelas, '', 'Bulan', params.bulanLabel, '', 'Tahun Ajaran', `${ta} (${sem})`],
    [],
    ['No', 'NISN', 'Nama Siswa', 'Hadir', 'Terlambat', 'Izin', 'Sakit', 'Alpa', 'Persentase (%)'],
    ...params.rows.map((r, i) => [
      i + 1,
      r.nisn,
      r.nama,
      r.hadir,
      r.terlambat,
      r.izin,
      r.sakit,
      r.alpa,
      `${r.persentase}%`,
    ]),
    [],
    isAll
      ? ['Kepala Sekolah,', '', '', '', 'Wakil Kepala Sekolah,', '', '', '', '']
      : ['Kepala Sekolah,', '', '', 'Wakil Kepala Sekolah,', '', '', `Wali Kelas (${params.kelas}),`, '', ''],
    [],
    [],
    isAll
      ? [
          params.setting.Nama_Kepsek || 'Kepala Sekolah',
          '',
          '',
          '',
          params.setting.Nama_WKS || 'Wakil Kepala Sekolah',
          '',
          '',
          '',
          '',
        ]
      : [
          params.setting.Nama_Kepsek || 'Kepala Sekolah',
          '',
          '',
          params.setting.Nama_WKS || 'Wakil Kepala Sekolah',
          '',
          '',
          params.waliKelasNama || 'Wali Kelas',
          '',
          '',
        ],
  ];

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(sheetData);
  ws['!cols'] = [
    { wch: 5 },
    { wch: 15 },
    { wch: 28 },
    { wch: 8 },
    { wch: 11 },
    { wch: 8 },
    { wch: 8 },
    { wch: 8 },
    { wch: 15 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Rekap Presensi');
  XLSX.writeFile(wb, fileName);
  return fileName;
}

async function loadLogoBase64(customUrl?: string): Promise<{ dataUrl: string; format: 'PNG' | 'JPEG' } | null> {
  const cleanedCustom =
    customUrl?.trim() && !customUrl.includes('Gemini_Generated_Image_grui3grui3grui3g')
      ? customUrl.trim()
      : '';
  const candidates = [cleanedCustom, DEFAULT_LOGO_PATH].filter(Boolean) as string[];
  for (const src of candidates) {
    if (src.startsWith('data:image/')) {
      const format = src.startsWith('data:image/png') ? 'PNG' : 'JPEG';
      return { dataUrl: src, format };
    }
    try {
      const res = await fetch(withBasePath(src));
      if (!res.ok) continue;
      const blob = await res.blob();
      const dataUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(String(reader.result || ''));
        reader.readAsDataURL(blob);
      });
      if (dataUrl.startsWith('data:image/')) {
        const format = dataUrl.startsWith('data:image/png') ? 'PNG' : 'JPEG';
        return { dataUrl, format };
      }
    } catch {
      continue;
    }
  }
  return null;
}

export async function exportRekapPDF(params: {
  setting: SheetSettingSekolah;
  kelas: string;
  bulanLabel: string;
  waliKelasNama: string;
  waliKelasNip?: string;
  waliKelasTTDMode?: SignatureMode;
  waliKelasTTDImage?: string;
  rows: RekapRow[];
}): Promise<string> {
  const doc = new jsPDF('p', 'mm', 'a4');
  const logoInfo = await loadLogoBase64(params.setting.Logo_Sekolah_URL);
  const walasName = params.waliKelasNama || 'Wali Kelas';
  const walasNip = params.waliKelasNip || '';
  const wksName = params.setting.Nama_WKS || 'Wakil Kepala Sekolah';
  const wksNip = params.setting.NIP_WKS || '';
  const kepsekName = params.setting.Nama_Kepsek || 'Kepala Sekolah';
  const kepsekNip = params.setting.NIP_Kepsek || '';
  const stamp = wibTodayISO();
  const useBarcode = params.setting.TTD_Barcode_Aktif !== false;
  const isAll = isAllClassesScope(params.kelas);

  const kepsekMode: SignatureMode =
    params.setting.TTD_Kepsek_Mode === 'image' && params.setting.TTD_Kepsek_Image_URL ? 'image' : 'barcode';
  const wksMode: SignatureMode =
    params.setting.TTD_WKS_Mode === 'image' && params.setting.TTD_WKS_Image_URL ? 'image' : 'barcode';
  const walasMode: SignatureMode =
    params.waliKelasTTDMode === 'image' && params.waliKelasTTDImage ? 'image' : 'barcode';

  const [qrKepsek, qrWks, qrWalas] = useBarcode
    ? await Promise.all([
        kepsekMode === 'barcode'
          ? QRCode.toDataURL(`STAR-TTD|KEPSEK|${kepsekName}|NIP:${kepsekNip || '-'}|${params.kelas}|${params.bulanLabel}|${stamp}`, { width: 140, margin: 1 })
          : Promise.resolve(''),
        wksMode === 'barcode'
          ? QRCode.toDataURL(`STAR-TTD|WKS|${wksName}|NIP:${wksNip || '-'}|${params.kelas}|${params.bulanLabel}|${stamp}`, { width: 140, margin: 1 })
          : Promise.resolve(''),
        !isAll && walasMode === 'barcode'
          ? QRCode.toDataURL(`STAR-TTD|WALAS|${walasName}|NIP:${walasNip || '-'}|${params.kelas}|${params.bulanLabel}|${stamp}`, { width: 140, margin: 1 })
          : Promise.resolve(''),
      ])
    : ['', '', ''];

  // Kop Surat
  if (logoInfo) {
    doc.addImage(logoInfo.dataUrl, logoInfo.format, 14, 10, 22, 22);
  }
  doc.setTextColor(30, 58, 138);
  doc.setFontSize(13.5);
  doc.setFont('helvetica', 'bold');
  doc.text('STAR — SCHOOL OF TARAKANITA ATTENDANCE RECORD', 40, 16);
  doc.setFontSize(10.5);
  doc.setTextColor(30, 41, 59);
  doc.text(params.setting.Nama_Sekolah, 40, 22);
  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'normal');
  doc.text(params.setting.Alamat_Sekolah, 40, 27);
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text('Kedisiplinan yang Terdata dengan Presisi.', 40, 31.5);
  doc.setDrawColor(212, 175, 55);
  doc.setLineWidth(0.9);
  doc.line(14, 35, 196, 35);

  const ta = params.setting.Tahun_Ajaran || '2025/2026';
  const sem = params.setting.Semester || 'Gasal';
  doc.setFontSize(12);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  doc.text('LAPORAN REKAPITULASI PRESENSI SISWA', 105, 43, { align: 'center' });
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.text(
    `TP ${ta} (${sem})   |   Kelas / Lingkup: ${params.kelas}   |   Periode: ${params.bulanLabel}   |   Dicetak: ${stamp}`,
    105,
    49,
    { align: 'center' }
  );

  autoTable(doc, {
    startY: 55,
    head: [['No', 'NISN', 'Nama Siswa', 'Hadir', 'Terlambat', 'Izin', 'Sakit', 'Alpa', '% Hadir']],
    body: params.rows.map((r, i) => [
      i + 1,
      r.nisn,
      r.nama,
      r.hadir,
      r.terlambat,
      r.izin,
      r.sakit,
      r.alpa,
      `${r.persentase}%`,
    ]),
    styles: { fontSize: 8.5, cellPadding: 2.5 },
    headStyles: { fillColor: [30, 58, 138], textColor: 255, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
  });

  const finalY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || 140;
  let sigY = finalY + 12;
  if (sigY + 46 > 282) {
    doc.addPage();
    sigY = 24;
  }

  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.setFont('helvetica', 'normal');
  doc.text(
    isAll
      ? 'Pengesahan Dokumen Resmi Digital (Kepala Sekolah & Wakil Kepala Sekolah):'
      : 'Pengesahan Dokumen Resmi Digital (TTD Barcode / Gambar Verifiable):',
    14,
    sigY
  );

  const cols: Array<{
    x: number;
    w: number;
    roleTitle: string;
    nama: string;
    nip: string;
    mode: SignatureMode;
    imageUrl?: string;
    qr: string;
  }> = isAll
    ? [
        {
          x: 24,
          w: 74,
          roleTitle: 'Kepala Sekolah',
          nama: kepsekName,
          nip: kepsekNip,
          mode: kepsekMode,
          imageUrl: params.setting.TTD_Kepsek_Image_URL,
          qr: qrKepsek,
        },
        {
          x: 112,
          w: 74,
          roleTitle: 'Wakil Kepala Sekolah',
          nama: wksName,
          nip: wksNip,
          mode: wksMode,
          imageUrl: params.setting.TTD_WKS_Image_URL,
          qr: qrWks,
        },
      ]
    : [
        {
          x: 14,
          w: 58,
          roleTitle: 'Kepala Sekolah',
          nama: kepsekName,
          nip: kepsekNip,
          mode: kepsekMode,
          imageUrl: params.setting.TTD_Kepsek_Image_URL,
          qr: qrKepsek,
        },
        {
          x: 76,
          w: 58,
          roleTitle: 'Wakil Kepala Sekolah',
          nama: wksName,
          nip: wksNip,
          mode: wksMode,
          imageUrl: params.setting.TTD_WKS_Image_URL,
          qr: qrWks,
        },
        {
          x: 138,
          w: 58,
          roleTitle: `Wali Kelas (${params.kelas})`,
          nama: walasName,
          nip: walasNip,
          mode: walasMode,
          imageUrl: params.waliKelasTTDImage,
          qr: qrWalas,
        },
      ];

  for (const col of cols) {
    const centerX = col.x + col.w / 2;
    doc.setDrawColor(226, 232, 240);
    doc.setFillColor(248, 250, 252);
    doc.roundedRect(col.x, sigY + 4, col.w, 42, 2, 2, 'FD');

    doc.setTextColor(30, 58, 138);
    doc.setFontSize(8);
    doc.setFont('helvetica', 'bold');
    doc.text(col.roleTitle.slice(0, 32), centerX, sigY + 9.5, { align: 'center' });

    await addSignatureToPdf(doc, {
      mode: col.mode,
      imageUrl: col.imageUrl,
      qrDataUrl: col.qr,
      useBarcodeFallback: useBarcode,
      boxCenterX: centerX,
      imgAreaTopY: sigY + 11.5,
      maxImgW: col.w - 14,
      maxImgH: 20,
    });

    doc.setTextColor(15, 23, 42);
    doc.setFontSize(7.5);
    doc.setFont('helvetica', 'bold');
    doc.text(col.nama.slice(0, 32), centerX, sigY + 37, { align: 'center' });
    if (col.nip && col.nip !== '-') {
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(100, 116, 139);
      doc.setFontSize(7);
      doc.text(`NIP. ${col.nip}`, centerX, sigY + 41.5, { align: 'center' });
    }
  }

  const safeTa = ta.replace(/[\/\\]/g, '-');
  const fileName = `Laporan_STAR_${safeTa}_${sem}_${params.kelas.replace(/\s+/g, '-')}_${params.bulanLabel.replace(/\s+/g, '_')}.pdf`;
  doc.save(fileName);
  return fileName;
}

export async function exportSuratPanggilanPDF(params: {
  setting: SheetSettingSekolah;
  siswa: SheetSiswa;
  alasan: string;
  jadwalHadir: string;
}): Promise<void> {
  const doc = new jsPDF('p', 'mm', 'a4');
  const logoInfo = await loadLogoBase64(params.setting.Logo_Sekolah_URL);
  const wksName = params.setting.Nama_WKS || 'Wakil Kepala Sekolah';
  const wksNip = params.setting.NIP_WKS || '';
  const wksMode: SignatureMode =
    params.setting.TTD_WKS_Mode === 'image' && params.setting.TTD_WKS_Image_URL ? 'image' : 'barcode';
  const qrDataUrl =
    wksMode === 'barcode'
      ? await QRCode.toDataURL(`SURAT-PANGGILAN|${params.siswa.NISN}|WKS:${wksName}|${wibTodayISO()}`, {
          width: 120,
          margin: 1,
        })
      : '';

  if (logoInfo) doc.addImage(logoInfo.dataUrl, logoInfo.format, 14, 10, 22, 22);
  doc.setTextColor(30, 58, 138);
  doc.setFontSize(13);
  doc.setFont('helvetica', 'bold');
  doc.text(params.setting.Nama_Sekolah, 40, 17);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(51, 65, 85);
  doc.text(params.setting.Alamat_Sekolah, 40, 23);
  doc.text('Bidang Kesiswaan — STAR Attendance System', 40, 28);
  doc.setDrawColor(212, 175, 55);
  doc.setLineWidth(0.8);
  doc.line(14, 34, 196, 34);

  doc.setFontSize(12);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 23, 42);
  doc.text('SURAT PANGGILAN ORANG TUA / WALI SISWA', 105, 45, { align: 'center' });

  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  const ta = params.setting.Tahun_Ajaran || '2025/2026';
  const sem = params.setting.Semester || 'Gasal';
  const lines = [
    `Nomor: 421.3/STAR-WKS/${new Date().getFullYear()}`,
    `Tahun Pelajaran: ${ta} (Semester ${sem})`,
    `Perihal: Panggilan Pembinaan Kedisiplinan Siswa`,
    '',
    'Yth. Bapak/Ibu Orang Tua / Wali dari:',
    `Nama Siswa   : ${params.siswa.Nama}`,
    `NISN              : ${params.siswa.NISN}`,
    `Kelas             : ${params.siswa.Kelas}`,
    '',
    'Dengan hormat,',
    `Berdasarkan pencatatan kedisiplinan sistem STAR (${params.setting.Nama_Sekolah}),`,
    `bersama ini kami mengundang Bapak/Ibu untuk hadir berkonsultasi mengenai:`,
    `${params.alasan}`,
    '',
    `Jadwal Pertemuan : ${params.jadwalHadir}`,
    `Tempat                 : Ruang Wakil Kepala Sekolah Bidang Kesiswaan`,
    '',
    'Kehadiran Bapak/Ibu sangat kami harapkan demi pembinaan kedisiplinan putra/putri kita.',
    'Kedisiplinan yang Terdata dengan Presisi.',
  ];
  doc.text(lines, 18, 56, { maxWidth: 174, lineHeightFactor: 1.5 });

  doc.text('Wakil Kepala Sekolah Bid. Kesiswaan', 128, 170);
  await addSignatureToPdf(doc, {
    mode: wksMode,
    imageUrl: params.setting.TTD_WKS_Image_URL,
    qrDataUrl,
    useBarcodeFallback: true,
    boxCenterX: 150,
    imgAreaTopY: 173,
    maxImgW: 44,
    maxImgH: 22,
  });
  doc.setFont('helvetica', 'bold');
  doc.text(wksName, 128, 200);
  if (wksNip && wksNip !== '-') {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.text(`NIP. ${wksNip}`, 128, 205);
  }

  doc.save(`Surat_Panggilan_${params.siswa.NISN}.pdf`);
}

export async function exportKartuSiswaMassalPDF(
  setting: SheetSettingSekolah,
  siswaList: SheetSiswa[]
): Promise<void> {
  const doc = new jsPDF('p', 'mm', 'a4');
  let x = 14;
  let y = 14;
  const cardW = 88;
  const cardH = 54;

  for (let i = 0; i < siswaList.length; i++) {
    const s = siswaList[i];
    if (i > 0 && i % 8 === 0) {
      doc.addPage();
      x = 14;
      y = 14;
    }

    doc.setDrawColor(30, 58, 138);
    doc.setFillColor(30, 58, 138);
    doc.rect(x, y, cardW, 13, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(8.5);
    doc.setFont('helvetica', 'bold');
    doc.text('KARTU PELAJAR STAR', x + 4, y + 6);
    doc.setFontSize(6.5);
    doc.setFont('helvetica', 'normal');
    doc.text(setting.Nama_Sekolah.slice(0, 38), x + 4, y + 10.5);

    doc.setDrawColor(203, 213, 225);
    doc.rect(x, y, cardW, cardH);

    const qrDataUrl = await QRCode.toDataURL(s.QR_Code_Data || `STAR:${s.NISN}`, {
      width: 140,
      margin: 1,
    });
    doc.addImage(qrDataUrl, 'PNG', x + 54, y + 16, 30, 30);

    doc.setTextColor(15, 23, 42);
    doc.setFontSize(9);
    doc.setFont('helvetica', 'bold');
    doc.text(s.Nama.slice(0, 24), x + 4, y + 22);
    doc.setFontSize(8);
    doc.setFont('helvetica', 'normal');
    doc.text(`NISN: ${s.NISN}`, x + 4, y + 28);
    doc.text(`Kelas: ${s.Kelas}`, x + 4, y + 34);
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    doc.text('Kedisiplinan yang Terdata dengan Presisi.', x + 4, y + 43);

    if (i % 2 === 0) {
      x = 108;
    } else {
      x = 14;
      y += cardH + 8;
    }
  }

  doc.save('Kartu_Siswa_QR_STAR_Massal.pdf');
}

export function exportDatabaseExcelWorkbook(data: {
  Users: Array<PublicUser & { Password_Hash?: string }>;
  Siswa: SheetSiswa[];
  Guru: SheetGuru[];
  Kelas?: SheetKelas[];
  Presensi: SheetPresensi[];
  Izin: SheetIzin[];
  Setting_Sekolah: SheetSettingSekolah;
  Pelanggaran: SheetPelanggaran[];
  Log_WA?: WhatsAppLog[];
  Log_Aktivitas?: ActivityLog[];
}): string {
  const wb = XLSX.utils.book_new();

  // 1. Users
  const usersHeaders = ['Username', 'Password_Hash', 'Role', 'NISN_NIP_Terkait', 'No_HP', 'Nama_Lengkap', 'Must_Change_Password'];
  const usersRows = (data.Users || []).map((u) => [
    u.Username,
    u.Password_Hash || '',
    u.Role,
    u.NISN_NIP_Terkait || '',
    u.No_HP || '',
    u.Nama_Lengkap || '',
    u.Must_Change_Password ? 'TRUE' : 'FALSE',
  ]);
  const wsUsers = XLSX.utils.aoa_to_sheet([usersHeaders, ...usersRows]);
  wsUsers['!cols'] = [{ wch: 18 }, { wch: 24 }, { wch: 14 }, { wch: 18 }, { wch: 16 }, { wch: 26 }, { wch: 20 }];
  XLSX.utils.book_append_sheet(wb, wsUsers, 'Users');

  // 1b. Users_Siswa (Terpisah)
  const usersSiswaRows = (data.Users || [])
    .filter((u) => u.Role === 'Siswa')
    .map((u) => [u.Username, u.Password_Hash || '', u.Role, u.NISN_NIP_Terkait || '', u.No_HP || '', u.Nama_Lengkap || '', u.Must_Change_Password ? 'TRUE' : 'FALSE']);
  const wsUsersSiswa = XLSX.utils.aoa_to_sheet([usersHeaders, ...usersSiswaRows]);
  wsUsersSiswa['!cols'] = [{ wch: 18 }, { wch: 24 }, { wch: 14 }, { wch: 18 }, { wch: 16 }, { wch: 26 }, { wch: 20 }];
  XLSX.utils.book_append_sheet(wb, wsUsersSiswa, 'Users_Siswa');

  // 1c. Users_Ortu (Terpisah)
  const usersOrtuRows = (data.Users || [])
    .filter((u) => u.Role === 'Ortu')
    .map((u) => [u.Username, u.Password_Hash || '', u.Role, u.NISN_NIP_Terkait || '', u.No_HP || '', u.Nama_Lengkap || '', u.Must_Change_Password ? 'TRUE' : 'FALSE']);
  const wsUsersOrtu = XLSX.utils.aoa_to_sheet([usersHeaders, ...usersOrtuRows]);
  wsUsersOrtu['!cols'] = [{ wch: 18 }, { wch: 24 }, { wch: 14 }, { wch: 18 }, { wch: 16 }, { wch: 26 }, { wch: 20 }];
  XLSX.utils.book_append_sheet(wb, wsUsersOrtu, 'Users_Ortu');

  // 1d. Users_Guru (Terpisah)
  const usersGuruRows = (data.Users || [])
    .filter((u) => u.Role === 'Walas' || u.Role === 'Guru_Mapel' || u.Role === 'WKS' || u.Role === 'Kepsek')
    .map((u) => [u.Username, u.Password_Hash || '', u.Role, u.NISN_NIP_Terkait || '', u.No_HP || '', u.Nama_Lengkap || '', u.Must_Change_Password ? 'TRUE' : 'FALSE']);
  const wsUsersGuru = XLSX.utils.aoa_to_sheet([usersHeaders, ...usersGuruRows]);
  wsUsersGuru['!cols'] = [{ wch: 18 }, { wch: 24 }, { wch: 14 }, { wch: 18 }, { wch: 16 }, { wch: 26 }, { wch: 20 }];
  XLSX.utils.book_append_sheet(wb, wsUsersGuru, 'Users_Guru');

  // 2. Siswa
  const siswaHeaders = [
    'NISN',
    'Nama',
    'Kelas',
    'No_HP_Ortu',
    'NISN_Ortu_Login',
    'Fingerprint_ID',
    'Fingerprint_Template_JSON',
    'QR_Code_Data',
  ];
  const siswaRows = (data.Siswa || []).map((s) => [
    s.NISN,
    s.Nama,
    s.Kelas,
    s.No_HP_Ortu || '',
    s.NISN_Ortu_Login || s.NISN,
    s.Fingerprint_ID || '',
    s.Fingerprint_Template_JSON || '',
    s.QR_Code_Data || `STAR:${s.NISN}`,
  ]);
  const wsSiswa = XLSX.utils.aoa_to_sheet([siswaHeaders, ...siswaRows]);
  wsSiswa['!cols'] = [
    { wch: 15 },
    { wch: 26 },
    { wch: 14 },
    { wch: 16 },
    { wch: 16 },
    { wch: 24 },
    { wch: 28 },
    { wch: 20 },
  ];
  XLSX.utils.book_append_sheet(wb, wsSiswa, 'Siswa');

  // 3. Guru
  const guruHeaders = ['NIP', 'Nama_Guru', 'Role_Guru', 'Kelas_Wali', 'Mata_Pelajaran', 'No_HP_Guru'];
  const guruRows = (data.Guru || []).map((g) => [
    g.NIP,
    g.Nama_Guru,
    g.Role_Guru,
    g.Kelas_Wali || '',
    g.Mata_Pelajaran || '',
    g.No_HP_Guru || '',
  ]);
  const wsGuru = XLSX.utils.aoa_to_sheet([guruHeaders, ...guruRows]);
  wsGuru['!cols'] = [{ wch: 18 }, { wch: 26 }, { wch: 14 }, { wch: 14 }, { wch: 22 }, { wch: 16 }];
  XLSX.utils.book_append_sheet(wb, wsGuru, 'Guru');

  // 4. Presensi
  const presensiHeaders = [
    'ID',
    'Tanggal',
    'NISN',
    'Nama',
    'Kelas',
    'Jam_Masuk',
    'Jam_Pulang',
    'Status',
    'Foto_Bukti_URL',
    'Latitude',
    'Longitude',
    'Jarak_Meter',
    'Metode',
    'Mata_Pelajaran',
    'Dicatat_Oleh',
    'Alasan_Terlambat',
  ];
  const presensiRows = (data.Presensi || []).map((p) => [
    p.ID,
    p.Tanggal,
    p.NISN,
    p.Nama,
    p.Kelas,
    p.Jam_Masuk,
    p.Jam_Pulang || '',
    p.Status,
    p.Foto_Bukti_URL || '',
    p.Latitude,
    p.Longitude,
    p.Jarak_Meter,
    p.Metode,
    p.Mata_Pelajaran || '',
    p.Dicatat_Oleh || '',
    p.Alasan_Terlambat || '',
  ]);
  const wsPresensi = XLSX.utils.aoa_to_sheet([presensiHeaders, ...presensiRows]);
  wsPresensi['!cols'] = [
    { wch: 22 },
    { wch: 12 },
    { wch: 15 },
    { wch: 24 },
    { wch: 12 },
    { wch: 12 },
    { wch: 12 },
    { wch: 12 },
    { wch: 24 },
    { wch: 13 },
    { wch: 13 },
    { wch: 12 },
    { wch: 18 },
    { wch: 18 },
    { wch: 20 },
    { wch: 30 },
  ];
  XLSX.utils.book_append_sheet(wb, wsPresensi, 'Presensi');

  // 5. Izin
  const izinHeaders = [
    'ID',
    'Tanggal',
    'NISN',
    'Nama',
    'Kelas',
    'Jenis',
    'Alasan',
    'Bukti_Foto_URL',
    'Status_Approve',
    'Diapprove_Oleh',
    'Durasi_Hari',
    'Tipe_Pemohon',
  ];
  const izinRows = (data.Izin || []).map((i) => [
    i.ID,
    i.Tanggal,
    i.NISN,
    i.Nama,
    i.Kelas,
    i.Jenis,
    i.Alasan,
    i.Bukti_Foto_URL || '',
    i.Status_Approve,
    i.Diapprove_Oleh || '',
    i.Durasi_Hari || 1,
    i.Tipe_Pemohon || 'Siswa',
  ]);
  const wsIzin = XLSX.utils.aoa_to_sheet([izinHeaders, ...izinRows]);
  wsIzin['!cols'] = [
    { wch: 20 },
    { wch: 12 },
    { wch: 15 },
    { wch: 24 },
    { wch: 12 },
    { wch: 10 },
    { wch: 30 },
    { wch: 22 },
    { wch: 14 },
    { wch: 22 },
    { wch: 12 },
    { wch: 14 },
  ];
  XLSX.utils.book_append_sheet(wb, wsIzin, 'Izin');

  // 6. Setting_Sekolah
  const s = data.Setting_Sekolah;
  const settingHeaders = [
    'Nama_Sekolah',
    'Tahun_Ajaran',
    'Semester',
    'Alamat_Sekolah',
    'Latitude_Sekolah',
    'Longitude_Sekolah',
    'Radius_Meter',
    'Jam_Batas_Terlambat',
    'Jam_Pulang_Min',
    'Auto_Sync_Interval_Min',
    'Spreadsheet_URL',
    'Logo_Sekolah_URL',
    'Banner_Sekolah_URL',
    'Nama_Kepsek',
    'NIP_Kepsek',
    'Nama_WKS',
    'NIP_WKS',
    'TTD_Barcode_Aktif',
    'Role_Permissions',
  ];
  const settingRows = s
    ? [
        [
          s.Nama_Sekolah,
          s.Tahun_Ajaran || '2025/2026',
          s.Semester || 'Gasal',
          s.Alamat_Sekolah || '',
          s.Latitude_Sekolah,
          s.Longitude_Sekolah,
          s.Radius_Meter,
          s.Jam_Batas_Terlambat,
          s.Jam_Pulang_Min,
          s.Auto_Sync_Interval_Min ?? 5,
          s.Spreadsheet_URL || '',
          s.Logo_Sekolah_URL || '',
          s.Banner_Sekolah_URL || '',
          s.Nama_Kepsek || '',
          s.NIP_Kepsek || '',
          s.Nama_WKS || '',
          s.NIP_WKS || '',
          s.TTD_Barcode_Aktif !== false ? 'TRUE' : 'FALSE',
          s.Role_Permissions ? JSON.stringify(s.Role_Permissions) : '',
        ],
      ]
    : [];
  const wsSetting = XLSX.utils.aoa_to_sheet([settingHeaders, ...settingRows]);
  wsSetting['!cols'] = [
    { wch: 34 },
    { wch: 14 },
    { wch: 12 },
    { wch: 34 },
    { wch: 16 },
    { wch: 16 },
    { wch: 14 },
    { wch: 18 },
    { wch: 16 },
    { wch: 20 },
    { wch: 36 },
    { wch: 26 },
    { wch: 26 },
    { wch: 26 },
    { wch: 20 },
    { wch: 26 },
    { wch: 20 },
    { wch: 16 },
    { wch: 48 },
  ];
  XLSX.utils.book_append_sheet(wb, wsSetting, 'Setting_Sekolah');

  // 7. Pelanggaran
  const pelanggaranHeaders = [
    'ID',
    'Tanggal',
    'NISN',
    'Nama',
    'Kelas',
    'Jenis_Pelanggaran',
    'Keterangan',
    'Tindak_Lanjut',
  ];
  const pelanggaranRows = (data.Pelanggaran || []).map((p) => [
    p.ID,
    p.Tanggal,
    p.NISN,
    p.Nama,
    p.Kelas,
    p.Jenis_Pelanggaran,
    p.Keterangan,
    p.Tindak_Lanjut,
  ]);
  const wsPelanggaran = XLSX.utils.aoa_to_sheet([pelanggaranHeaders, ...pelanggaranRows]);
  wsPelanggaran['!cols'] = [
    { wch: 20 },
    { wch: 12 },
    { wch: 15 },
    { wch: 24 },
    { wch: 12 },
    { wch: 18 },
    { wch: 32 },
    { wch: 26 },
  ];
  XLSX.utils.book_append_sheet(wb, wsPelanggaran, 'Pelanggaran');

  // 8. Kelas (Tambahan Terpadu)
  if (Array.isArray(data.Kelas)) {
    const kelasHeaders = ['Nama_Kelas', 'Tingkat', 'Wali_Kelas_NIP', 'Kapasitas'];
    const kelasRows = data.Kelas.map((k) => [
      k.Nama_Kelas,
      k.Tingkat,
      k.Wali_Kelas_NIP || '',
      k.Kapasitas || 36,
    ]);
    const wsKelas = XLSX.utils.aoa_to_sheet([kelasHeaders, ...kelasRows]);
    wsKelas['!cols'] = [{ wch: 16 }, { wch: 10 }, { wch: 22 }, { wch: 12 }];
    XLSX.utils.book_append_sheet(wb, wsKelas, 'Kelas');
  }

  // 11. Log_WA
  const waHeaders = ['ID', 'Timestamp', 'Target_HP', 'Nama_Penerima', 'Jenis', 'Status', 'Detail'];
  const waRows = (data.Log_WA || []).map((w) => [
    w.ID,
    w.Timestamp,
    w.Target_HP,
    w.Nama_Penerima,
    w.Jenis,
    w.Status,
    w.Detail,
  ]);
  const wsWa = XLSX.utils.aoa_to_sheet([waHeaders, ...waRows]);
  wsWa['!cols'] = [
    { wch: 20 },
    { wch: 24 },
    { wch: 18 },
    { wch: 24 },
    { wch: 22 },
    { wch: 14 },
    { wch: 34 },
  ];
  XLSX.utils.book_append_sheet(wb, wsWa, 'Log_WA');

  // 12. Log_Aktivitas
  const actHeaders = ['ID', 'Timestamp', 'Username', 'Nama', 'Role', 'Kategori', 'Aksi', 'Detail'];
  const actRows = (data.Log_Aktivitas || []).map((a) => [
    a.ID,
    a.Timestamp,
    a.Username,
    a.Nama,
    a.Role,
    a.Kategori,
    a.Aksi,
    a.Detail,
  ]);
  const wsAct = XLSX.utils.aoa_to_sheet([actHeaders, ...actRows]);
  wsAct['!cols'] = [
    { wch: 22 },
    { wch: 24 },
    { wch: 20 },
    { wch: 24 },
    { wch: 14 },
    { wch: 14 },
    { wch: 28 },
    { wch: 44 },
  ];
  XLSX.utils.book_append_sheet(wb, wsAct, 'Log_Aktivitas');

  const safeTa = (s?.Tahun_Ajaran || '2025/2026').replace(/[\/\\]/g, '-');
  const sem = s?.Semester || 'Gasal';
  const fileName = `STAR_Database_Spreadsheet_${safeTa}_${sem}_${wibTodayISO()}.xlsx`;
  XLSX.writeFile(wb, fileName);
  return fileName;
}

export function exportGuruTemplateExcel(): void {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([
    ['NIP', 'Nama_Guru', 'Role_Guru', 'Kelas_Wali', 'Mata_Pelajaran', 'No_HP_Guru'],
    ['198801012015031001', 'Contoh Guru Walas, S.Pd.', 'Walas', 'X.A', 'Matematika', '6281299990001'],
    ['', 'Contoh Guru Mapel (Tanpa NIP), S.Kom.', 'Mapel', '', 'Informatika', '6281299990002'],
    ['', 'Contoh Kepala Sekolah, M.Pd.', 'Kepsek', '', 'Manajemen Pendidikan', '6281299990003'],
    ['', 'Contoh WKS Kesiswaan, S.Pd.', 'WKS', '', 'Bimbingan Konseling', '6281299990004'],
  ]);
  ws['!cols'] = [{ wch: 20 }, { wch: 32 }, { wch: 14 }, { wch: 14 }, { wch: 24 }, { wch: 16 }];
  XLSX.utils.book_append_sheet(wb, ws, 'Template_Guru');

  const wsRef = XLSX.utils.aoa_to_sheet([
    ['KODE Role_Guru', 'Nama Kategori / Jabatan', 'Alias yang Diterima Saat Import', 'Hak Akses & Keterangan'],
    ['Kepsek', 'Kepala Sekolah', 'Kepsek, Kepala Sekolah', 'Monitoring seluruh sekolah, approval izin guru, TTD barcode laporan'],
    ['WKS', 'Wakil Kepala Sekolah / Kesiswaan', 'WKS, WKS Kesiswaan, Wakasek, Wakil Kepala Sekolah', 'Approval izin >3 hari, kelola pelanggaran, surat panggilan, TTD barcode'],
    ['Walas', 'Wali Kelas', 'Walas, Wali Kelas, Guru Wali, WK', 'Kelola presensi & izin siswa di kelas wali (isi kolom Kelas_Wali, mis. X.A)'],
    ['Mapel', 'Guru Mata Pelajaran (Default)', 'Mapel, Guru Mapel, Guru_Mapel, Guru', 'Scan QR cepat saat jam pelajaran mapel (Kelas_Wali boleh dikosongkan)'],
    [],
    ['ATURAN KOLOM', 'Wajib / Opsional', 'Format Penulisan', 'Catatan Penting'],
    ['NIP', 'Opsional (Boleh Kosong)', 'Angka NIP atau kosongkan', 'Jika guru belum punya NIP, cukup kosongkan sel (jangan diisi "-" yang sama; sistem tetap menganggap "-" sebagai kosong). Akun login otomatis dibuat dari nama guru.'],
    ['Nama_Guru', 'Wajib Diisi', 'Nama lengkap beserta gelar', 'Digunakan sebagai identitas unik jika NIP dikosongkan'],
    ['Role_Guru', 'Wajib (Default: Mapel)', 'Kepsek / WKS / Walas / Mapel', 'Jika kosong atau tidak dikenali otomatis diset ke Mapel'],
    ['Kelas_Wali', 'Wajib jika Role = Walas', 'Contoh: X.A, XI.B, XII.C', 'Kosongkan untuk Kepsek, WKS, dan Guru Mapel'],
    ['Mata_Pelajaran', 'Opsional', 'Contoh: Matematika, Informatika', 'Mata pelajaran yang diampu'],
    ['No_HP_Guru', 'Opsional', 'Format 628xxxxxxxxxx', 'Nomor WhatsApp aktif guru'],
  ]);
  wsRef['!cols'] = [{ wch: 18 }, { wch: 28 }, { wch: 34 }, { wch: 64 }];
  XLSX.utils.book_append_sheet(wb, wsRef, 'Referensi_Kategori');

  XLSX.writeFile(wb, 'Template_Import_Guru_STAR.xlsx');
}

export function exportKelasTemplateExcel(): void {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([
    ['Nama_Kelas', 'Tingkat', 'Wali_Kelas_NIP', 'Kapasitas'],
    ['X.A', 'X', '198801012015031001', 36],
    ['X.B', 'X', '', 36],
    ['XI.A', 'XI', '', 36],
    ['XII.A', 'XII', '', 36],
  ]);
  ws['!cols'] = [{ wch: 16 }, { wch: 10 }, { wch: 22 }, { wch: 12 }];
  XLSX.utils.book_append_sheet(wb, ws, 'Template_Kelas');
  XLSX.writeFile(wb, 'Template_Import_Kelas_STAR.xlsx');
}

export async function exportBukuPanduanPDF(params: {
  setting?: SheetSettingSekolah | null;
  sections: Array<{ title: string; points: string[] }>;
  sheetHeaders: Array<{ name: string; cols: string }>;
  roleLabel?: string;
}): Promise<string> {
  const doc = new jsPDF('p', 'mm', 'a4');
  const logoInfo = await loadLogoBase64(params.setting?.Logo_Sekolah_URL);
  const schoolName = params.setting?.Nama_Sekolah || 'SMA Tarakanita Citra Raya';

  if (logoInfo) {
    doc.addImage(logoInfo.dataUrl, logoInfo.format, 14, 10, 20, 20);
  }
  doc.setTextColor(30, 58, 138);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(
    params.roleLabel
      ? `BUKU PANDUAN STAR — PERAN ${params.roleLabel.toUpperCase()}`
      : 'BUKU PANDUAN RESMI APLIKASI STAR',
    38,
    16,
  );
  doc.setFontSize(10);
  doc.setTextColor(30, 41, 59);
  doc.text(`School of Tarakanita Attendance Record — ${schoolName}`, 38, 22);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text('Kedisiplinan yang Terdata dengan Presisi. | Versi 1.3.0 - 2026 | Pengembang: Antonius Seno Pratomo', 38, 27);
  doc.setDrawColor(212, 175, 55);
  doc.setLineWidth(0.8);
  doc.line(14, 33, 196, 33);

  let y = 41;
  params.sections.forEach((sec, idx) => {
    if (y > 265) {
      doc.addPage();
      y = 20;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(30, 58, 138);
    doc.text(`${idx + 1}. ${sec.title}`, 14, y);
    y += 5.5;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(30, 41, 59);
    sec.points.forEach((pt) => {
      const wrapped = doc.splitTextToSize(`• ${pt}`, 178) as string[];
      if (y + wrapped.length * 4.5 > 278) {
        doc.addPage();
        y = 20;
      }
      doc.text(wrapped, 16, y);
      y += wrapped.length * 4.5 + 1.5;
    });
    y += 3;
  });

  if (params.sheetHeaders.length > 0) {
    if (y > 240) {
      doc.addPage();
      y = 20;
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(30, 58, 138);
    doc.text('Struktur Kolom Database Google Spreadsheet (STAR)', 14, y);

    autoTable(doc, {
      startY: y + 4,
      head: [['Nama Sheet', 'Kolom Header Wajib']],
      body: params.sheetHeaders.map((s) => [s.name, s.cols]),
      styles: { fontSize: 7.5, cellPadding: 2.5 },
      headStyles: { fillColor: [30, 58, 138], textColor: 255, fontStyle: 'bold' },
      columnStyles: { 0: { cellWidth: 34, fontStyle: 'bold' } },
    });
  }

  const safeRole = params.roleLabel
    ? `_${params.roleLabel.replace(/[^a-zA-Z0-9]+/g, '_')}`
    : '';
  const fileName = `Buku_Panduan_STAR${safeRole}_v1.3.0_${wibTodayISO()}.pdf`;
  doc.save(fileName);
  return fileName;
}

export function parseDatabaseExcelWorkbook(buffer: ArrayBuffer): Record<string, unknown> {
  const wb = XLSX.read(buffer, { type: 'array' });
  const result: Record<string, unknown> = {};
  const sheetNames = [
    'Users',
    'Users_Siswa',
    'Users_Ortu',
    'Users_Guru',
    'Siswa',
    'Guru',
    'Kelas',
    'Presensi',
    'Izin',
    'Setting_Sekolah',
    'Pelanggaran',
    'Log_WA',
    'Log_Aktivitas',
  ];
  for (const name of sheetNames) {
    const ws = wb.Sheets[name];
    if (!ws) continue;
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '', raw: false });
    if (name === 'Setting_Sekolah') {
      if (rows[0]) {
        const s = { ...rows[0] };
        if (typeof s.TTD_Barcode_Aktif === 'string') {
          s.TTD_Barcode_Aktif = s.TTD_Barcode_Aktif.toUpperCase() !== 'FALSE';
        }
        result.Setting_Sekolah = s;
      }
    } else {
      result[name] = rows;
    }
  }
  return result;
}
