export type UserRole =
  | 'Admin'
  | 'Kepsek'
  | 'WKS'
  | 'Walas'
  | 'Siswa'
  | 'Ortu'
  | 'Guru_Mapel';

export type GuruRole = 'Walas' | 'WKS' | 'Kepsek' | 'Mapel';

export type AttendanceStatus = 'Hadir' | 'Terlambat' | 'Izin' | 'Sakit' | 'Alpa';

export type ApproveStatus = 'Pending' | 'Disetujui' | 'Ditolak';

export type PermissionKey =
  | 'view_dashboard'
  | 'manage_siswa'
  | 'manage_guru'
  | 'manage_kelas'
  | 'manage_settings'
  | 'manage_users'
  | 'take_attendance'
  | 'absen_manual'
  | 'fast_qr_mapel'
  | 'approve_izin_siswa'
  | 'approve_izin_panjang'
  | 'approve_izin_guru'
  | 'manage_pelanggaran'
  | 'view_reports'
  | 'export_reports'
  | 'send_whatsapp'
  | 'view_child_monitor'
  | 'view_guide';

export interface PermissionDefinition {
  key: PermissionKey;
  label: string;
  description: string;
}

export const PERMISSION_CATALOG: PermissionDefinition[] = [
  { key: 'view_dashboard', label: 'Lihat Dashboard & Grafik', description: 'Akses ringkasan kehadiran dan grafik mingguan.' },
  { key: 'manage_siswa', label: 'Kelola Data Siswa & Fingerprint', description: 'Tambah/edit siswa, import Excel, cetak QR, enroll fingerprint.' },
  { key: 'manage_guru', label: 'Kelola Data Guru', description: 'Tambah, ubah, dan hapus daftar guru & wali kelas.' },
  { key: 'manage_kelas', label: 'Lihat Data Kelas', description: 'Melihat daftar rombongan belajar dan wali kelas.' },
  { key: 'manage_settings', label: 'Pengaturan Sekolah, Logo, TTD & DB', description: 'Atur GPS, logo, banner, TTD barcode, Fonnte, link Spreadsheet & Backup/Restore.' },
  { key: 'manage_users', label: 'Manajemen User & Hak Akses', description: 'Kelola akun 7 peran, reset password, dan matriks izin.' },
  { key: 'take_attendance', label: 'Presensi Area Sekolah (Fingerprint & Barcode)', description: 'Absen sidik jari mandiri atau tunjukkan barcode untuk di-scan petugas.' },
  { key: 'absen_manual', label: 'Absen Manual Kelas', description: 'Mencatat kehadiran manual jika HP siswa terkendala.' },
  { key: 'fast_qr_mapel', label: 'Mode Cepat Scan QR Mapel', description: 'Memindai QR siswa satu per satu pada jam pelajaran.' },
  { key: 'approve_izin_siswa', label: 'Approve Izin/Sakit Kelas', description: 'Menyetujui atau menolak pengajuan izin siswa.' },
  { key: 'approve_izin_panjang', label: 'Approve Izin Panjang (>3 Hari)', description: 'Menyetujui dispensasi atau sakit lebih dari 3 hari.' },
  { key: 'approve_izin_guru', label: 'Approve Izin Guru', description: 'Menyetujui pengajuan izin atau dinas guru.' },
  { key: 'manage_pelanggaran', label: 'Data Pelanggaran & Surat Panggilan', description: 'Kelola pelanggaran terlambat/alpa dan cetak PDF panggilan.' },
  { key: 'view_reports', label: 'Halaman Laporan & TTD Barcode', description: 'Mengakses halaman laporan terpadu, filter periode, dan pratinjau TTD barcode.' },
  { key: 'export_reports', label: 'Download Rekap Excel & PDF', description: 'Mengunduh laporan resmi Excel dan PDF.' },
  { key: 'send_whatsapp', label: 'Kirim Notifikasi WhatsApp Fonnte', description: 'Mengirim teguran atau rekap via API Fonnte.' },
  { key: 'view_child_monitor', label: 'Pantau Kehadiran Anak', description: 'Melihat status presensi real-time dan log WA anak.' },
  { key: 'view_guide', label: 'Buku Panduan & Tentang Aplikasi', description: 'Membuka dokumentasi penggunaan lengkap.' },
];

