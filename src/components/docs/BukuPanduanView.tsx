import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  CalendarCheck,
  Check,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Database,
  Download,
  FileBarChart2,
  FileSpreadsheet,
  Fingerprint,
  FolderArchive,
  KeyRound,
  Layers,
  MessageSquare,
  QrCode,
  Rocket,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  UserCheck,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { FULL_GOOGLE_APPS_SCRIPT } from '../../lib/apps-script-source';
import { withBasePath } from '../../lib/base-path';
import { exportBukuPanduanPDF } from '../../lib/export-utils';
import { GuideScreenshotCard } from './GuideScreenshots';
import { TablePagination } from '../ui/TablePagination';
import type { UserRole } from '../../types/star';

interface BukuPanduanViewProps {
  username?: string;
}

type ChapterId =
  | 'navigasi'
  | 'master'
  | 'absen'
  | 'laporan'
  | 'roles'
  | 'database'
  | 'script'
  | 'api'
  | 'kepsek_monitor'
  | 'kepsek_izin'
  | 'wks_monitor'
  | 'wks_pelanggaran'
  | 'wks_izin'
  | 'walas_absensi'
  | 'walas_izin'
  | 'walas_rekap'
  | 'guru_scan'
  | 'guru_tabel'
  | 'siswa_riwayat'
  | 'siswa_izin'
  | 'ortu_riwayat'
  | 'ortu_laporan';