export const DEFAULT_ROLE_PERMISSIONS: Record<UserRole, PermissionKey[]> = {
  Admin: [
    'view_dashboard',
    'manage_siswa',
    'manage_guru',
    'manage_kelas',
    'manage_settings',
    'manage_users',
    'absen_manual',
    'approve_izin_siswa',
    'manage_pelanggaran',
    'view_reports',
    'export_reports',
    'send_whatsapp',
    'view_guide',
  ],
  Kepsek: [
    'view_dashboard',
    'approve_izin_guru',
    'view_reports',
    'export_reports',
    'send_whatsapp',
    'view_guide',
  ],
  WKS: [
    'view_dashboard',
    'approve_izin_panjang',
    'manage_pelanggaran',
    'view_reports',
    'export_reports',
    'send_whatsapp',
    'view_guide',
  ],
  Walas: [
    'view_dashboard',
    'absen_manual',
    'approve_izin_siswa',
    'view_reports',
    'export_reports',
    'send_whatsapp',
    'view_guide',
  ],
  Guru_Mapel: [
    'view_dashboard',
    'fast_qr_mapel',
    'view_reports',
    'export_reports',
    'view_guide',
  ],
  Siswa: [
    'view_dashboard',
    'take_attendance',
    'view_reports',
    'view_guide',
  ],
  Ortu: [
    'view_dashboard',
    'view_child_monitor',
    'view_reports',
    'export_reports',
    'view_guide',
  ],
};

export interface SheetUser {
  Username: string;
  Password_Hash: string;
  Role: UserRole;
  NISN_NIP_Terkait: string;
  No_HP: string;
  Nama_Lengkap: string;
  Must_Change_Password?: boolean;
}

export type PublicUser = Omit<SheetUser, 'Password_Hash'>;

export interface SheetSiswa {
  NISN: string;
  Nama: string;
  Kelas: string;
  No_HP_Ortu: string;
  NISN_Ortu_Login: string;
  Fingerprint_ID: string;
  Fingerprint_Template_JSON: string;
  QR_Code_Data: string;
}

export type SignatureMode = 'barcode' | 'image';

export interface SheetGuru {
  NIP: string;
  Nama_Guru: string;
  Role_Guru: GuruRole;
  Kelas_Wali: string;
  Mata_Pelajaran: string;
  No_HP_Guru: string;
  TTD_Mode?: SignatureMode;
  TTD_Image_URL?: string;
}

export interface SheetKelas {
  Nama_Kelas: string;
  Tingkat: string;
  Wali_Kelas_NIP: string;
  Kapasitas: number;
}

export interface SheetPresensi {
  ID: string;
  Tanggal: string;
  NISN: string;
  Nama: string;
  Kelas: string;
  Jam_Masuk: string;
  Jam_Pulang: string;
  Status: AttendanceStatus;
  Foto_Bukti_URL: string;
  Latitude: number;
  Longitude: number;
  Jarak_Meter: number;
  Metode: string;
  Mata_Pelajaran?: string;
  Dicatat_Oleh?: string;
  Alasan_Terlambat?: string;
}

export interface SheetIzin {
  ID: string;
  Tanggal: string;
  NISN: string;
  Nama: string;
  Kelas: string;
  Jenis: 'Sakit' | 'Izin';
  Alasan: string;
  Bukti_Foto_URL: string;
  Status_Approve: ApproveStatus;
  Diapprove_Oleh: string;
  Durasi_Hari: number;
  Tipe_Pemohon?: 'Siswa' | 'Guru';
}

export interface SheetSettingSekolah {
  Nama_Sekolah: string;
  Tahun_Ajaran: string;
  Semester: 'Gasal' | 'Genap';
  Latitude_Sekolah: number;
  Longitude_Sekolah: number;
  Radius_Meter: number;
  Jam_Batas_Terlambat: string;
  Jam_Pulang_Min: string;
  Fonnte_Configured: boolean;
  Auto_WA_Presensi_Ortu?: boolean;
  Admin_Passcode_Configured?: boolean;
  Admin_Passcode_Mode?: 'env' | 'default' | 'custom' | 'disabled';
  Jwt_Configured?: boolean;
  Jwt_Mode?: 'env' | 'custom' | 'default';
  Spreadsheet_URL: string;
  Apps_Script_URL: string;
  Logo_Sekolah_URL: string;
  Banner_Sekolah_URL: string;
  Nama_Kepsek: string;
  NIP_Kepsek: string;
  TTD_Kepsek_Mode?: SignatureMode;
  TTD_Kepsek_Image_URL?: string;
  Nama_WKS: string;
  NIP_WKS: string;
  TTD_WKS_Mode?: SignatureMode;
  TTD_WKS_Image_URL?: string;
  TTD_Barcode_Aktif: boolean;
  Alamat_Sekolah: string;
  Auto_Sync_Interval_Min: number;
  Last_Sync_At: string;
  Last_Sync_Status: 'Belum' | 'Sukses' | 'Gagal';
  Last_Sync_Message: string;
  Sheets_Connected?: boolean;
  Spreadsheet_Online?: boolean;
  Last_Connectivity_Check_At?: string;
  Pending_Sheets_Sync?: number;
  App_Script_Version?: string;
  Role_Permissions: Record<UserRole, PermissionKey[]>;
}

export interface ParentNotification {
  ID: string;
  Timestamp: string;
  NISN: string;
  Nama_Siswa: string;
  Kelas: string;
  Tipe: string;
  Status: string;
  Jam: string;
  Title: string;
  Message: string;
  Metode: string;
  Read: boolean;
}

export interface PushSubscriptionRecord {
  id: string;
  nisn: string;
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  username: string;
  userAgent?: string;
  createdAt?: string;
}

export interface SheetPelanggaran {
  ID: string;
  Tanggal: string;
  NISN: string;
  Nama: string;
  Kelas: string;
  Jenis_Pelanggaran: 'Terlambat' | 'Alpa';
  Keterangan: string;
  Tindak_Lanjut: string;
}

export interface WhatsAppLog {
  ID: string;
  Timestamp: string;
  Target_HP: string;
  Nama_Penerima: string;
  Jenis: string;
  Pesan: string;
  Status: 'Terkirim' | 'Simulasi' | 'Gagal';
  Detail: string;
}

export type ActivityCategory =
  | 'Auth'
  | 'Master'
  | 'Presensi'
  | 'Izin'
  | 'Pelanggaran'
  | 'WhatsApp'
  | 'Pengaturan'
  | 'Database';

export interface ActivityLog {
  ID: string;
  Timestamp: string;
  Username: string;
  Nama: string;
  Role: UserRole | 'System';
  Kategori: ActivityCategory;
  Aksi: string;
  Detail: string;
}

export interface WeeklyChartDay {
  tanggal: string;
  label: string;
  hadir: number;
  terlambat: number;
  izinSakit: number;
  alpa: number;
}

export interface OfflineAttendancePayload {
  localId: string;
  createdAt: string;
  type: 'masuk' | 'pulang';
  Tanggal: string;
  Jam: string;
  NISN: string;
  Latitude: number;
  Longitude: number;
  Jarak_Meter: number;
  Foto_Bukti_URL: string;
  Metode: string;
}

export function formatNisn(raw: unknown): string {
  const clean = String(raw || '').trim().replace(/\D/g, '');
  if (!clean) return '';
  return clean.padStart(10, '0').slice(-10);
}