interface ChapterTab {
  id: ChapterId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const ROLE_LABELS: Record<UserRole, string> = {
  Admin: 'Admin / Operator TU',
  Kepsek: 'Kepala Sekolah',
  WKS: 'WKS Kesiswaan',
  Walas: 'Wali Kelas',
  Guru_Mapel: 'Guru Mata Pelajaran',
  Siswa: 'Siswa',
  Ortu: 'Orang Tua / Wali',
};

const ROLE_CHAPTERS: Record<UserRole, ChapterTab[]> = {
  Admin: [
    { id: 'navigasi', label: '1. Login, Navigasi & Sync Header', icon: Smartphone },
    { id: 'master', label: '2. Siswa, Fingerprint & Guru', icon: Layers },
    { id: 'absen', label: '3. Presensi Fingerprint & Barcode', icon: Fingerprint },
    { id: 'laporan', label: '4. Laporan & 3 TTD Barcode', icon: FileBarChart2 },
    { id: 'roles', label: '5. 7 Peran & Backup/Restore', icon: ShieldCheck },
    { id: 'database', label: '6. Pengaturan & Database Sync', icon: Database },
    { id: 'script', label: '7. Script Google (v1.2.8)', icon: Code2 },
    { id: 'api', label: '8. Server 7410, /star/, APK & API', icon: KeyRound },
  ],
  Kepsek: [
    { id: 'navigasi', label: '1. Navigasi, Sync Header & Profil', icon: Smartphone },
    { id: 'kepsek_monitor', label: '2. Dashboard & Siswa Bermasalah', icon: ShieldAlert },
    { id: 'kepsek_izin', label: '3. Persetujuan Izin Guru & Staf', icon: UserCheck },
    { id: 'laporan', label: '4. Laporan, Edit & 3 TTD Barcode', icon: FileBarChart2 },
  ],
  WKS: [
    { id: 'navigasi', label: '1. Navigasi, Sync Header & Profil', icon: Smartphone },
    { id: 'wks_monitor', label: '2. Scan Gerbang, Terlambat & Edit', icon: ShieldAlert },
    { id: 'wks_pelanggaran', label: '3. Pelanggaran & Surat Panggilan', icon: FileBarChart2 },
    { id: 'wks_izin', label: '4. Rekap Izin > 3 Hari & Laporan', icon: UserCheck },
  ],
  Walas: [
    { id: 'navigasi', label: '1. Navigasi, Sync Header & Profil', icon: Smartphone },
    { id: 'walas_absensi', label: '2. Absensi Kelas, Scan & Manual', icon: CalendarCheck },
    { id: 'walas_izin', label: '3. Persetujuan Izin Kelas (Filter)', icon: UserCheck },
    { id: 'walas_rekap', label: '4. Rekap Bulanan, WA & Laporan', icon: FileBarChart2 },
  ],
  Guru_Mapel: [
    { id: 'navigasi', label: '1. Navigasi, Sync Header & Profil', icon: Smartphone },
    { id: 'guru_scan', label: '2. Scan Fingerprint/QR & Mapel', icon: QrCode },
    { id: 'guru_tabel', label: '3. Tabel Kehadiran Mapel & Laporan', icon: FileBarChart2 },
  ],
  Siswa: [
    { id: 'navigasi', label: '1. Login, Sync Header & Profil', icon: Smartphone },
    { id: 'absen', label: '2. Fingerprint Attendance & Barcode', icon: Fingerprint },
    { id: 'siswa_riwayat', label: '3. Grafik, Validasi & Riwayat', icon: CalendarCheck },
    { id: 'siswa_izin', label: '4. Ajukan Izin/Sakit & Laporan', icon: FileBarChart2 },
  ],
  Ortu: [
    { id: 'navigasi', label: '1. Login, Sync Header & Dashboard', icon: Smartphone },
    { id: 'ortu_riwayat', label: '2. Riwayat Anak, Alasan & Log WA', icon: MessageSquare },
    { id: 'ortu_laporan', label: '3. Unduh Laporan Kehadiran (PDF)', icon: FileBarChart2 },
  ],
};

const SHEET_HEADERS: Array<{ name: string; cols: string }> = [
  {
    name: 'Users',
    cols: 'Username | Password_Hash | Role | NISN_NIP_Terkait | No_HP | Nama_Lengkap | Must_Change_Password',
  },
  {
    name: 'Users_Siswa',
    cols: 'Username | Password_Hash | Role | NISN_NIP_Terkait | No_HP | Nama_Lengkap | Must_Change_Password',
  },
  {
    name: 'Users_Ortu',
    cols: 'Username | Password_Hash | Role | NISN_NIP_Terkait | No_HP | Nama_Lengkap | Must_Change_Password',
  },
  {
    name: 'Users_Guru',
    cols: 'Username | Password_Hash | Role | NISN_NIP_Terkait | No_HP | Nama_Lengkap | Must_Change_Password',
  },
  {
    name: 'Siswa',
    cols: 'NISN | Nama | Kelas | No_HP_Ortu | NISN_Ortu_Login | Fingerprint_ID | Fingerprint_Template_JSON | QR_Code_Data',
  },
  { name: 'Guru', cols: 'NIP | Nama_Guru | Role_Guru | Kelas_Wali | Mata_Pelajaran | No_HP_Guru' },
  { name: 'Kelas', cols: 'Nama_Kelas | Tingkat | Wali_Kelas_NIP | Kapasitas' },
  {
    name: 'Presensi',
    cols: 'ID | Tanggal | NISN | Nama | Kelas | Jam_Masuk | Jam_Pulang | Status | Foto_Bukti_URL | Latitude | Longitude | Jarak_Meter | Metode | Mata_Pelajaran | Dicatat_Oleh | Alasan_Terlambat',
  },
  {
    name: 'Izin',
    cols: 'ID | Tanggal | NISN | Nama | Kelas | Jenis | Alasan | Bukti_Foto_URL | Status_Approve | Diapprove_Oleh | Durasi_Hari | Tipe_Pemohon',
  },
  {
    name: 'Setting_Sekolah',
    cols: 'Nama_Sekolah | Alamat_Sekolah | Latitude_Sekolah | Longitude_Sekolah | Radius_Meter | Jam_Batas_Terlambat | Jam_Pulang_Min | Auto_WA_Presensi_Ortu | Auto_Sync_Interval_Min | Spreadsheet_URL | Logo_Sekolah_URL | Banner_Sekolah_URL | Nama_Kepsek | NIP_Kepsek | Nama_WKS | NIP_WKS | TTD_Barcode_Aktif | Role_Permissions | JWT_Secret',
  },
  { name: 'Pelanggaran', cols: 'ID | Tanggal | NISN | Nama | Kelas | Jenis_Pelanggaran | Keterangan | Tindak_Lanjut' },
  { name: 'Log_WA', cols: 'ID | Timestamp | Target_HP | Nama_Penerima | Jenis | Pesan | Status | Detail' },
  { name: 'Log_Aktivitas', cols: 'ID | Timestamp | Username | Nama | Role | Kategori | Aksi | Detail' },
];

const PDF_SECTIONS_BY_ROLE: Record<UserRole, Array<{ title: string; points: string[] }>> = {
  Admin: [
    {
      title: 'Database Terpusat Lintas Perangkat, Pull Saat Login & Status Online 1 Menit',
      points: [
        'Begitu server lokal (port 7410 atau portal http://tarakanita.ddns.net/star/) terhubung dengan Google Spreadsheet & Apps Script v1.2.8, seluruh komputer/HP lain otomatis mengakses database yang sama tanpa perlu input ulang URL Spreadsheet/Apps Script.',
        'Setiap proses login otomatis menarik data terbaru dari Google Sheets, dan seluruh perubahan data di semua fitur langsung dikirim (push) seketika secara real-time.',
        'Status konektivitas Spreadsheet ("Online" / "Offline") diperbarui real-time melalui SSE di side menu, header, serta halaman Database setiap 1 menit (atau via tombol Cek Koneksi), dan seluruh notifikasi otomatis menutup dalam 5 detik.',
      ],
    },
    {
      title: 'Logo Yayasan Tarakanita, Data Siswa, Fingerprint & Generate Akun',
      points: [
        'Logo, ikon dashboard, splash screen, login, dan ikon PWA/favicon menggunakan lambang resmi Yayasan Tarakanita secara default (dapat disesuaikan di menu Sekolah, Logo & TTD).',
        'Data Siswa mendukung Template & Import Excel (.xlsx) dengan preservasi angka 0 di depan NISN serta registrasi sidik jari (Fingerprint_ID & Fingerprint_Template_JSON) via WebAuthn HTTPS, scanner USB, atau Mode Sensor Sekolah untuk HTTP LAN.',
        'Tombol Generate Akun Siswa & Orang Tua memisahkan akun Siswa di sheet Users_Siswa dan akun Orang Tua di sheet khusus Users_Ortu secara idempoten dan rapi.',
      ],
    },
    {
      title: 'Sekolah, Laporan 3 TTD Barcode (KS/WKS/Walas) & Backup 13-Sheet',
      points: [
        'Pengaturan default SMA Tarakanita Citra Raya (Radius 100 meter, Batas Terlambat 06:55 WIB, Jam Pulang 14:35 WIB) dengan pencarian lokasi pada Peta Leaflet.',
        'Menu Laporan mendukung filter Bulan/Kelas/Status, Edit Kehadiran, Alasan Keterlambatan, Export Excel (.xlsx), dan PDF lengkap dengan 3 kolom TTD Barcode (Kepala Sekolah, Wakil Kepala Sekolah, dan Wali Kelas).',
        'Backup & Restore mencakup 13-Sheet (.json/.xlsx) termasuk sheet terpisah Users_Ortu, Log_Aktivitas, dan kolom Fingerprint siswa.',
      ],
    },
    {
      title: 'Database 13-Sheet (Code.gs v1.2.8), Bersihkan Log Aktivitas & WhatsApp Fonnte',
      points: [
        'Menu Database & Fonnte -> Tab Database & Auto-Sync menyatukan status Online/Offline 1 menit, Kirim/Tarik Data cepat, Auto-Sync, struktur 13-Sheet, dan salin Code.gs v1.2.8.',
        'Tab Log Aktivitas Aplikasi mencatat seluruh aktivitas penting dan menyediakan tombol "Bersihkan Log Aktivitas" untuk mengosongkan seluruh riwayat log aktivitas lokal maupun Spreadsheet sekaligus.',
        'Tab Fonnte WhatsApp API mengatur token device Fonnte serta log notifikasi masuk/terlambat/alpa 08:00 yang tersimpan ke sheet Log_WA.',
      ],
    },
    {
      title: 'Server Lokal Port 7410, Subpath /star/ & Build APK Otomatis (Node 24 + Java 21)',
      points: [
        'Server lokal sekolah berjalan pada default port 7410 via "npm run server:local" atau "npm run start:local", mendukung subpath http://tarakanita.ddns.net/star/ sekaligus akses langsung LAN.',
        'Workflow GitHub Actions (.github/workflows/build-apk.yml) berjalan di Node.js 24 & Java 21 untuk mengompilasi Android APK (STAR-Attendance-v1.2.8.apk) otomatis setiap kali ada git push.',
        'File APK Android siap diunduh dari tab Actions -> Artifacts di GitHub untuk langsung dipasang di HP Android tanpa Google Play Store.',
      ],
    },
  ],
  Kepsek: [
    {
      title: 'Akses Portal /star/ Terpusat, Status Online 1 Menit & Reset Password',
      points: [
        'Akses STAR melalui http://tarakanita.ddns.net/star/ (atau IP LAN port 7410) dari komputer atau HP mana pun tanpa input ulang pengaturan database; sistem otomatis menarik data terbaru saat login.',
        'Side menu dan header atas menampilkan status koneksi Google Spreadsheet secara real-time ("Online" / "Offline", dicek otomatis setiap 1 menit), dan setiap perubahan langsung tersinkron ke database.',
        'Klik ikon Profil Pengguna di kanan atas untuk melakukan Reset Password langsung tanpa memasukkan password lama; seluruh notifikasi sukses/gagal otomatis tertutup dalam 5 detik.',
      ],
    },
    {
      title: 'Dashboard Eksekutif, Rekap Per Tingkat & Siswa Bermasalah',
      points: [
        'Pantau grafik tren kehadiran mingguan serta persentase hadir per tingkat (X, XI, XII) secara real-time dengan logo resmi Tarakanita di dashboard.',
        'Pada panel Siswa Bermasalah, gunakan pencarian, filter Kelas, dan Kategori (Alpa >= 2x atau Terlambat >= 3x) serta tinjau Alasan Keterlambatan siswa.',
      ],
    },
    {
      title: 'Persetujuan Izin Guru & Staf (Langsung Sinkron ke Database)',
      points: [
        'Buka menu Izin Guru & Staf untuk menyetujui atau menolak pengajuan izin guru maupun staf; setiap persetujuan langsung dikirim ke Google Sheets.',
        'Gunakan filter Pencarian, Status Approve (Pending/Approved/Rejected), Jenis (Izin/Sakit), dan Tanggal agar pengecekan lebih cepat.',
      ],
    },
    {
      title: 'Laporan Terpadu, Edit Kehadiran & 3 TTD Barcode (KS, WKS, Walas)',
      points: [
        'Pada menu Laporan -> Log Presensi Harian, Kepala Sekolah dapat menekan Edit untuk mengoreksi Status, Jam Masuk/Pulang, atau Alasan Keterlambatan siswa.',
        'Ekspor laporan resmi dalam format Excel atau PDF ber-kop sekolah lengkap dengan 3 kolom TTD Barcode (Kepala Sekolah, Wakil Kepala Sekolah, dan Wali Kelas).',
      ],
    },
  ],
  WKS: [
    {
      title: 'Akses Portal /star/ Terpusat, Status Online Real-Time & Reset Password',
      points: [
        'Buka portal http://tarakanita.ddns.net/star/ atau aplikasi PWA/APK Android tanpa perlu konfigurasi ulang database; saat login sistem langsung menarik data terbaru dari Google Sheets.',
        'Side menu dan header menampilkan status Spreadsheet ("Online" / "Offline" per 1 menit) secara real-time; semua notifikasi otomatis tertutup dalam 5 detik.',
        'Klik ikon Profil di pojok kanan atas untuk Reset Password tanpa password lama dengan fitur tampil/sembunyikan password.',
      ],
    },
    {
      title: 'Scan Barcode & Fingerprint Gerbang (WIB), Monitoring Terlambat & Edit',
      points: [
        'Gunakan menu Scan Barcode & Fingerprint untuk memindai QR siswa atau sidik jari (WebAuthn HTTPS, USB fingerprint reader, maupun Mode Sensor Sekolah di HTTP LAN) pada mode Masuk/Pulang memakai waktu WIB (Asia/Jakarta).',
        'Di menu Monitoring Terlambat, tinjau alasan keterlambatan siswa, saring daftar berdasarkan Nama/NISN/Kelas/Tanggal, edit presensi, atau klik Kirim Teguran WA (langsung tersinkron ke Sheets).',
        'Pada bagian Siswa Bermasalah, saring siswa berdasarkan Kelas maupun Kategori (Alpa / Terlambat berulang).',
      ],
    },
    {
      title: 'Data Pelanggaran & Cetak Surat Panggilan Orang Tua (PDF)',
      points: [
        'Catat jenis pelanggaran, keterangan (otomatis menyertakan alasan keterlambatan bila ada), dan tindak lanjut pada halaman Data Pelanggaran.',
        'Cetak Surat Panggilan Orang Tua resmi berformat PDF hanya dengan satu kali klik.',
      ],
    },
    {
      title: 'Rekap Izin (> 3 Hari) & Laporan Sekolah 3 TTD Barcode',
      points: [
        'Saring pengajuan izin panjang (> 3 hari) maupun seluruh izin berdasarkan Status Approve, Jenis, Tanggal, dan Pencarian, lalu klik Setujui atau Tolak.',
        'Akses menu Laporan untuk mengunduh rekap bulanan PDF/Excel dengan 3 kolom TTD Barcode (Kepala Sekolah, WKS, Wali Kelas).',
      ],
    },
  ],
  Walas: [
    {
      title: 'Akses Portal /star/ Terpusat, Status Online Real-Time & Reset Password',
      points: [
        'Akses STAR di http://tarakanita.ddns.net/star/ dari perangkat apa pun tanpa setting ulang database. Saat login sistem langsung menarik data terbaru dan status Spreadsheet ("Online" / "Offline") diperbarui tiap 1 menit.',
        'Gunakan Top Bar ikon cepat untuk Scan Barcode & Fingerprint, Absensi Kelas, Izin Kelas, Kirim WA, atau Laporan; seluruh notifikasi aksi otomatis tertutup dalam 5 detik.',
      ],
    },
    {
      title: 'Scan Gerbang, Absensi Kelas Saya, Absen Manual & Edit Kehadiran',
      points: [
        'Wali Kelas dapat membantu memindai Barcode (kamera QR dengan auto-fallback kamera depan/belakang) atau Fingerprint siswa melalui menu Scan Barcode & Fingerprint.',
        'Di menu Absensi Kelas Saya, gunakan Filter Per Hari, Status, Pencarian, serta formulir Absen Manual bila ada siswa yang terkendala perangkat — setiap input langsung dikirim ke database.',
        'Tekan tombol Edit pada log kehadiran kelas Anda untuk memperbaiki Status, Jam Masuk/Pulang, serta Alasan Keterlambatan siswa.',
      ],
    },
    {
      title: 'Persetujuan Izin Kelas Saya (Filter & Sync Langsung)',
      points: [
        'Di menu Izin Kelas Saya, gunakan filter Pencarian, Status Approve, Jenis (Izin/Sakit), dan Tanggal untuk menyaring pengajuan siswa.',
        'Periksa alasan, durasi hari tidak masuk, serta foto surat sebelum menekan Setujui atau Tolak.',
      ],
    },
    {
      title: 'Rekap Bulanan, Broadcast WA Massal & Laporan 3 TTD Barcode',
      points: [
        'Gunakan fitur Kirim Rekap WA Kelas (via Fonnte Gateway) atau tombol Antrean WA Pribadi (wa.me langsung dari HP/WhatsApp Web Wali Kelas) pada halaman Absensi Kelas Saya.',
        'Buka menu Laporan untuk mencetak rekap bulanan atau log harian kelas dalam format Excel/PDF dengan 3 kolom TTD Barcode (Kepala Sekolah, WKS, Wali Kelas).',
      ],
    },
  ],
  Guru_Mapel: [
    {
      title: 'Akses Portal /star/ Terpusat, Status Online Real-Time & Reset Password',
      points: [
        'Login di http://tarakanita.ddns.net/star/ (atau jaringan lokal port 7410 / APK Android) tanpa input ulang link database; data langsung ditarik saat login.',
        'Side menu dan header menampilkan status Spreadsheet ("Online" / "Offline", dicek otomatis per 1 menit) serta ikon Profil untuk Reset Password; notifikasi aksi menutup otomatis dalam 5 detik.',
      ],
    },
    {
      title: 'Scan Fingerprint/Barcode Area Sekolah & Mode Cepat Scan QR Mapel',
      points: [
        'Saat bertugas piket gerbang, gunakan menu Scan Barcode & Fingerprint untuk memindai sidik jari siswa (WebAuthn HTTPS, USB reader, atau sensor sekolah) maupun barcode kehadiran (WIB).',
        'Di menu Absensi Per Mapel, pilih Kelas target dan Mata Pelajaran, tentukan Status Cepat, lalu pindai QR siswa atau klik tombol H/T/I/S pada Daftar Siswa Kelas (langsung tersinkron ke database).',
      ],
    },
    {
      title: 'Tabel Kehadiran Mata Pelajaran, Filter & Laporan 3 TTD Barcode',
      points: [
        'Pada menu Absensi Mapel tersedia ringkasan jumlah Hadir, Terlambat, Izin, Sakit, dan Alpa serta Tabel Kehadiran Mata Pelajaran lengkap.',
        'Saring tabel berdasarkan Tanggal, Mapel, Status, dan Nama/NISN, serta akses menu Laporan untuk ekspor PDF/Excel ber-3 TTD Barcode.',
      ],
    },
  ],
  Siswa: [
    {
      title: 'Login Portal /star/ Otomatis, Status Online & Reset Password',
      points: [
        'Buka http://tarakanita.ddns.net/star/ (atau pasang PWA / APK Android), lalu masuk memakai Username/NISN dan Password tanpa perlu mengatur database; data kehadiran terbaru langsung ditarik saat login.',
        'Side menu dan header menampilkan status konektivitas Google Sheets ("Online" / "Offline" per 1 menit) secara real-time, serta notifikasi hasil aksi otomatis menutup dalam 5 detik.',
        'Klik Profil di pojok kanan atas untuk Reset Password kapan saja tanpa password lama.',
      ],
    },
    {
      title: 'Fingerprint Attendance (HTTPS & HTTP LAN) serta Barcode Petugas',
      points: [
        'Panel Fingerprint Attendance di Dashboard memakai waktu WIB (Asia/Jakarta): pilih mode Absen Masuk/Pulang, pastikan GPS dalam radius 100m sekolah, lalu sentuh pad sensor sidik jari (otomatis memakai WebAuthn di HTTPS atau Mode Sensor Sekolah yang aman saat diakses via HTTP LAN).',
        'Jika sidik jari belum terdaftar, pilih jari Anda dan tekan Daftarkan langsung di panel sensor. Bila berstatus Terlambat, isi Alasan Keterlambatan yang muncul di panel.',
        'Kartu Barcode Presensi Siswa berformat standar STAR tetap tampil di Dashboard untuk dipindai petugas (WKS/Walas/Guru) melalui kamera QR maupun USB barcode reader.',
      ],
    },
    {
      title: 'Status Validasi Harian, Grafik Bulanan & Riwayat Kehadiran',
      points: [
        'Dashboard menampilkan logo resmi Tarakanita, notifikasi status validasi harian instan, serta grafik persentase kehadiran bulanan.',
        'Di menu Riwayat Kehadiran, saring data memakai Pencarian, Status, dan Tanggal untuk melihat jam masuk/pulang, metode (GPS+Fingerprint / Scan Petugas), dan alasan keterlambatan.',
      ],
    },
    {
      title: 'Ajukan Izin / Sakit (Keterangan Durasi Hari) & Laporan 3 TTD',
      points: [
        'Pada formulir Ajukan Izin / Sakit, pilih Jenis Pengajuan (Izin atau Sakit) lalu isi Lama / Durasi Tidak Masuk (Jumlah Hari); pengajuan langsung tersinkron ke Google Sheets.',
        'Unggah foto surat keterangan bila ada dan pantau status persetujuan serta cetak Laporan pribadi (PDF ber-3 TTD Barcode / Excel) di menu Laporan.',
      ],
    },
  ],
  Ortu: [
    {
      title: 'Login Portal /star/ Otomatis, Notifikasi Real-Time & Status Online',
      points: [
        'Buka http://tarakanita.ddns.net/star/ (atau pasang PWA / APK Android) dan masuk memakai akun Orang Tua (ortu_<NISN>) tanpa perlu setting link database; data terbaru langsung ditarik saat login.',
        'Aktifkan Notifikasi Push Perangkat di Dashboard Orang Tua agar langsung menerima pemberitahuan real-time saat ananda absen masuk/pulang atau terlambat (terintegrasi dengan WhatsApp Fonnte dan SSE live stream).',
        'Side menu dan header menampilkan status Spreadsheet ("Online" / "Offline" per 1 menit) secara langsung, dan setiap notifikasi di layar otomatis menutup dalam 5 detik.',
      ],
    },
    {
      title: 'Riwayat Ananda (Metode Fingerprint/Barcode, Alasan) & Log WA',
      points: [
        'Pada halaman Riwayat Kehadiran Anak, saring data menggunakan kotak Pencarian, filter Status, dan filter Tanggal untuk melihat metode kehadiran (Fingerprint atau Barcode) serta alasan keterlambatan bila ada.',
        'Pantau Log Notifikasi WhatsApp Fonnte dan kotak masuk notifikasi untuk melihat riwayat pesan kehadiran, keterlambatan, izin, atau rekap bulanan dari sekolah.',
      ],
    },
    {
      title: 'Unduh Laporan Kehadiran Ananda (PDF 3 TTD Barcode & Excel)',
      points: [
        'Buka menu Laporan dari side menu atau ikon Top Bar untuk melihat Rekapitulasi Bulanan dan Log Presensi Harian ananda.',
        'Tekan Export PDF untuk menyimpan laporan resmi sekolah lengkap dengan 3 kolom TTD Barcode (Kepala Sekolah, WKS, Wali Kelas) atau Export Excel untuk arsip pribadi.',
      ],
    },
  ],
};

// GuideScreenshotCard diimpor dari ./GuideScreenshots agar seluruh tangkapan layar selalu sinkron dengan fitur STAR terbaru.

export const BukuPanduanView: React.FC<BukuPanduanViewProps> = ({ username }) => {
  const { settings, user, runBlockingTask } = useAuth();
  const role: UserRole = user?.Role || 'Siswa';
  const roleLabel = ROLE_LABELS[role] || role;
  const visibleChapters = useMemo(() => ROLE_CHAPTERS[role] || ROLE_CHAPTERS.Siswa, [role]);

  const storageKey = `star_panduan_bab_${role}_${username || 'guest'}`;

  const [chapter, setChapter] = useState<ChapterId>(() => {
    try {
      const saved = localStorage.getItem(storageKey) as ChapterId | null;
      if (saved && (ROLE_CHAPTERS[role] || ROLE_CHAPTERS.Siswa).some((c) => c.id === saved)) {
        return saved;
      }
    } catch {
      // ignore storage error
    }
    return (ROLE_CHAPTERS[role] || ROLE_CHAPTERS.Siswa)[0].id;
  });

  useEffect(() => {
    if (!visibleChapters.some((c) => c.id === chapter)) {
      setChapter(visibleChapters[0].id);
    }
  }, [chapter, visibleChapters]);

  const [copied, setCopied] = useState('');
  const [showScriptCode, setShowScriptCode] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfNotice, setPdfNotice] = useState('');
  const [apiDocs, setApiDocs] = useState<{
    title: string;
    authScheme: string;
    endpoints: Array<{ method: string; path: string; auth: string; desc: string }>;
  } | null>(null);
  const [apiPage, setApiPage] = useState(1);
  const [apiPageSize, setApiPageSize] = useState(10);

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, chapter);
    } catch {
      // ignore storage error
    }
  }, [chapter, storageKey]);

  useEffect(() => {
    if (role !== 'Admin') return;
    fetch(withBasePath('/api/docs'))
      .then((r) => r.json())
      .then(setApiDocs)
      .catch(() => {});
  }, [role]);

  const copyText = async (label: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(label);
    setTimeout(() => setCopied(''), 2200);
  };

  const handleDownloadPanduanPdf = async () => {
    setPdfBusy(true);
    setPdfNotice('');
    try {
      await runBlockingTask(
        'Membuat Buku Panduan PDF...',
        async () => {
          const sections = PDF_SECTIONS_BY_ROLE[role] || PDF_SECTIONS_BY_ROLE.Siswa;
          const fileName = await exportBukuPanduanPDF({
            setting: settings,
            sections,
            sheetHeaders: role === 'Admin' ? SHEET_HEADERS : [],
            roleLabel,
          });
          setPdfNotice(`Buku Panduan PDF (${roleLabel}) berhasil diunduh: ${fileName}`);
          setTimeout(() => setPdfNotice(''), 4000);
        },
        `Menyiapkan dokumen Buku Panduan resmi untuk peran ${roleLabel}.`
      );
    } catch {
      setPdfNotice('Gagal membuat file PDF Buku Panduan.');
    } finally {
      setPdfBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Banner + Download Panduan PDF Khusus Role */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#1E3A8A] text-[#D4AF37]">
              <BookOpen className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-base sm:text-xl font-extrabold text-slate-900 dark:text-white">
                  Buku Panduan Khusus {roleLabel}
                </h2>
                <span className="rounded-md bg-[#1E3A8A]/10 dark:bg-[#D4AF37]/20 px-2.5 py-0.5 text-[11px] font-bold text-[#1E3A8A] dark:text-[#D4AF37]">
                  Peran: {roleLabel}
                </span>
              </div>
              <p className="mt-1 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                Panduan penggunaan fitur, filter, dan alur kerja STAR yang disesuaikan khusus untuk peran{' '}
                <strong>{roleLabel}</strong> di HP, Tablet, dan Desktop.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={pdfBusy}
            onClick={() => void handleDownloadPanduanPdf()}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-[#1E3A8A] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#172e6e] dark:bg-[#D4AF37] dark:text-[#11295B] transition whitespace-nowrap min-h-[42px] disabled:opacity-60"
          >
            <Download className="h-4 w-4 shrink-0" />
            <span>{pdfBusy ? 'Menyiapkan PDF...' : `Download Panduan ${roleLabel} (PDF)`}</span>
          </button>
        </div>

        {pdfNotice && (
          <div className="mt-3 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-2 text-xs font-medium text-emerald-700 dark:text-emerald-300">
            {pdfNotice}
          </div>
        )}

        {/* Chapter Switcher */}
        <div className="mt-5 flex gap-2 overflow-x-auto pb-1 sm:flex-wrap">
          {visibleChapters.map((item) => {
            const Icon = item.icon;
            const active = chapter === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setChapter(item.id)}
                className={`inline-flex shrink-0 items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition whitespace-nowrap min-h-[40px] ${
                  active
                    ? 'border-[#1E3A8A] bg-[#1E3A8A] text-white dark:border-[#D4AF37] dark:bg-[#D4AF37] dark:text-[#11295B]'
                    : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* BAB 1: Navigasi, Login & Reset Password (disesuaikan per role) */}
      {chapter === 'navigasi' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-6 space-y-4">
            <GuideScreenshotCard
              variant="login"
              role={role}
              roleLabel={roleLabel}
              caption={
                role === 'Admin'
                  ? 'Tampilan Login Admin: Database Google Spreadsheet 13-Sheet (v1.2.8) terhubung terpusat untuk semua komputer/perangkat tanpa input ulang.'
                  : `Tampilan Login ${roleLabel}: Langsung masuk via portal http://tarakanita.ddns.net/star/ — data otomatis ditarik saat login tanpa setting database.`
              }
            />
            <GuideScreenshotCard
              variant="header_sync"
              role={role}
              roleLabel={roleLabel}
              caption={`Side menu lipat dengan status Online/Offline 1 menit, indikator sinkronisasi di header atas, pintasan ${roleLabel}, serta dialog Reset Password dengan ikon Mata.`}
            />
          </div>
          <div className="lg:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4 text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Navigasi, Status Online Real-Time &amp; Reset Password untuk {roleLabel}
            </h3>

            {role === 'Admin' ? (
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-4 space-y-1.5">
                <p className="font-bold text-[#1E3A8A] dark:text-[#D4AF37]">
                  1. Database Terpusat Lintas Perangkat &amp; Pull Otomatis Saat Login
                </p>
                <ul className="list-disc pl-5 space-y-1 text-xs">
                  <li>
                    Begitu server lokal (port <code>7410</code> / <code>http://tarakanita.ddns.net/star/</code>) terhubung
                    ke Google Spreadsheet 13-Sheet, setiap komputer atau HP lain yang membuka aplikasi langsung mengakses
                    database yang sama tanpa perlu mengatur ulang link Database maupun Apps Script.
                  </li>
                  <li>
                    Saat login, sistem otomatis menarik data terbaru dari Google Sheets, dan seluruh perubahan data di
                    semua fitur langsung dikirim (push) ke database.
                  </li>
                  <li>
                    Akun hasil generate awal memakai <strong>Password = Username</strong> (termasuk NISN berawalan angka{' '}
                    <code>0</code> seperti <code>0012345678</code> &amp; <code>ortu_0012345678</code>), dan sistem otomatis
                    menyarankan penggantian password saat login pertama kali.
                  </li>
                </ul>
              </div>
            ) : (
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-4 space-y-1.5">
                <p className="font-bold text-[#1E3A8A] dark:text-[#D4AF37]">
                  1. Akses Portal Terpusat &amp; Tarik Data Otomatis Saat Login ({roleLabel})
                </p>
                <ul className="list-disc pl-5 space-y-1 text-xs">
                  <li>
                    Buka aplikasi dari perangkat apa saja melalui <code>http://tarakanita.ddns.net/star/</code> (atau PWA /
                    APK Android / jaringan Wi-Fi sekolah port <code>7410</code>) tanpa input ulang pengaturan database.
                  </li>
                  <li>
                    Masuk memakai <strong>Username</strong> dan <strong>Password</strong> sekolah; sistem langsung menarik
                    data terbaru saat login dan mengirim setiap perubahan yang Anda lakukan seketika ke database.
                  </li>
                  <li>
                    Jika baru pertama kali masuk dengan sandi bawaan, sistem akan menampilkan banner rekomendasi untuk
                    mengubah password agar akun lebih aman.
                  </li>
                </ul>
              </div>
            )}

            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-4 space-y-1.5">
              <p className="font-bold text-[#1E3A8A] dark:text-[#D4AF37]">
                2. Side Menu, Status Online/Offline 1 Menit &amp; Notifikasi Auto-Tutup 5 Detik
              </p>
              <ol className="list-decimal pl-5 space-y-1 text-xs">
                <li>
                  Side menu menampilkan logo resmi Yayasan Tarakanita dan status konektivitas Google Spreadsheet secara
                  real-time: <strong>Online</strong> (terhubung ke Spreadsheet) atau <strong>Offline</strong> (koneksi
                  terputus), yang diperiksa otomatis setiap <strong>1 menit</strong> dan diperbarui seketika lewat SSE.
                </li>
                <li>
                  Header atas juga menampilkan status sinkronisasi (<strong>Online</strong> / <strong>Offline</strong> /{' '}
                  <strong>Pending Sync</strong>), tombol pintasan {roleLabel}, Tema (Terang/Gelap), serta ikon Profil.
                </li>
                <li>
                  Seluruh notifikasi berhasil maupun gagal di semua menu akan otomatis tertutup dalam{' '}
                  <strong>5 detik</strong> agar tidak menutupi area kerja.
                </li>
              </ol>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-4 space-y-1.5">
              <p className="font-bold text-[#1E3A8A] dark:text-[#D4AF37]">
                3. Reset Password dengan Ikon Lihat Sandi (Tanpa Password Lama)
              </p>
              <p className="text-xs">
                Klik ikon <strong>Profil Pengguna</strong> di pojok kanan atas lalu pilih{' '}
                <strong>Profil Saya &amp; Reset Password</strong>. Masukkan Password Baru &amp; Konfirmasi tanpa perlu
                password lama, dan tekan ikon <strong>Mata</strong> di kanan kotak input untuk mengecek ketikan sandi.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* ==================== ADMIN CHAPTERS ==================== */}
      {role === 'Admin' && chapter === 'master' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-6">
            <GuideScreenshotCard
              variant="master_siswa"
              role={role}
              roleLabel={roleLabel}
              caption="Modul Data Siswa, Guru & Kelas: Template & Import Excel (preservasi NISN berawalan 0), registrasi Fingerprint_ID, Bulk Edit, serta Generate Akun Massal."
            />
          </div>
          <div className="lg:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Pengelolaan Data Siswa, Data Guru &amp; Data Kelas Terpadu
            </h3>
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-4 space-y-1.5">
              <p className="font-bold text-[#1E3A8A] dark:text-[#D4AF37]">
                A. Template &amp; Import Excel (Preservasi Angka 0 di Depan NISN)
              </p>
              <p>
                Setiap halaman master menyediakan <strong>Template Excel (.xlsx)</strong> dan <strong>Import Excel</strong>.
                NISN yang diawali angka <code>0</code> (contoh: <code>0012345678</code>) dipertahankan sebagai teks agar
                tidak terpotong saat diimpor atau disinkronkan ke Spreadsheet.
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-4 space-y-1.5">
              <p className="font-bold text-[#1E3A8A] dark:text-[#D4AF37]">
                B. Pencarian, Sortir Kolom, Bulk Edit, Hapus Masal &amp; Generate Akun
              </p>
              <p>
                Gunakan kotak pencarian, dropdown sortir, dan centang baris untuk <strong>Edit Massal</strong> atau{' '}
                <strong>Hapus Terpilih</strong>. Tombol <strong>Generate Akun Siswa &amp; Ortu</strong> serta{' '}
                <strong>Generate Akun Guru &amp; Walas</strong> tersedia di bagian atas tabel akun bawah (Password awal
                otomatis disamakan dengan Username, dan jika dijalankan berulang kali, akun yang sudah terbuat otomatis
                dilewati tanpa duplikasi).
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-4 space-y-1.5">
              <p className="font-bold text-[#1E3A8A] dark:text-[#D4AF37]">
                C. Registrasi Biometrik Fingerprint Siswa
              </p>
              <p>
                Tekan tombol <strong>Sidik Jari</strong> pada baris siswa untuk mendaftarkan atau mereset{' '}
                <code>Fingerprint_ID</code> &amp; <code>Fingerprint_Template_JSON</code> menggunakan sensor WebAuthn
                perangkat, scanner fingerprint USB, atau Mode Sensor Sekolah.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* BAB ABSEN (dipakai Admin & Siswa) */}
      {chapter === 'absen' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-6">
            <GuideScreenshotCard
              variant="fingerprint_absen"
              role={role}
              roleLabel={roleLabel}
              caption="Panel hardware Fingerprint Attendance pada Dashboard Siswa (sensor sidik jari berdenyut, GPS 100m, alasan keterlambatan) & kartu Barcode untuk Scan Petugas."
            />
          </div>
          <div className="lg:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4 text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Prosedur Fingerprint Attendance &amp; Scan Barcode Area Sekolah
            </h3>
            <ol className="list-decimal pl-5 space-y-2.5 text-xs">
              <li>
                <strong>Fingerprint Attendance (Dashboard Siswa — Waktu WIB):</strong> Panel sensor sidik jari menampilkan
                jam digital <code>Asia/Jakarta</code> (WIB), pilihan mode <em>Absen Masuk</em> / <em>Absen Pulang</em>, dan
                indikator jarak GPS sekolah (radius 100m). Pada koneksi HTTPS sistem memakai sensor biometrik WebAuthn
                perangkat, sedangkan pada HTTP LAN/DDNS sistem otomatis memakai <em>Mode Sensor Sekolah</em> yang tetap aman
                dan cepat.
              </li>
              <li>
                <strong>Registrasi Jari Mandiri / Admin:</strong> Jika sidik jari belum terdaftar, pilih jari (mis.{' '}
                <em>Jempol Kanan</em>) lalu tekan tombol pendaftaran di panel Fingerprint Attendance atau melalui menu Data
                Siswa Admin.
              </li>
              <li>
                <strong>Alasan Keterlambatan &amp; Barcode Pendamping:</strong> Bila masuk melewati batas jam tepat waktu,
                kolom <strong>Alasan Keterlambatan</strong> muncul untuk diisi. Kartu <strong>Barcode Presensi</strong>{' '}
                berformat <code>STAR:&lt;NISN&gt;</code> tetap tampil untuk dipindai petugas via kamera QR (auto-fallback
                kamera belakang/depan) maupun scanner barcode USB.
              </li>
              <li>
                <strong>Sync Langsung &amp; Status Pending Sync:</strong> Setiap scan dan perubahan presensi langsung dikirim ke
                Google Sheets. Jika koneksi sedang terputus (<strong>Offline</strong>), data disimpan sementara dengan
                indikator <strong>Pending Sync</strong> lalu otomatis tersinkron saat kembali <strong>Online</strong>.
              </li>
              {role === 'Admin' && (
                <li>
                  <strong>Edit Kehadiran (Admin, Kepsek, WKS, Walas):</strong> Koreksi status, jam masuk/pulang, atau
                  alasan keterlambatan siswa dapat dilakukan melalui tombol <strong>Edit</strong> di menu Laporan.
                </li>
              )}
            </ol>
          </div>
        </div>
      )}

      {/* BAB LAPORAN (dipakai Admin & Kepsek) */}
      {chapter === 'laporan' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-6 space-y-4">
            <GuideScreenshotCard
              variant="laporan_ttd"
              role={role}
              roleLabel={roleLabel}
              caption="Halaman Laporan STAR lengkap dengan filter Bulan/Kelas/Status, metode Fingerprint/Barcode, Alasan Keterlambatan, tombol Edit, serta 3 QR Barcode pengesahan (Kepsek, WKS, dan Wali Kelas)."
            />
          </div>
          <div className="lg:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
            <div className="flex items-center gap-2">
              <QrCode className="h-5 w-5 text-[#1E3A8A] dark:text-[#D4AF37]" />
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Laporan Terpadu, Edit Kehadiran &amp; 3 TTD Barcode (KS, WKS, Wali Kelas)
              </h3>
            </div>
            <ol className="list-decimal pl-5 space-y-2">
              <li>
                Saring data menggunakan filter <strong>Bulan</strong>, <strong>Kelas</strong>,{' '}
                <strong>Status Kehadiran</strong>, kotak pencarian <strong>Nama/NISN</strong>, serta dropdown{' '}
                <strong>Urutkan Kolom</strong> pada Rekap Per Siswa maupun Log Presensi Harian.
              </li>
              <li>
                Pada tab <strong>Log Presensi Harian</strong>, peran <strong>Admin, Kepala Sekolah, WKS, dan Wali Kelas</strong>{' '}
                memiliki tombol <strong>Edit</strong> di kolom aksi untuk mengoreksi Status, Jam Masuk, maupun Jam Pulang
                siswa (otomatis tersinkron ke Google Sheets).
              </li>
              <li>
                Klik <strong>Export Excel (.xlsx)</strong> atau <strong>Export PDF + 3 TTD Barcode</strong> untuk dokumen
                resmi ber-kop sekolah lengkap dengan 3 kolom tanda tangan pengesahan:{' '}
                <strong>Kepala Sekolah</strong>, <strong>Wakil Kepala Sekolah</strong>, dan <strong>Wali Kelas</strong>{' '}
                (tetap tampil lengkap baik saat memilih satu kelas maupun <em>Semua Kelas</em>).
              </li>
            </ol>
          </div>
        </div>
      )}

      {role === 'Admin' && chapter === 'roles' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-5 space-y-4">
            <GuideScreenshotCard
              variant="dashboard_eksekutif"
              role={role}
              roleLabel={roleLabel}
              caption="Dashboard Eksekutif dengan KPI kehadiran, grafik per tingkat (X, XI, XII), dan daftar Siswa Bermasalah."
            />
            <GuideScreenshotCard
              variant="backup_users"
              role={role}
              roleLabel={roleLabel}
              caption="Submenu Backup & Restore 13-Sheet (.json/.xlsx), Muat Data Percobaan, Reset Data ke 0, serta Manajemen User 7 Role."
            />
          </div>
          <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Ringkasan 7 Peran (RBAC) &amp; Backup / Restore
            </h3>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 text-xs">
              {[
                {
                  role: '1. Admin / Operator TU',
                  desc: 'Kelola Siswa (NISN berawalan 0), Guru & Kelas (sortir, bulk edit, hapus masal), Edit Kehadiran, Sekolah/Peta Cari Lokasi, Spreadsheet 13-Sheet, Log Aktivitas, Backup/Restore, User & Role.',
                },
                {
                  role: '2. Kepala Sekolah (Kepsek)',
                  desc: 'Dashboard grafik & siswa bermasalah (filter), approve izin guru & staf (filter), Edit Kehadiran, & cetak Laporan PDF 3 TTD Barcode.',
                },
                {
                  role: '3. WKS Kesiswaan',
                  desc: 'Scan Barcode & Fingerprint gerbang, monitoring terlambat + alasan keterlambatan, siswa bermasalah, Edit Kehadiran, teguran WA, pelanggaran PDF & approve izin > 3 hari.',
                },
                {
                  role: '4. Wali Kelas (Walas)',
                  desc: 'Scan Barcode & Fingerprint gerbang, absensi kelas (filter per hari), absen manual & Edit Kehadiran kelas, approve izin kelas, rekap WA & Laporan.',
                },
                {
                  role: '5. Guru Mata Pelajaran',
                  desc: 'Scan Barcode & Fingerprint gerbang, mode cepat Scan QR mapel, daftar siswa kelas, Tabel Kehadiran Mapel dengan filter lengkap & menu Laporan.',
                },
                {
                  role: '6. Siswa',
                  desc: 'Panel Fingerprint Attendance (sensor sidik jari + pulse feedback), QR Code dinamis, notifikasi validasi harian, grafik kehadiran bulanan, input alasan keterlambatan & ajukan izin.',
                },
                {
                  role: '7. Orang Tua / Wali',
                  desc: 'Pantau status validasi ananda real-time, grafik kehadiran bulanan, filter riwayat (termasuk metode Fingerprint & alasan terlambat), cek log WhatsApp Fonnte & unduh Laporan PDF.',
                },
              ].map((r) => (
                <div
                  key={r.role}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-3.5"
                >
                  <p className="font-bold text-[#1E3A8A] dark:text-[#D4AF37]">{r.role}</p>
                  <p className="mt-1 text-slate-600 dark:text-slate-300 leading-relaxed">{r.desc}</p>
                </div>
              ))}
            </div>
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/60 dark:bg-emerald-950/30 p-4 text-xs space-y-1.5">
              <p className="inline-flex items-center gap-1.5 font-bold text-emerald-800 dark:text-emerald-300">
                <FolderArchive className="h-4 w-4" />
                <span>Backup &amp; Restore, Data Percobaan &amp; Reset Data ke 0</span>
              </p>
              <p className="text-slate-700 dark:text-slate-300">
                Menu <strong>Pengaturan &rarr; Backup &amp; Restore</strong> menyediakan ekspor/impor <code>.json</code>{' '}
                maupun <code>.xlsx</code> (13 sheet lengkap termasuk sheet khusus <code>Users_Ortu</code>, <code>Log_WA</code> &amp; <code>Log_Aktivitas</code>),
                tombol <strong>Muat Data Percobaan</strong> yang mengisi contoh data sekolah (Siswa, Guru, Kelas, Presensi,
                Izin, Pelanggaran, Log WA) <strong>tanpa membuat akun pengguna</strong> (akun dibuat via tombol{' '}
                <em>Generate Massal</em>), serta tombol <strong>Reset Seluruh Data ke 0 / Default</strong> yang menghapus
                seluruh data sekolah beserta semua akun pengguna selain <strong>Admin</strong>.
              </p>
            </div>
          </div>
        </div>
      )}

      {role === 'Admin' && chapter === 'database' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="lg:col-span-5 space-y-4">
              <GuideScreenshotCard
                variant="pengaturan_peta"
                role={role}
                roleLabel={roleLabel}
                caption="Pengaturan Sekolah, Logo & TTD: default SMA Tarakanita Citra Raya (Radius 100m, 06:55/14:35), cari alamat di peta, dan tombol Simpan di paling bawah."
              />
              <GuideScreenshotCard
                variant="database_sync"
                role={role}
                roleLabel={roleLabel}
                caption="Menu Database & Fonnte -> Tab Database & Auto-Sync menampilkan status Online/Offline real-time (dicek tiap 1 menit), Kirim/Tarik Data cepat, Log Aktivitas + Bersihkan Log, dan Code.gs v1.2.8."
              />
            </div>
            <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Pengaturan Sekolah, Status Online Real-Time &amp; Bersihkan Log Aktivitas
              </h3>
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-4 space-y-1.5">
                <p className="font-bold text-[#1E3A8A] dark:text-[#D4AF37]">
                  A. Tab Database &amp; Auto-Sync + Tab Log Aktivitas (v1.2.8)
                </p>
                <ol className="list-decimal pl-5 space-y-1">
                  <li>
                    Di menu <strong>Pengaturan &rarr; Database &amp; Fonnte</strong>, tab{' '}
                    <strong>Database &amp; Auto-Sync</strong> menampilkan badge status konektivitas Spreadsheet (
                    <strong>Online</strong> / <strong>Offline</strong>) yang diperiksa otomatis setiap{' '}
                    <strong>1 menit</strong> dan diperbarui real-time melalui SSE, lengkap dengan tombol{' '}
                    <strong>Cek Koneksi</strong>, <strong>Kirim Data</strong>, dan <strong>Tarik Data</strong>.
                  </li>
                  <li>
                    Setelah server lokal terhubung, komputer/HP lain yang mengakses aplikasi langsung berbagi database
                    yang sama tanpa perlu menginput link Spreadsheet/Apps Script lagi.
                  </li>
                  <li>
                    Di tab <strong>Log Aktivitas Aplikasi</strong> tersedia tombol{' '}
                    <strong>Bersihkan Log Aktivitas</strong> (dengan konfirmasi) untuk menghapus seluruh riwayat log
                    aktivitas di server maupun sheet <code>Log_Aktivitas</code>.
                  </li>
                  <li>
                    Kartu <strong>Script Google Apps Script (Code.gs v1.2.8)</strong> mendukung fast-path{' '}
                    <code>ping/version</code>, single-sheet ensuring untuk sinkronisasi cepat, serta format kolom Teks Polos (
                    <code>@</code>) agar NISN berawalan <code>0</code> dan <code>Fingerprint_ID</code> tetap aman.
                  </li>
                </ol>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-4 space-y-1.5">
                <p className="inline-flex items-center gap-1.5 font-bold text-[#1E3A8A] dark:text-[#D4AF37]">
                  <Settings className="h-3.5 w-3.5" />
                  <span>B. Sekolah, Logo Tarakanita, Peta Cari Lokasi &amp; Pejabat TTD</span>
                </p>
                <p>
                  Pada menu <strong>Sekolah, Logo &amp; TTD</strong>, identitas bawaan adalah{' '}
                  <strong>SMA Tarakanita Citra Raya</strong> dengan logo resmi Yayasan Tarakanita sebagai default (Radius{' '}
                  <strong>100m</strong>, Terlambat <strong>06:55</strong>, Pulang Min <strong>14:35</strong>). Ketik nama
                  lokasi pada kolom pencarian Peta Geofencing, atur Pejabat TTD (Kepala Sekolah &amp; WKS), lalu tekan{' '}
                  <strong>Simpan Seluruh Pengaturan</strong> (langsung sinkron ke database &amp; notifikasi auto-tutup 5
                  detik).
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
            <div className="px-5 py-3.5 flex items-center gap-2">
              <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
              <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                Struktur Kolom 13-Sheet Google Spreadsheet (Code.gs v1.2.8)
              </h4>
            </div>
            {SHEET_HEADERS.map((s) => (
              <div key={s.name} className="p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-[#1E3A8A] dark:text-[#D4AF37]">Sheet: {s.name}</p>
                  <p className="mt-1 font-mono text-xs text-slate-600 dark:text-slate-400 break-all">{s.cols}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void copyText(s.name, s.cols.replace(/\s*\|\s*/g, '\t'))}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  {copied === s.name ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copied === s.name ? 'Tersalin' : 'Salin Header'}</span>
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {role === 'Admin' && chapter === 'script' && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Kode Lengkap Google Apps Script (<code>Code.gs v1.2.8</code>) — Siap Copy-Paste
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Mendukung fast-path <code>ping/version</code> 1 menit, single-sheet memastikan sinkronisasi lebih cepat, 13-Sheet (termasuk <code>Users_Ortu</code>, <code>Log_WA</code>, <code>Log_Aktivitas</code>, <code>Role_Permissions</code>, dan <code>Alasan_Terlambat</code>), format Teks Polos (<code>@</code>), URL portal <code>http://tarakanita.ddns.net/star/</code> (port <code>7410</code>), serta cek Alpa jam 08:00.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowScriptCode((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                {showScriptCode ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                <span>{showScriptCode ? 'Sembunyikan Script' : 'Tampilkan Script'}</span>
              </button>
              <button
                type="button"
                onClick={() => void copyText('gas-full', FULL_GOOGLE_APPS_SCRIPT)}
                className="inline-flex items-center gap-2 rounded-xl bg-[#1E3A8A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#172e6e] dark:bg-[#D4AF37] dark:text-[#11295B] transition whitespace-nowrap"
              >
                {copied === 'gas-full' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                <span>{copied === 'gas-full' ? 'Script Berhasil Disalin!' : 'Salin Semua Script Google'}</span>
              </button>
            </div>
          </div>

          <ol className="list-decimal pl-5 space-y-1 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
            <li>
              Buka Google Spreadsheet Anda &rarr; klik menu <strong>Extensions &rarr; Apps Script</strong> (kode juga bisa
              disalin langsung dari <strong>Database &amp; Fonnte &rarr; Tab Database &amp; Auto-Sync</strong>).
            </li>
            <li>
              Hapus isi bawaan editor, klik tombol <strong>Salin Semua Script Google</strong> di atas, lalu tempel dan
              Simpan.
            </li>
            <li>
              Jalankan fungsi <code>setupSheets</code> untuk membuat seluruh 13 sheet otomatis, lalu{' '}
              <strong>Deploy &rarr; Manage deployments &rarr; Edit &rarr; New version</strong> (atau{' '}
              <em>New deployment</em> dengan <em>Execute as: Me</em>, <em>Who has access: Anyone</em>) agar versi{' '}
              <code>1.2.8</code> aktif.
            </li>
          </ol>

          {showScriptCode ? (
            <pre className="max-h-[440px] overflow-auto rounded-xl bg-slate-950 p-4 text-xs text-emerald-300 font-mono leading-relaxed">
              {FULL_GOOGLE_APPS_SCRIPT}
            </pre>
          ) : (
            <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 p-4 text-xs text-slate-600 dark:text-slate-300">
              Kode script disembunyikan agar halaman tetap ringkas. Klik &ldquo;Tampilkan Script&rdquo; untuk melihat
              atau langsung salin lewat tombol di atas.
            </div>
          )}
        </div>
      )}

      {role === 'Admin' && chapter === 'api' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="lg:col-span-5">
              <GuideScreenshotCard
                variant="mobile_pwa"
                role={role}
                roleLabel={roleLabel}
                caption="Tampilan responsif STAR di Handphone/Tablet (drawer lipat, indikator Online di header, Fingerprint Attendance, dan tombol Download Panduan PDF)."
              />
            </div>
            <div className="lg:col-span-7 space-y-4">
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                <div className="flex items-center gap-2">
                  <Smartphone className="h-4 w-4 text-[#1E3A8A] dark:text-[#D4AF37]" />
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Akses Nyaman di Handphone Android, iPhone &amp; Tablet (PWA)
                  </h3>
                </div>
                <p>
                  Navigasi ponsel memakai drawer lipat di kiri atas, Top Bar ikon ringkas, dan otomatis memulihkan posisi
                  menu terakhir bila halaman tidak sengaja tertutup. Aplikasi dapat langsung dipasang sebagai PWA standalone dari browser dengan ikon resmi Tarakanita.
                </p>
              </div>

              {/* PANDUAN SERVER KOMPUTER LOKAL PORT 7410 & SUBPATH /star/ */}
              <div className="rounded-2xl border border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/40 dark:bg-indigo-950/20 p-5 space-y-3 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                <div className="flex items-center gap-2">
                  <Rocket className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Server Komputer Lokal (Port 7410) &amp; Akses Subpath /star/
                  </h3>
                </div>
                <p>
                  Server lokal sekolah tetap berjalan pada default port <strong>7410</strong> dan sudah siap diakses melalui reverse proxy subpath{' '}
                  <code>http://tarakanita.ddns.net/star/</code> maupun akses langsung LAN. Seluruh komputer/HP client otomatis memakai database yang sama dengan server lokal:
                </p>
                <ol className="list-decimal pl-5 space-y-1.5 font-mono text-[11px]">
                  <li>
                    <span className="font-sans font-semibold text-slate-900 dark:text-slate-100">Mode Development Server Lokal:</span>
                    <br />
                    <code>npm run dev:local</code> atau <code>npm run server:local</code>
                  </li>
                  <li>
                    <span className="font-sans font-semibold text-slate-900 dark:text-slate-100">Mode Production Server Lokal (Rekomendasi DDNS /star/):</span>
                    <br />
                    <code>npm run build &amp;&amp; npm run start:local</code>
                  </li>
                  <li>
                    <span className="font-sans font-semibold text-slate-900 dark:text-slate-100">Reverse Proxy Nginx / Apache ke /star/:</span>
                    <br />
                    <code>location /star/ &#123; proxy_pass http://127.0.0.1:7410/star/; ... &#125;</code> (cookie HTTP &amp; SSE/Push otomatis menyesuaikan).
                  </li>
                  <li>
                    <span className="font-sans font-semibold text-slate-900 dark:text-slate-100">Akses Client Jaringan Sekolah &amp; Publik:</span>
                    <br />
                    Publik/DDNS: <code>http://tarakanita.ddns.net/star/</code> &middot; LAN: <code>http://&lt;IP-Server&gt;:7410/star/</code>
                  </li>
                </ol>
              </div>

              {/* PANDUAN AUTO-BUILD APK DI GITHUB ACTIONS */}
              <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20 p-5 space-y-3 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                <div className="flex items-center gap-2">
                  <Smartphone className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Otomatisasi Build APK Android di GitHub Actions (Node 24 + Java 21)
                  </h3>
                </div>
                <p>
                  Setiap kali Anda mengunggah atau melakukan <code>git push</code> ke repository GitHub (branch apa pun atau tag versi), GitHub Actions secara otomatis menjalankan alur pembuatan aplikasi APK Android (<strong>Capacitor 9 Native Android Build</strong>):
                </p>
                <ol className="list-decimal pl-5 space-y-1.5 text-xs">
                  <li>
                    <strong>Alur Kerja Otomatis:</strong> File workflow <code>.github/workflows/build-apk.yml</code> memakai Node.js 24 &amp; Java 21, mengompilasi kode web ke <code>dist</code> (dengan base path relatif), menyinkronkan proyek Capacitor Android, dan memaketkan file <strong>APK Debug</strong>.
                  </li>
                  <li>
                    <strong>Unduh APK Instan:</strong> Buka tab <strong>Actions</strong> pada repository GitHub Anda &rarr; klik run workflow terbaru &rarr; unduh file di bagian <strong>Artifacts: STAR-Attendance-APK</strong> (<code>STAR-Attendance-v1.2.8.apk</code>).
                  </li>
                  <li>
                    <strong>Izin Perangkat Terpadu:</strong> APK otomatis dilengkapi izin Kamera, GPS Geofencing, Sensor Fingerprint / Biometrik WebAuthn, serta koneksi HTTP lancar ke <code>http://tarakanita.ddns.net/star/</code> maupun server lokal port 7410.
                  </li>
                  <li>
                    <strong>Rilis Otomatis (Opsional):</strong> Jika Anda push dengan tag git (contoh <code>git tag v1.2.8 &amp;&amp; git push origin v1.2.8</code>), GitHub Actions langsung menerbitkan GitHub Release resmi berlampirkan file <code>.apk</code> siap unduh.
                  </li>
                </ol>
              </div>

              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                <div className="flex items-center gap-2">
                  <MessageSquare className="h-4 w-4 text-emerald-600" />
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Integrasi WhatsApp Otomatis (Fonnte API)
                  </h3>
                </div>
                <p>
                  Masukkan token device Fonnte di <strong>Pengaturan &rarr; Database &amp; Fonnte &rarr; Tab WhatsApp Fonnte</strong>{' '}
                  untuk mengirim notifikasi hadir, terlambat berulang, alpa 08:00, dan rekap bulanan wali kelas.
                </p>
              </div>
            </div>
          </div>

          {apiDocs && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              <div className="border-b border-slate-200 dark:border-slate-800 px-5 py-4 flex items-center gap-2">
                <Rocket className="h-4 w-4 text-[#1E3A8A] dark:text-[#D4AF37]" />
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">{apiDocs.title}</h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-mono mt-0.5">{apiDocs.authScheme}</p>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">Method</th>
                      <th className="px-4 py-2.5 font-semibold">Endpoint</th>
                      <th className="px-4 py-2.5 font-semibold">Proteksi</th>
                      <th className="px-4 py-2.5 font-semibold">Deskripsi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {apiDocs.endpoints
                      .slice(
                        (Math.min(apiPage, Math.max(1, Math.ceil(apiDocs.endpoints.length / apiPageSize))) - 1) * apiPageSize,
                        Math.min(apiPage, Math.max(1, Math.ceil(apiDocs.endpoints.length / apiPageSize))) * apiPageSize
                      )
                      .map((ep) => (
                      <tr key={`${ep.method}-${ep.path}`}>
                        <td className="px-4 py-2.5 font-mono font-bold text-[#1E3A8A] dark:text-[#D4AF37] whitespace-nowrap">
                          {ep.method}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {ep.path}
                        </td>
                        <td className="px-4 py-2.5 text-slate-700 dark:text-slate-300 whitespace-nowrap">{ep.auth}</td>
                        <td className="px-4 py-2.5 text-slate-600 dark:text-slate-400">{ep.desc}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <TablePagination
                currentPage={Math.min(apiPage, Math.max(1, Math.ceil(apiDocs.endpoints.length / apiPageSize)))}
                totalPages={Math.max(1, Math.ceil(apiDocs.endpoints.length / apiPageSize))}
                pageSize={apiPageSize}
                totalItems={apiDocs.endpoints.length}
                onPageChange={setApiPage}
                onPageSizeChange={setApiPageSize}
              />
            </div>
          )}
        </div>
      )}

      {/* ==================== KEPSEK CHAPTERS ==================== */}
      {chapter === 'kepsek_monitor' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-6">
            <GuideScreenshotCard
              variant="dashboard_eksekutif"
              role={role}
              roleLabel={roleLabel}
              caption="Dashboard Eksekutif Kepala Sekolah menampilkan tren mingguan, rekap per tingkat (X, XI, XII), dan daftar Siswa Bermasalah lengkap dengan alasan keterlambatan."
            />
          </div>
          <div className="lg:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Dashboard Grafik, Rekap Per Tingkat &amp; Filter Siswa Bermasalah
            </h3>
            <ul className="list-disc pl-5 space-y-2">
              <li>
                <strong>Tren Kehadiran Mingguan &amp; Per Tingkat:</strong> Pantau grafik batang kehadiran harian (hasil
                Fingerprint Attendance maupun Scan Barcode Petugas) serta bar persentase hadir setiap tingkat (X, XI, XII).
              </li>
              <li>
                <strong>Filter Halaman Siswa Bermasalah &amp; Alasan Keterlambatan:</strong> Gunakan kotak pencarian{' '}
                <em>Nama / NISN</em>, dropdown <strong>Semua Kelas</strong>, dan dropdown <strong>Kategori</strong>{' '}
                (Alpa &ge; 3x atau Terlambat &ge; 3x) serta tinjau alasan keterlambatan yang tercatat.
              </li>
              <li>
                <strong>Indikator Online 1 Menit &amp; Sinkronisasi Langsung:</strong> Status konektivitas Google
                Spreadsheet (<strong>Online</strong> / <strong>Offline</strong>) diperbarui setiap 1 menit secara
                real-time di side menu &amp; header. Seluruh persetujuan atau koreksi presensi langsung terkirim ke
                database dan notifikasi tertutup otomatis dalam 5 detik.
              </li>
            </ul>
          </div>
        </div>
      )}

      {chapter === 'kepsek_izin' && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            Persetujuan Izin Guru &amp; Staf dengan Filter Pencarian
          </h3>
          <ol className="list-decimal pl-5 space-y-2">
            <li>
              Buka menu <strong>Izin Guru &amp; Staf</strong> di side menu atau melalui ikon cepat di Top Bar.
            </li>
            <li>
              Gunakan 4 kontrol filter di atas tabel: <strong>Cari Nama / NIP / Alasan</strong>,{' '}
              <strong>Status Approve</strong> (Semua / Pending / Approved / Rejected), <strong>Jenis</strong> (Izin /
              Sakit), dan <strong>Filter Tanggal</strong>.
            </li>
            <li>
              Klik <strong>Setujui</strong> atau <strong>Tolak</strong> pada baris pengajuan yang masih berstatus{' '}
              <em>Pending</em>. Nama Kepala Sekolah otomatis tercatat pada kolom penanggung jawab.
            </li>
          </ol>
        </div>
      )}

      {/* ==================== WKS CHAPTERS ==================== */}
      {chapter === 'wks_monitor' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-6">
            <GuideScreenshotCard
              variant="dashboard_eksekutif"
              role={role}
              roleLabel={roleLabel}
              caption="Panel Monitoring Terlambat & Siswa Bermasalah WKS Kesiswaan dilengkapi filter Pencarian, Kelas, Tanggal, Alasan Keterlambatan, serta Edit Kehadiran."
            />
          </div>
          <div className="lg:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Scan Gerbang (Barcode &amp; Fingerprint), Monitoring Terlambat &amp; Edit
            </h3>
            <ul className="list-disc pl-5 space-y-2">
              <li>
                <strong>Scan Barcode &amp; Fingerprint Petugas (WIB):</strong> Buka menu{' '}
                <strong>Scan Barcode &amp; Fingerprint</strong> untuk memindai QR siswa (kamera belakang/depan otomatis)
                atau memverifikasi sidik jari siswa (WebAuthn HTTPS, scanner USB fingerprint, atau Mode Sensor Sekolah di
                HTTP LAN). Tersedia kolom pengisian <strong>Alasan Keterlambatan</strong> sebelum/sesudah scan.
              </li>
              <li>
                <strong>Filter Daftar Siswa Terlambat &amp; Teguran WA:</strong> Saring data keterlambatan berdasarkan{' '}
                <em>Cari Nama/NISN</em>, <em>Kelas</em>, dan <em>Tanggal</em>, tinjau alasan keterlambatan siswa, lalu klik{' '}
                <strong>Kirim Teguran WA</strong> ke orang tua.
              </li>
              <li>
                <strong>Edit Kehadiran &amp; Status Online 1 Menit:</strong> Klik tombol <strong>Edit</strong> pada baris
                presensi untuk mengoreksi Status atau Jam Masuk/Pulang (langsung dikirim ke database). Status{' '}
                <strong>Online / Offline</strong> terpantau setiap 1 menit di header dan side menu.
              </li>
            </ul>
          </div>
        </div>
      )}

      {chapter === 'wks_pelanggaran' && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            Pencatatan Pelanggaran &amp; Cetak Surat Panggilan Orang Tua (PDF)
          </h3>
          <ol className="list-decimal pl-5 space-y-2">
            <li>
              Pilih siswa, tanggal kejadian, <strong>Jenis Pelanggaran</strong>, keterangan, serta rencana tindak lanjut
              pada formulir <strong>Data Pelanggaran</strong> lalu klik <strong>Simpan Pelanggaran</strong> (langsung
              tersinkron ke Sheets dengan notifikasi otomatis menutup 5 detik).
            </li>
            <li>
              Pada riwayat pelanggaran, tekan tombol <strong>Cetak Surat Panggilan (PDF)</strong> untuk langsung
              mengunduh surat resmi sekolah yang siap ditandatangani WKS Kesiswaan &amp; Kepala Sekolah.
            </li>
          </ol>
        </div>
      )}

      {chapter === 'wks_izin' && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            Rekap Izin (&gt; 3 Hari) dengan Filter &amp; Laporan 3 TTD Barcode
          </h3>
          <ul className="list-disc pl-5 space-y-2">
            <li>
              Pada menu <strong>Rekap Izin</strong>, gunakan filter Pencarian (Nama/NISN/Kelas/Alasan), Status Approve,
              Jenis (Izin/Sakit), dan Tanggal untuk memantau pengajuan izin panjang (&gt; 3 hari) maupun izin guru/staf.
            </li>
            <li>
              Tekan <strong>Setujui</strong> atau <strong>Tolak</strong> pada baris berstatus Pending (langsung tersinkron
              ke Google Sheets).
            </li>
            <li>
              Akses menu <strong>Laporan</strong> untuk menyaring data bulanan seluruh kelas, mengedit kehadiran jika ada
              koreksi, dan mengunduh PDF/Excel lengkap dengan <strong>3 kolom TTD Barcode (Kepala Sekolah, WKS, dan Wali Kelas)</strong>.
            </li>
          </ul>
        </div>
      )}

      {/* ==================== WALAS CHAPTERS ==================== */}
      {chapter === 'walas_absensi' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-6">
            <GuideScreenshotCard
              variant="walas_kelas"
              role={role}
              roleLabel={roleLabel}
              caption="Halaman Absensi Kelas Saya untuk Wali Kelas: Filter Per Hari, Absen Manual, Edit Kehadiran + Alasan Terlambat, serta Kirim Rekap WA Kelas."
            />
          </div>
          <div className="lg:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Scan Fingerprint/Barcode, Absensi Kelas Saya &amp; Edit Kehadiran
            </h3>
            <ol className="list-decimal pl-5 space-y-2">
              <li>
                <strong>Scan Barcode &amp; Fingerprint Area Sekolah (WIB):</strong> Wali Kelas dapat membuka menu{' '}
                <strong>Scan Barcode &amp; Fingerprint</strong> untuk memindai QR siswa atau sidik jari (WebAuthn HTTPS,
                USB reader, maupun Mode Sensor Sekolah di HTTP LAN), termasuk mencatat alasan keterlambatan bila ada.
              </li>
              <li>
                <strong>Filter Per Hari &amp; Absen Manual:</strong> Di menu <strong>Absensi Kelas Saya</strong>, pilih
                tanggal (atau centang <em>Semua Tanggal</em>), filter <em>Status</em>, dan gunakan formulir{' '}
                <em>Absen Manual</em> jika perangkat/sidik jari siswa terkendala (langsung tersinkron ke database).
              </li>
              <li>
                <strong>Edit Kehadiran &amp; Status Online Real-Time:</strong> Klik <strong>Edit</strong> di tabel kelas
                untuk memperbarui Status, Jam Masuk/Pulang, atau Alasan Keterlambatan; status{' '}
                <strong>Online / Offline</strong> diperbarui otomatis setiap 1 menit di side menu &amp; header.
              </li>
            </ol>
          </div>
        </div>
      )}

      {chapter === 'walas_izin' && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            Persetujuan Izin Kelas Saya dengan Fitur Filter
          </h3>
          <ol className="list-decimal pl-5 space-y-2">
            <li>
              Buka menu <strong>Izin Kelas Saya</strong>. Gunakan kontrol filter <strong>Cari Nama / NISN / Alasan</strong>,{' '}
              <strong>Status Approve</strong> (Pending / Approved / Rejected), <strong>Jenis</strong> (Izin / Sakit), dan{' '}
              <strong>Tanggal</strong>.
            </li>
            <li>
              Periksa jumlah <strong>Durasi Hari</strong> serta bukti surat keterangan siswa sebelum menekan tombol{' '}
              <strong>Setujui</strong> atau <strong>Tolak</strong> (langsung dikirim ke Google Sheets &amp; notifikasi
              otomatis tertutup dalam 5 detik).
            </li>
          </ol>
        </div>
      )}

      {chapter === 'walas_rekap' && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            Broadcast WA Massal, Antrean WA Pribadi &amp; Laporan PDF 3 TTD Barcode
          </h3>
          <ul className="list-disc pl-5 space-y-2">
            <li>
              Pada bagian atas halaman <strong>Absensi Kelas Saya</strong>, klik tombol{' '}
              <strong>Broadcast WA Kelas</strong> untuk mengirim ringkasan kehadiran ke orang tua secara massal via Fonnte API, atau gunakan{' '}
              <strong>Antrean WA Pribadi (wa.me)</strong> agar Wali Kelas bisa mengirim pesan satu per satu langsung dari nomor WhatsApp pribadi.
            </li>
            <li>
              Buka menu <strong>Laporan</strong> untuk menyaring rekap bulanan khusus kelas Anda dan mengekspor laporan
              PDF/Excel lengkap dengan <strong>3 kolom TTD Barcode (Kepala Sekolah, WKS, dan Wali Kelas)</strong>.
            </li>
          </ul>
        </div>
      )}

      {/* ==================== GURU MAPEL CHAPTERS ==================== */}
      {chapter === 'guru_scan' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-6">
            <GuideScreenshotCard
              variant="guru_mapel_scan"
              role={role}
              roleLabel={roleLabel}
              caption="Mode Cepat Scan QR & Daftar Siswa Kelas untuk Guru Mata Pelajaran beserta tombol status cepat H/T/I/S."
            />
          </div>
          <div className="lg:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Scan Fingerprint/QR Gerbang &amp; Mode Cepat Scan Mapel
            </h3>
            <ol className="list-decimal pl-5 space-y-2">
              <li>
                <strong>Scan Barcode &amp; Fingerprint Area Sekolah:</strong> Saat bertugas piket gerbang, buka menu{' '}
                <strong>Scan Barcode &amp; Fingerprint</strong> untuk memindai sidik jari siswa (WebAuthn HTTPS, USB
                reader, atau Mode Sensor Sekolah) maupun barcode siswa memakai jam WIB.
              </li>
              <li>
                <strong>Absensi Per Mata Pelajaran:</strong> Di menu <strong>Absensi Per Mapel</strong>, pilih{' '}
                <strong>Kelas Target</strong> dan ketik nama <strong>Mata Pelajaran</strong> yang Anda ajar, lalu tentukan{' '}
                <strong>Status Cepat</strong> (Hadir, Terlambat, Izin, atau Sakit).
              </li>
              <li>
                <strong>Scan QR / Daftar Siswa Kelas:</strong> Pindai QR Kartu Siswa lewat kamera (dengan fallback kamera
                belakang/depan), ketik NISN, atau tekan langsung tombol <strong>H / T / I / S</strong> pada panel{' '}
                <em>Daftar Siswa Kelas</em>; setiap input langsung dikirim ke database dan status{' '}
                <strong>Online / Offline</strong> diperiksa otomatis tiap 1 menit.
              </li>
            </ol>
          </div>
        </div>
      )}

      {chapter === 'guru_tabel' && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            Tabel Kehadiran Mata Pelajaran, Filter Lengkap &amp; Laporan
          </h3>
          <ul className="list-disc pl-5 space-y-2">
            <li>
              Di bagian bawah halaman <strong>Absensi Mapel</strong> tersedia kartu ringkasan jumlah{' '}
              <strong>Hadir, Terlambat, Izin, Sakit, dan Alpa</strong> beserta <strong>Tabel Kehadiran Mata Pelajaran</strong>.
            </li>
            <li>
              Saring tabel berdasarkan <strong>Tanggal</strong> (atau centang <em>Semua Tanggal</em>),{' '}
              <strong>Filter Mapel</strong> (khusus mata pelajaran yang Anda ketik atau seluruh sesi mapel),{' '}
              <strong>Status</strong>, dan pencarian <strong>Nama / NISN</strong>.
            </li>
            <li>
              Buka menu <strong>Laporan</strong> dari side menu atau Top Bar untuk melihat rekap bulanan siswa dan
              mencetak laporan PDF (dengan 3 kolom TTD Barcode) atau Excel.
            </li>
          </ul>
        </div>
      )}

      {/* ==================== SISWA CHAPTERS ==================== */}
      {chapter === 'siswa_riwayat' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-6">
            <GuideScreenshotCard
              variant="siswa_dashboard_chart"
              role={role}
              roleLabel={roleLabel}
              caption="Banner validasi kehadiran harian instan dan grafik persentase kehadiran bulanan di Dashboard Siswa."
            />
          </div>
          <div className="lg:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Notifikasi Validasi Harian, Grafik Bulanan &amp; Riwayat Kehadiran
            </h3>
            <ol className="list-decimal pl-5 space-y-2">
              <li>
                <strong>Status Validasi &amp; Grafik Kedisiplinan di Dashboard:</strong> Bagian atas Dashboard langsung
                menampilkan logo resmi Tarakanita, notifikasi apakah absensi hari ini sudah tervalidasi atau memerlukan
                pengecekan, grafik persentase kehadiran bulanan, serta panel <strong>Fingerprint Attendance</strong>.
              </li>
              <li>
                <strong>Filter Riwayat Kehadiran:</strong> Di menu <strong>Riwayat Absen</strong>, gunakan kotak{' '}
                <strong>Cari Tanggal / Metode / Mapel</strong>, dropdown <strong>Semua Status</strong>, dan{' '}
                <strong>Tanggal</strong> untuk melihat jam masuk/pulang WIB, alasan keterlambatan, dan metode (
                <code>GPS+Fingerprint (Mandiri)</code>, <code>Scan Fingerprint Petugas</code>, atau{' '}
                <code>Scan Barcode Petugas</code>).
              </li>
              <li>
                <strong>Status Online 1 Menit &amp; Notifikasi 5 Detik:</strong> Indikator Google Sheets di side menu dan
                header diperiksa otomatis setiap 1 menit (<strong>Online</strong> / <strong>Offline</strong> /{' '}
                <strong>Pending Sync</strong>), serta setiap notifikasi otomatis menutup dalam 5 detik.
              </li>
            </ol>
          </div>
        </div>
      )}

      {chapter === 'siswa_izin' && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            Ajukan Izin / Sakit (Keterangan Durasi Hari) &amp; Laporan Saya
          </h3>
          <ol className="list-decimal pl-5 space-y-2">
            <li>
              Buka menu <strong>Ajukan Izin / Sakit</strong> dan pilih <strong>Jenis Pengajuan</strong> (<em>Izin</em>{' '}
              atau <em>Sakit</em>).
            </li>
            <li>
              Isi kolom <strong>Lama / Durasi Tidak Masuk (Jumlah Hari)</strong> sesuai berapa hari Anda berhalangan
              masuk (angka disertai keterangan satuan <strong>Hari</strong> agar tidak salah ketik).
            </li>
            <li>
              Tuliskan alasan lengkap, unggah foto surat keterangan orang tua/dokter (opsional), lalu klik{' '}
              <strong>Kirim Pengajuan</strong> (langsung tersinkron ke Google Sheets). Status persetujuan Wali Kelas/WKS
              tampil langsung di daftar pengajuan dan menu <strong>Laporan</strong>.
            </li>
          </ol>
        </div>
      )}

      {/* ==================== ORTU CHAPTERS ==================== */}
      {chapter === 'ortu_riwayat' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-6">
            <GuideScreenshotCard
              variant="siswa_dashboard_chart"
              role={role}
              roleLabel={roleLabel}
              caption="Dashboard Orang Tua menampilkan status validasi kehadiran harian ananda dan grafik persentase kehadiran bulanan secara real-time."
            />
          </div>
          <div className="lg:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Status Validasi, Filter Riwayat (Fingerprint &amp; Alasan) &amp; Log WA
            </h3>
            <ol className="list-decimal pl-5 space-y-2">
              <li>
                <strong>Dashboard Pemantauan Real-Time:</strong> Halaman utama Orang Tua otomatis menarik data terbaru
                saat login, menampilkan banner status validasi harian ananda, grafik persentase kehadiran bulanan, serta
                status Spreadsheet (<strong>Online</strong> / <strong>Offline</strong> tiap 1 menit) di side menu dan
                header atas.
              </li>
              <li>
                <strong>Filter Riwayat Kehadiran Anak:</strong> Di menu <strong>Riwayat Absen</strong>, saring catatan
                masuk &amp; pulang menggunakan kotak Pencarian, Status, dan Tanggal untuk melihat metode kehadiran (termasuk{' '}
                <strong>Fingerprint</strong> &amp; <strong>Barcode</strong>) serta alasan keterlambatan bila ananda terlambat.
              </li>
              <li>
                <strong>Notifikasi Push PWA, Live SSE &amp; WA Sekolah:</strong> Aktifkan tombol{' '}
                <strong>Aktifkan Notifikasi Perangkat</strong> di Dashboard Orang Tua agar langsung menerima peringatan
                instan saat ananda absen masuk/pulang atau terlambat (terintegrasi dengan pesan WhatsApp Fonnte dan kotak masuk notifikasi).
              </li>
            </ol>
          </div>
        </div>
      )}

      {chapter === 'ortu_laporan' && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            Melihat &amp; Mengunduh Laporan Kehadiran Ananda (PDF / Excel)
          </h3>
          <ol className="list-decimal pl-5 space-y-2">
            <li>
              Buka menu <strong>Laporan</strong> di side menu atau tekan ikon <strong>Laporan</strong> di Top Bar.
            </li>
            <li>
              Pilih <strong>Periode Bulan</strong> yang ingin diperiksa untuk melihat persentase kehadiran serta rincian
              jam masuk dan jam pulang ananda setiap hari.
            </li>
            <li>
              Klik <strong>Export PDF</strong> untuk mengunduh laporan resmi sekolah lengkap dengan{' '}
              <strong>3 kolom TTD Barcode (Kepala Sekolah, WKS, dan Wali Kelas)</strong>, atau{' '}
              <strong>Export Excel (.xlsx)</strong> untuk arsip keluarga.
            </li>
          </ol>
        </div>
      )}
    </div>
  );
};
