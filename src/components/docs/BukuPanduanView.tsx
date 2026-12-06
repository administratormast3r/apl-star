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
  FolderArchive,
  KeyRound,
  Layers,
  MessageSquare,
  QrCode,
  Rocket,
  ScanFace,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  UserCheck,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { FULL_GOOGLE_APPS_SCRIPT } from '../../lib/apps-script-source';
import { exportBukuPanduanPDF } from '../../lib/export-utils';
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
    { id: 'navigasi', label: '1. Login, Navigasi & Profil', icon: Smartphone },
    { id: 'master', label: '2. Siswa, Guru & Kelas (Bulk)', icon: Layers },
    { id: 'absen', label: '3. Presensi Area Sekolah & Edit', icon: ScanFace },
    { id: 'laporan', label: '4. Laporan & 3 TTD Barcode', icon: FileBarChart2 },
    { id: 'roles', label: '5. 7 Peran & Backup/Restore', icon: ShieldCheck },
    { id: 'database', label: '6. Pengaturan & Database Sync', icon: Database },
    { id: 'script', label: '7. Script Google (v1.2.2)', icon: Code2 },
    { id: 'api', label: '8. Mobile HP, Fonnte & REST API', icon: KeyRound },
  ],
  Kepsek: [
    { id: 'navigasi', label: '1. Navigasi, Profil & Reset Sandi', icon: Smartphone },
    { id: 'kepsek_monitor', label: '2. Dashboard & Siswa Bermasalah', icon: ShieldAlert },
    { id: 'kepsek_izin', label: '3. Persetujuan Izin Guru & Staf', icon: UserCheck },
    { id: 'laporan', label: '4. Laporan, Edit & 3 TTD Barcode', icon: FileBarChart2 },
  ],
  WKS: [
    { id: 'navigasi', label: '1. Navigasi, Profil & Reset Sandi', icon: Smartphone },
    { id: 'wks_monitor', label: '2. Monitoring Terlambat & Edit', icon: ShieldAlert },
    { id: 'wks_pelanggaran', label: '3. Pelanggaran & Surat Panggilan', icon: FileBarChart2 },
    { id: 'wks_izin', label: '4. Rekap Izin > 3 Hari & Laporan', icon: UserCheck },
  ],
  Walas: [
    { id: 'navigasi', label: '1. Navigasi, Profil & Reset Sandi', icon: Smartphone },
    { id: 'walas_absensi', label: '2. Absensi Kelas, Manual & Edit', icon: CalendarCheck },
    { id: 'walas_izin', label: '3. Persetujuan Izin Kelas (Filter)', icon: UserCheck },
    { id: 'walas_rekap', label: '4. Rekap Bulanan, WA & Laporan', icon: FileBarChart2 },
  ],
  Guru_Mapel: [
    { id: 'navigasi', label: '1. Navigasi, Profil & Reset Sandi', icon: Smartphone },
    { id: 'guru_scan', label: '2. Mode Cepat Scan QR & Siswa', icon: QrCode },
    { id: 'guru_tabel', label: '3. Tabel Kehadiran Mapel & Laporan', icon: FileBarChart2 },
  ],
  Siswa: [
    { id: 'navigasi', label: '1. Login, Profil & Reset Sandi', icon: Smartphone },
    { id: 'absen', label: '2. Presensi Area Sekolah & Barcode', icon: ScanFace },
    { id: 'siswa_riwayat', label: '3. Riwayat Kehadiran & Kartu QR', icon: CalendarCheck },
    { id: 'siswa_izin', label: '4. Ajukan Izin/Sakit & Laporan', icon: FileBarChart2 },
  ],
  Ortu: [
    { id: 'navigasi', label: '1. Login & Pantau Kehadiran Anak', icon: Smartphone },
    { id: 'ortu_riwayat', label: '2. Riwayat Anak (Filter) & Log WA', icon: MessageSquare },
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
    name: 'Users_Guru',
    cols: 'Username | Password_Hash | Role | NISN_NIP_Terkait | No_HP | Nama_Lengkap | Must_Change_Password',
  },
  {
    name: 'Siswa',
    cols: 'NISN | Nama | Kelas | No_HP_Ortu | NISN_Ortu_Login | Foto_Wajah_URL | Face_Descriptor_JSON | QR_Code_Data',
  },
  { name: 'Guru', cols: 'NIP | Nama_Guru | Role_Guru | Kelas_Wali | Mata_Pelajaran | No_HP_Guru' },
  { name: 'Kelas', cols: 'Nama_Kelas | Tingkat | Wali_Kelas_NIP | Kapasitas' },
  {
    name: 'Presensi',
    cols: 'ID | Tanggal | NISN | Nama | Kelas | Jam_Masuk | Jam_Pulang | Status | Foto_Bukti_URL | Latitude | Longitude | Jarak_Meter | Metode | Mata_Pelajaran | Dicatat_Oleh',
  },
  {
    name: 'Izin',
    cols: 'ID | Tanggal | NISN | Nama | Kelas | Jenis | Alasan | Bukti_Foto_URL | Status_Approve | Diapprove_Oleh | Durasi_Hari | Tipe_Pemohon',
  },
  {
    name: 'Setting_Sekolah',
    cols: 'Nama_Sekolah | Alamat_Sekolah | Latitude_Sekolah | Longitude_Sekolah | Radius_Meter | Jam_Batas_Terlambat | Jam_Pulang_Min | Auto_Sync_Interval_Min | Spreadsheet_URL | Nama_Kepsek | NIP_Kepsek | Nama_WKS | NIP_WKS | TTD_Barcode_Aktif | Logo_Sekolah_URL | Banner_Sekolah_URL | JWT_Secret',
  },
  { name: 'Pelanggaran', cols: 'ID | Tanggal | NISN | Nama | Kelas | Jenis_Pelanggaran | Keterangan | Tindak_Lanjut' },
];

const PDF_SECTIONS_BY_ROLE: Record<UserRole, Array<{ title: string; points: string[] }>> = {
  Admin: [
    {
      title: 'Koneksi Database Otomatis, Login & Navigasi Side Menu / Top Bar',
      points: [
        'Begitu aplikasi dibuka, sistem langsung terhubung ke database Google Spreadsheet (10 Sheet) dan Google Apps Script v1.2.2 bawaan SMA Tarakanita Citra Raya secara otomatis.',
        'Top Bar dirapikan khusus pintasan utama, sedangkan menu Scan Barcode Sekolah tersedia di Side Menu dan Manajemen User mendukung filter Role & Status Password.',
        'Akun baru hasil generate massal memakai Password awal = Username, dengan saran ubah password saat login pertama lewat Profil Pengguna (dilengkapi ikon Mata).',
      ],
    },
    {
      title: 'Data Siswa, Data Guru & Data Kelas (NISN Angka 0 & Generate Idempoten)',
      points: [
        'Data Siswa, Data Guru, dan Data Kelas memiliki Template Excel (.xlsx), Import Excel massal, pencarian, sortir kolom, Bulk Edit, dan Hapus Masal.',
        'NISN dengan angka 0 di depan (mis. 0012345678 untuk Siswa dan ortu_0012345678 untuk Orang Tua) dipertahankan otomatis di aplikasi, Excel, maupun Spreadsheet v1.2.2.',
        'Tombol Generate Akun Siswa & Orang Tua serta Generate Akun Guru & Walas bersifat idempoten: jika dijalankan 2 kali atau lebih, akun yang sudah terbuat otomatis dilewati dan tidak dibuat ulang.',
      ],
    },
    {
      title: 'Sekolah, Laporan 3 TTD Barcode, Backup 10-Sheet, Data Percobaan & Reset Non-Admin',
      points: [
        'Pengaturan default SMA Tarakanita Citra Raya (Radius 100 meter, Batas Terlambat 06:55, Jam Pulang 14:35) dengan pencarian lokasi pada Peta Leaflet serta tombol Simpan Seluruh Pengaturan di bagian paling bawah halaman.',
        'Menu Laporan mendukung Muat Ulang data, filter Bulan, Kelas, Status, Nama/NISN, sortir tabel, Edit Kehadiran, Export Excel, dan PDF ber-3 QR Barcode pengesahan.',
        'Muat Data Percobaan hanya mengisi data contoh sekolah (Siswa, Guru, Kelas, Presensi, Izin, Pelanggaran, Log WA) tanpa membuat akun pengguna—gunakan tombol Generate Akun untuk membuat akun. Reset Seluruh Data ke 0 / Default menghapus semua data sekolah beserta seluruh akun selain Admin.',
      ],
    },
    {
      title: 'Sinkronisasi Database 10-Sheet, Auto-Sync & WhatsApp Fonnte',
      points: [
        'Menu Database & Fonnte -> Tab Database & Auto-Sync menyatukan banner Google Spreadsheet, tombol Kirim/Tarik Data, Auto-Sync, struktur 10-Sheet, serta salin Code.gs v1.2.2.',
        'Tab Fonnte WhatsApp API mengatur token device Fonnte serta log notifikasi masuk/terlambat/alpa 08:00.',
      ],
    },
  ],
  Kepsek: [
    {
      title: 'Navigasi Kepala Sekolah, Tema & Reset Password (Lihat Sandi)',
      points: [
        'Top Bar menampilkan tombol ikon cepat khusus Kepala Sekolah (Tarik Data Sheet, Izin Guru & Staf, Laporan, Ubah Tema, dan Profil).',
        'Side menu di kiri menampilkan identitas sekolah, dan dapat dilipat/dibuka pada layar desktop maupun handphone.',
        'Klik ikon Profil Pengguna di kanan atas untuk melakukan Reset Password langsung tanpa memasukkan password lama, dilengkapi tombol ikon Mata untuk melihat teks sandi.',
      ],
    },
    {
      title: 'Dashboard Eksekutif, Rekap Per Tingkat & Siswa Bermasalah (Filter)',
      points: [
        'Pantau grafik tren kehadiran mingguan serta persentase hadir per tingkat (X, XI, XII tanpa jurusan) secara real-time.',
        'Pada panel Siswa Bermasalah, gunakan kotak pencarian, filter Kelas, dan filter Kategori (Alpa >= 2x atau Terlambat >= 3x) untuk memantau siswa yang perlu perhatian.',
      ],
    },
    {
      title: 'Persetujuan Izin Guru & Staf (Filter Lengkap)',
      points: [
        'Buka menu Izin Guru & Staf untuk menyetujui atau menolak pengajuan izin guru maupun staf.',
        'Gunakan filter Pencarian, Status Approve (Pending/Approved/Rejected), Jenis (Izin/Sakit), dan Tanggal agar pengecekan lebih cepat.',
      ],
    },
    {
      title: 'Laporan Terpadu, Edit Kehadiran & 3 TTD Barcode',
      points: [
        'Pada menu Laporan -> Log Presensi Harian, Kepala Sekolah dapat menekan tombol Edit untuk mengoreksi Status atau Jam Masuk/Pulang siswa bila diperlukan.',
        'Ekspor laporan resmi dalam format Excel atau PDF ber-kop sekolah lengkap dengan 3 TTD Barcode (Kepala Sekolah, WKS, Wali Kelas).',
      ],
    },
  ],
  WKS: [
    {
      title: 'Navigasi WKS Kesiswaan, Top Bar & Reset Password',
      points: [
        'Top Bar menyediakan pintasan ikon cepat ke Monitoring Terlambat, Data Pelanggaran, Laporan, Ubah Tema, dan Profil Pengguna.',
        'Klik ikon Profil di pojok kanan atas untuk Reset Password tanpa password lama dengan fitur tampil/sembunyikan password.',
      ],
    },
    {
      title: 'Monitoring Terlambat, Siswa Bermasalah & Edit Kehadiran',
      points: [
        'Di menu Monitoring Terlambat, gunakan filter Pencarian, Kelas, dan Tanggal untuk menyaring daftar siswa terlambat, serta klik Kirim Teguran WA untuk mengirim pesan Fonnte ke orang tua.',
        'Gunakan tombol Edit pada baris presensi jika perlu mengoreksi status kehadiran atau jam masuk/pulang siswa.',
        'Pada bagian Siswa Bermasalah, saring siswa berdasarkan Kelas maupun Kategori (Alpa / Terlambat berulang).',
      ],
    },
    {
      title: 'Data Pelanggaran & Cetak Surat Panggilan Orang Tua (PDF)',
      points: [
        'Catat jenis pelanggaran, keterangan, dan tindak lanjut pada halaman Data Pelanggaran.',
        'Cetak Surat Panggilan Orang Tua resmi berformat PDF hanya dengan satu kali klik.',
      ],
    },
    {
      title: 'Rekap Izin (> 3 Hari) & Laporan Sekolah',
      points: [
        'Saring pengajuan izin panjang (> 3 hari) maupun seluruh izin berdasarkan Status Approve, Jenis (Izin/Sakit), Tanggal, dan Pencarian, lalu klik Setujui atau Tolak.',
        'Akses menu Laporan untuk mengunduh rekap bulanan PDF dengan 3 TTD Barcode.',
      ],
    },
  ],
  Walas: [
    {
      title: 'Navigasi Wali Kelas, Profil & Reset Password',
      points: [
        'Seluruh data di menu Wali Kelas otomatis difilter khusus ke kelas perwalian Anda.',
        'Gunakan Top Bar ikon cepat untuk berpindah ke Absensi Kelas, Izin Kelas, Kirim WA, atau Laporan, serta klik Profil di kanan atas untuk Reset Password (tersedia ikon Mata lihat sandi).',
      ],
    },
    {
      title: 'Absensi Kelas Saya (Filter Per Hari), Absen Manual & Edit Kehadiran',
      points: [
        'Di menu Absensi Kelas Saya, pilih tanggal pada Filter Per Hari (atau aktifkan Semua Tanggal), filter Status, dan cari Nama/NISN untuk melihat rekap harian kelas.',
        'Gunakan formulir Absen Manual oleh Wali Kelas bila ada siswa yang lupa membawa kartu QR atau ponsel bermasalah.',
        'Tekan tombol Edit pada baris log kehadiran kelas Anda untuk memperbaiki Status (Hadir/Terlambat/Izin/Sakit/Alpa) serta Jam Masuk/Pulang.',
      ],
    },
    {
      title: 'Persetujuan Izin Kelas Saya (Filter)',
      points: [
        'Di menu Izin Kelas Saya, gunakan filter Pencarian, Status Approve, Jenis (Izin/Sakit), dan Tanggal untuk menyaring pengajuan siswa.',
        'Periksa alasan, durasi hari tidak masuk, serta foto surat sebelum menekan Setujui atau Tolak.',
      ],
    },
    {
      title: 'Rekap Bulanan, Kirim WA Orang Tua & Laporan Kelas',
      points: [
        'Tekan tombol Kirim Rekap WA Kelas di halaman Absensi Kelas untuk mengirimkan ringkasan kehadiran ke orang tua melalui WhatsApp Fonnte.',
        'Buka menu Laporan untuk mencetak rekap bulanan atau log harian kelas dalam format Excel/PDF dengan TTD Barcode.',
      ],
    },
  ],
  Guru_Mapel: [
    {
      title: 'Navigasi Guru Mapel, Profil & Reset Password',
      points: [
        'Top Bar menampilkan pintasan cepat ke Mode Scan Mapel, Rekap Mapel, Laporan, Ubah Tema, dan Profil Pengguna.',
        'Klik ikon Profil di kanan atas untuk Reset Password tanpa password lama, lengkap dengan ikon Mata untuk melihat sandi.',
      ],
    },
    {
      title: 'Mode Cepat Scan QR & Pencatatan Kelas Mata Pelajaran',
      points: [
        'Pilih Kelas target dan ketik nama Mata Pelajaran Anda, lalu pilih Status Cepat (Hadir/Terlambat/Izin/Sakit).',
        'Pindai QR Kartu Siswa menggunakan kamera (atau masukkan NISN / klik tombol status di samping nama siswa pada Daftar Siswa Kelas).',
      ],
    },
    {
      title: 'Tabel Kehadiran Mata Pelajaran, Filter & Laporan',
      points: [
        'Pada menu Absensi Mapel tersedia ringkasan jumlah Hadir, Terlambat, Izin, Sakit, dan Alpa serta Tabel Kehadiran Mata Pelajaran lengkap.',
        'Saring tabel berdasarkan Tanggal / Semua Tanggal, Khusus Mapel / Semua Mapel, Status, dan pencarian Nama/NISN.',
        'Gunakan menu Laporan untuk melihat rekapitulasi siswa dan mengekspor laporan PDF/Excel.',
      ],
    },
  ],
  Siswa: [
    {
      title: 'Login Langsung, Top Bar & Reset Password (Lihat Sandi)',
      points: [
        'Siswa langsung masuk menggunakan Username/NISN dan Password yang diberikan sekolah tanpa perlu mengatur database spreadsheet.',
        'Top Bar menyediakan tombol ikon cepat ke Kartu QR, Ajukan Izin, Riwayat Kehadiran, Laporan, Ubah Tema, dan Profil.',
        'Klik Profil di pojok kanan atas untuk Reset Password kapan saja tanpa password lama, dilengkapi ikon Mata untuk melihat sandi yang diketik.',
      ],
    },
    {
      title: 'Presensi Area Sekolah (GPS Lokasi, Barcode Siswa & Scan oleh Petugas)',
      points: [
        'Langkah 1 (Lokasi Area Sekolah GPS): Siswa tiba di area sekolah dan menekan tombol Cek Lokasi / Absen Berdasarkan Lokasi (radius default 100m dari titik sekolah SMA Tarakanita Citra Raya).',
        'Langkah 2 (Tunjukkan Barcode): Layar HP siswa otomatis menampilkan Barcode / QR Code Presensi Siswa (batas tepat waktu 06:55, pulang minimal 14:35). Tunjukkan layar ke Petugas Sekolah (WKS, Walas, atau Guru).',
        'Langkah 3 (Di-scan Petugas): Petugas memindai barcode siswa menggunakan menu Scan Barcode Sekolah di Side Menu. Presensi tercatat sah seketika dan notifikasi WhatsApp terkirim ke Orang Tua.',
      ],
    },
    {
      title: 'Riwayat Kehadiran (Filter) & Kartu QR Pelajar',
      points: [
        'Di menu Riwayat Kehadiran, gunakan kotak Pencarian, filter Status, dan filter Tanggal untuk mencari catatan kehadiran Anda beserta kolom Metode.',
        'Unduh atau tampilkan Kartu QR Code Pelajar dari menu Kartu QR saya.',
      ],
    },
    {
      title: 'Ajukan Izin / Sakit (Keterangan Durasi Hari) & Laporan Saya',
      points: [
        'Pada formulir Ajukan Izin / Sakit, pilih Jenis Pengajuan (Izin atau Sakit) lalu isi angka pada kolom Lama / Durasi Tidak Masuk (Jumlah Hari) lengkap dengan satuan Hari.',
        'Unggah foto surat keterangan bila ada dan pantau status persetujuan (Pending / Approved) serta cetak Laporan pribadi di menu Laporan.',
      ],
    },
  ],
  Ortu: [
    {
      title: 'Login Orang Tua & Pantau Kehadiran Ananda Real-Time',
      points: [
        'Orang Tua langsung masuk memakai akun terdaftar tanpa harus mengatur link spreadsheet sekolah.',
        'Dashboard menampilkan status kehadiran ananda hari ini (jam masuk, jam pulang, status) serta ringkasan kehadiran bulanan.',
      ],
    },
    {
      title: 'Riwayat Kehadiran Ananda (Filter) & Log Notifikasi WhatsApp',
      points: [
        'Pada halaman Riwayat Kehadiran Anak, saring data menggunakan kotak Pencarian, filter Status, dan filter Tanggal.',
        'Pantau Log Notifikasi WhatsApp Fonnte untuk melihat riwayat pesan kehadiran, keterlambatan, atau rekap bulanan dari sekolah.',
      ],
    },
    {
      title: 'Unduh Laporan Kehadiran Ananda (PDF & Excel)',
      points: [
        'Buka menu Laporan dari side menu atau ikon Top Bar untuk melihat Rekapitulasi Bulanan dan Log Presensi Harian ananda.',
        'Tekan Export PDF untuk menyimpan laporan resmi sekolah atau Export Excel untuk arsip pribadi.',
      ],
    },
  ],
};

const GuideImageCard: React.FC<{
  src: string;
  alt: string;
  caption: string;
}> = ({ src, alt, caption }) => {
  const [failed, setFailed] = useState(false);

  return (
    <figure className="overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/70 shadow-sm">
      {!failed ? (
        <img
          src={src}
          alt={alt}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="w-full h-auto max-h-80 object-cover object-top"
        />
      ) : (
        <div className="flex h-44 items-center justify-center p-6 text-center text-xs text-slate-500 dark:text-slate-400">
          {caption}
        </div>
      )}
      <figcaption className="border-t border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-2.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
        {caption}
      </figcaption>
    </figure>
  );
};

export const BukuPanduanView: React.FC<BukuPanduanViewProps> = ({ username }) => {
  const { settings, user } = useAuth();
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

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, chapter);
    } catch {
      // ignore storage error
    }
  }, [chapter, storageKey]);

  useEffect(() => {
    if (role !== 'Admin') return;
    fetch('/api/docs')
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
      const sections = PDF_SECTIONS_BY_ROLE[role] || PDF_SECTIONS_BY_ROLE.Siswa;
      const fileName = await exportBukuPanduanPDF({
        setting: settings,
        sections,
        sheetHeaders: role === 'Admin' ? SHEET_HEADERS : [],
        roleLabel,
      });
      setPdfNotice(`Buku Panduan PDF (${roleLabel}) berhasil diunduh: ${fileName}`);
      setTimeout(() => setPdfNotice(''), 4000);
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
            <GuideImageCard
              src="/src/assets/images/guide_login_db_gate_1796404879016.jpg"
              alt="Halaman Login STAR School of Tarakanita Attendance Record"
              caption={
                role === 'Admin'
                  ? 'Tampilan Login Admin: Database Google Spreadsheet 10-Sheet terhubung otomatis untuk SMA Tarakanita Citra Raya.'
                  : `Tampilan Login ${roleLabel}: Langsung masuk menggunakan akun sekolah Anda tanpa perlu mengatur link database.`
              }
            />
            <GuideImageCard
              src="/src/assets/images/guide_topbar_sidebar_clean_1796404878256.jpg"
              alt="Side Menu Nama Sekolah, Top Bar Ikon Khusus Role dan Reset Password"
              caption={`Side menu lipat anti-bertumpuk, Top Bar berisi pintasan khusus ${roleLabel}, serta dialog Reset Password dengan ikon Mata (Lihat Sandi).`}
            />
          </div>
          <div className="lg:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4 text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Navigasi, Top Bar &amp; Reset Password untuk {roleLabel}
            </h3>

            {role === 'Admin' ? (
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-4 space-y-1.5">
                <p className="font-bold text-[#1E3A8A] dark:text-[#D4AF37]">
                  1. Akses Database Otomatis &amp; Rekomendasi Ganti Sandi Awal
                </p>
                <ul className="list-disc pl-5 space-y-1 text-xs">
                  <li>
                    Aplikasi STAR langsung terhubung ke database Google Spreadsheet 10-Sheet bawaan{' '}
                    <strong>SMA Tarakanita Citra Raya</strong> tanpa perlu setup manual dari halaman Login.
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
                  1. Login Cepat Menggunakan Akun {roleLabel}
                </p>
                <ul className="list-disc pl-5 space-y-1 text-xs">
                  <li>
                    Masuk memakai <strong>Username</strong> dan <strong>Password</strong> yang diberikan oleh Admin /
                    Operator TU sekolah (password awal standar sama dengan username).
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
                2. Side Menu Lipat &amp; Top Bar Ringkas untuk {roleLabel}
              </p>
              <ol className="list-decimal pl-5 space-y-1 text-xs">
                <li>
                  Side menu dapat ditutup dan dibuka kembali lewat tombol panah di pojok atas sidebar serta memuat akses ke{' '}
                  <strong>Scan Barcode Sekolah</strong> bagi petugas berwenang.
                </li>
                <li>
                  Bagian atas (Top Bar) menampilkan pintasan ringkas yang rapi tanpa tombol berlebih, tombol ubah Tema
                  (Terang/Gelap), serta ikon Profil Pengguna.
                </li>
                <li>Banner sekolah di Dashboard menampilkan identitas sekolah, tanggal hari ini, dan ringkasan kehadiran.</li>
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
            <GuideImageCard
              src="/src/assets/images/guide_siswa_guru_kelas_1796403391553.jpg"
              alt="Pengelolaan Tabel Data Siswa Guru dan Kelas dengan Sortir Import Excel dan Bulk Edit"
              caption="Modul Data Siswa, Data Guru, dan Data Kelas lengkap dengan Template & Import Excel, NISN berawalan 0, Sortir Kolom, serta Bulk Edit & Hapus Masal."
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
          </div>
        </div>
      )}

      {/* BAB ABSEN (dipakai Admin & Siswa) */}
      {chapter === 'absen' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-6">
            <GuideImageCard
              src="/src/assets/images/guide_three_step_absen_1796306411806.jpg"
              alt="Alur Presensi Area Sekolah Lokasi GPS, Barcode Siswa, dan Scan Petugas"
              caption="Alur Presensi Area Sekolah — Siswa cek lokasi di area sekolah, tunjukkan Barcode, dan di-scan oleh Petugas (WKS, Walas, atau Guru)."
            />
          </div>
          <div className="lg:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4 text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Prosedur Presensi Area Sekolah (GPS Lokasi + Tunjukkan Barcode + Scan Petugas)
            </h3>
            <ol className="list-decimal pl-5 space-y-2.5 text-xs">
              <li>
                <strong>Langkah 1 — Cek Lokasi di Area Sekolah (GPS Geofencing):</strong> Setibanya siswa di area sekolah, tekan{' '}
                <em>Cek Lokasi di Area Sekolah</em>. Sistem menghitung jarak GPS secara real-time dan menolak lokasi
                palsu (Fake GPS).
              </li>
              <li>
                <strong>Langkah 2 — Tunjukkan Barcode ke Petugas:</strong> Setelah lokasi valid, layar siswa otomatis
                menampilkan Barcode/QR <code>STAR:NISN</code>. Tunjukkan layar ke petugas sekolah yang berjaga (<strong>WKS, Walas, atau Guru</strong>).
              </li>
              <li>
                <strong>Langkah 3 — Di-scan oleh Petugas Sekolah:</strong> Petugas membuka menu{' '}
                <strong>Scan Barcode Sekolah</strong> dan memindai barcode siswa. Presensi langsung tercatat, status Hadir/Terlambat
                otomatis tervalidasi, dan notifikasi WhatsApp terkirim ke orang tua. (Tersedia opsi darurat{' '}
                <em>Scan Wajah Mandiri</em> apabila petugas sedang sibuk.)
              </li>
              <li>
                <strong>Absen Pulang &amp; Mode Offline:</strong> Tab <em>Absen Pulang</em> aktif setelah jam pulang minimal
                dan dapat di-scan petugas sekolah dalam mode Pulang. Saat koneksi terputus, data dapat disinkronkan saat online kembali.
              </li>
              {role === 'Admin' && (
                <li>
                  <strong>Edit Kehadiran (Admin, Kepsek, WKS, Walas):</strong> Koreksi status atau jam masuk/pulang siswa
                  dapat dilakukan langsung melalui tombol <strong>Edit</strong> pada tabel Log Presensi Harian di menu
                  Laporan.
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
            <GuideImageCard
              src="/src/assets/images/guide_laporan_barcode_1796395717091.jpg"
              alt="Halaman Laporan Terpadu dengan Filter Edit Kehadiran Export PDF dan 3 TTD Barcode"
              caption="Halaman Laporan STAR lengkap dengan filter Bulan/Kelas/Status, tombol Edit Kehadiran, serta 3 QR Barcode pengesahan."
            />
          </div>
          <div className="lg:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
            <div className="flex items-center gap-2">
              <QrCode className="h-5 w-5 text-[#1E3A8A] dark:text-[#D4AF37]" />
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Laporan Terpadu, Edit Kehadiran &amp; 3 TTD Barcode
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
                siswa.
              </li>
              <li>
                Klik <strong>Export Excel (.xlsx)</strong> atau <strong>Export PDF + 3 TTD Barcode</strong> untuk dokumen
                resmi ber-kop sekolah lengkap dengan QR pengesahan Kepala Sekolah, Wakil Kepala Sekolah, dan Wali Kelas.
              </li>
            </ol>
          </div>
        </div>
      )}

      {role === 'Admin' && chapter === 'roles' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-5 space-y-4">
            <GuideImageCard
              src="/src/assets/images/guide_dashboard_export_1796306412409.jpg"
              alt="Dashboard Eksekutif Grafik Mingguan"
              caption="Dashboard interaktif dengan banner sekolah, grafik mingguan, dan daftar siswa yang dapat diurutkan."
            />
            <GuideImageCard
              src="/src/assets/images/guide_backup_users_1796395716341.jpg"
              alt="Menu Backup Restore dan Manajemen User Hak Akses 7 Role"
              caption="Submenu Backup & Restore 10-Sheet (.json/.xlsx) serta Manajemen User berfilter Role & Status Password."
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
                  desc: 'Kelola Siswa (NISN berawalan 0), Guru & Kelas (sortir, bulk edit, hapus masal), Edit Kehadiran, Sekolah/Peta Cari Lokasi, Spreadsheet 10-Sheet, Backup/Restore, User & Role (filter).',
                },
                {
                  role: '2. Kepala Sekolah (Kepsek)',
                  desc: 'Dashboard grafik & siswa bermasalah (filter), approve izin guru & staf (filter), Edit Kehadiran, & cetak Laporan PDF 3 TTD Barcode.',
                },
                {
                  role: '3. WKS Kesiswaan',
                  desc: 'Monitoring terlambat & siswa bermasalah (filter), Edit Kehadiran, teguran WA, data pelanggaran & surat panggilan PDF, approve izin > 3 hari.',
                },
                {
                  role: '4. Wali Kelas (Walas)',
                  desc: 'Absensi kelas dengan filter per hari, absen manual & Edit Kehadiran kelas, approve izin kelas (filter), rekap WA & Laporan.',
                },
                {
                  role: '5. Guru Mata Pelajaran',
                  desc: 'Mode cepat Scan QR mapel, daftar siswa kelas, Tabel Kehadiran Mapel dengan filter lengkap & menu Laporan.',
                },
                {
                  role: '6. Siswa',
                  desc: 'Absen 3 langkah GPS + QR (atau Scan Wajah pengganti barcode), riwayat kehadiran (filter), ajukan izin/sakit (satuan Hari) & Kartu QR.',
                },
                {
                  role: '7. Orang Tua / Wali',
                  desc: 'Pantau kehadiran ananda real-time, filter riwayat kehadiran anak, cek log WhatsApp Fonnte & unduh Laporan PDF.',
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
                maupun <code>.xlsx</code> (10 sheet lengkap termasuk <code>Users_Siswa</code> &amp; <code>Users_Guru</code>),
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
              <GuideImageCard
                src="/src/assets/images/guide_pengaturan_reset_sample_1796404877912.jpg"
                alt="Pengaturan Identitas Sekolah Peta Cari Lokasi Radius 100m dan Tombol Simpan Bawah"
                caption="Pengaturan Sekolah, Logo & TTD: default SMA Tarakanita Citra Raya (Radius 100m, 06:55/14:35), cari alamat di peta, dan tombol Simpan di paling bawah."
              />
              <GuideImageCard
                src="/src/assets/images/guide_sheets_sync_1796306412306.jpg"
                alt="Pengaturan Database & Auto-Sync Google Spreadsheet dan Script v1.2.2"
                caption="Menu Database & Fonnte -> Tab Database & Auto-Sync menyatukan banner Spreadsheet, Kirim/Tarik Data, Auto-Sync, struktur 10-Sheet, dan Script Code.gs v1.2.2."
              />
            </div>
            <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Pengaturan Sekolah, Peta Lokasi &amp; Tab Database &amp; Auto-Sync
              </h3>
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-4 space-y-1.5">
                <p className="font-bold text-[#1E3A8A] dark:text-[#D4AF37]">
                  A. Menu Database &amp; Fonnte &rarr; Tab Database &amp; Auto-Sync (v1.2.2)
                </p>
                <ol className="list-decimal pl-5 space-y-1">
                  <li>
                    Di menu <strong>Pengaturan &rarr; Database &amp; Fonnte</strong>, tab{' '}
                    <strong>Database &amp; Auto-Sync</strong> kini menyatukan banner <em>Buka Google Spreadsheet</em>,
                    interval Auto-Sync, tombol <strong>Kirim Data</strong> / <strong>Tarik Data</strong>,
                    dan daftar struktur 10-Sheet.
                  </li>
                  <li>
                    Kartu <strong>Script Google Apps Script (Code.gs v1.2.2)</strong> juga berada langsung di tab{' '}
                    <strong>Database &amp; Auto-Sync</strong> dengan format kolom Teks Polos (<code>@</code>) agar angka{' '}
                    <code>0</code> di depan NISN selalu terjaga, sinkronisasi reset non-Admin, serta generate akun tanpa duplikasi.
                  </li>
                </ol>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-4 space-y-1.5">
                <p className="inline-flex items-center gap-1.5 font-bold text-[#1E3A8A] dark:text-[#D4AF37]">
                  <Settings className="h-3.5 w-3.5" />
                  <span>B. Sekolah, Peta Cari Lokasi, Logo &amp; Pejabat TTD</span>
                </p>
                <p>
                  Pada menu <strong>Sekolah, Logo &amp; TTD</strong>, identitas bawaan adalah{' '}
                  <strong>SMA Tarakanita Citra Raya</strong> (Radius <strong>100m</strong>, Terlambat{' '}
                  <strong>06:55</strong>, Pulang Min <strong>14:35</strong>). Ketik nama lokasi pada kolom pencarian Peta
                  Geofencing untuk memindahkan pin koordinat, atur Logo/Banner &amp; 3 Pejabat TTD (nama &amp; NIP{' '}
                  <strong>Kepala Sekolah</strong> serta <strong>WKS</strong> otomatis terisi dari <strong>Data Guru</strong>{' '}
                  maupun saat memuat <strong>Data Percobaan</strong>), lalu tekan{' '}
                  <strong>Simpan Seluruh Pengaturan</strong> di bagian paling bawah halaman.
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
            <div className="px-5 py-3.5 flex items-center gap-2">
              <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
              <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                Struktur Kolom 10-Sheet Google Spreadsheet (Code.gs v1.2.2)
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
                Kode Lengkap Google Apps Script (<code>Code.gs v1.2.2</code>) — Siap Copy-Paste
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Mendukung 10-Sheet, format Teks Polos (<code>@</code>) agar angka <code>0</code> di depan NISN terjaga,
                riwayat versi perubahan, sinkronisasi reset bersih non-Admin, kirim/tarik data massal, dan cek Alpa jam 08:00.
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
              Jalankan fungsi <code>setupSheets</code> untuk membuat seluruh 10 sheet otomatis, lalu{' '}
              <strong>Deploy &rarr; New deployment &rarr; Web app</strong> (Execute as: <em>Me</em>, Who has access:{' '}
              <em>Anyone</em>) dan kelola sinkronisasinya di tab <strong>Database &amp; Auto-Sync</strong>.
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
              <GuideImageCard
                src="/src/assets/images/guide_mobile_responsive_1796403392805.jpg"
                alt="Tampilan Responsif Handphone dan Ekspor Buku Panduan PDF"
                caption="Tampilan responsif STAR di layar Handphone/Tablet (drawer lipat, tabel geser rapi) serta tombol Download Buku Panduan PDF."
              />
            </div>
            <div className="lg:col-span-7 space-y-4">
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                <div className="flex items-center gap-2">
                  <Smartphone className="h-4 w-4 text-[#1E3A8A] dark:text-[#D4AF37]" />
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Akses Nyaman di Handphone Android, iPhone &amp; Tablet
                  </h3>
                </div>
                <p>
                  Navigasi ponsel memakai drawer lipat di kiri atas, Top Bar ikon ringkas, dan otomatis memulihkan posisi
                  menu terakhir bila halaman tidak sengaja tertutup.
                </p>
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
                    {apiDocs.endpoints.map((ep) => (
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
            </div>
          )}
        </div>
      )}

      {/* ==================== KEPSEK CHAPTERS ==================== */}
      {chapter === 'kepsek_monitor' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-6">
            <GuideImageCard
              src="/src/assets/images/guide_dashboard_export_1796306412409.jpg"
              alt="Dashboard Kepala Sekolah Grafik Mingguan dan Siswa Bermasalah"
              caption="Dashboard Eksekutif Kepala Sekolah menampilkan tren mingguan, rekap per tingkat (X, XI, XII), dan daftar Siswa Bermasalah dengan filter lengkap."
            />
          </div>
          <div className="lg:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Dashboard Grafik, Rekap Per Tingkat &amp; Filter Siswa Bermasalah
            </h3>
            <ul className="list-disc pl-5 space-y-2">
              <li>
                <strong>Tren Kehadiran Mingguan &amp; Per Tingkat:</strong> Pantau grafik batang kehadiran harian serta bar
                persentase hadir setiap tingkat (Tingkat X, XI, dan XII tanpa jurusan).
              </li>
              <li>
                <strong>Filter Halaman Siswa Bermasalah:</strong> Gunakan kotak pencarian <em>Nama / NISN</em>, dropdown{' '}
                <strong>Semua Kelas</strong>, dan dropdown <strong>Kategori</strong> (Alpa &ge; 3x atau Terlambat &ge;
                3x) untuk langsung menemukan siswa yang perlu pembinaan.
              </li>
              <li>
                Tekan tombol <strong>Reset</strong> untuk mengembalikan seluruh filter ke tampilan penuh.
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
            <GuideImageCard
              src="/src/assets/images/guide_dashboard_export_1796306412409.jpg"
              alt="Monitoring Terlambat dan Siswa Bermasalah WKS"
              caption="Panel Monitoring Terlambat & Siswa Bermasalah WKS Kesiswaan dilengkapi filter Pencarian, Kelas, Tanggal, Kategori, serta Edit Kehadiran."
            />
          </div>
          <div className="lg:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Monitoring Terlambat, Siswa Bermasalah (Filter) &amp; Edit Kehadiran
            </h3>
            <ul className="list-disc pl-5 space-y-2">
              <li>
                <strong>Filter Daftar Siswa Terlambat:</strong> Saring data keterlambatan berdasarkan{' '}
                <em>Cari Nama/NISN</em>, <em>Kelas</em>, dan <em>Tanggal</em>. Klik <strong>Kirim Teguran WA</strong>{' '}
                untuk mengirim pesan Fonnte ke orang tua.
              </li>
              <li>
                <strong>Edit Kehadiran Siswa:</strong> Klik tombol <strong>Edit</strong> pada baris daftar presensi (atau di
                menu Laporan &rarr; Log Harian) untuk memperbarui Status, Jam Masuk, atau Jam Pulang siswa.
              </li>
              <li>
                <strong>Filter Siswa Bermasalah:</strong> Saring daftar siswa dengan Alpa &ge; 2x atau Terlambat &ge; 3x
                berdasarkan Nama/NISN, Kelas, dan Kategori.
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
              pada formulir <strong>Data Pelanggaran</strong> lalu klik <strong>Simpan Pelanggaran</strong>.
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
              Tekan <strong>Setujui</strong> atau <strong>Tolak</strong> pada baris berstatus Pending.
            </li>
            <li>
              Akses menu <strong>Laporan</strong> untuk menyaring data bulanan seluruh kelas, mengedit kehadiran jika ada
              koreksi, dan mengunduh PDF ber-3 QR Barcode Pengesahan.
            </li>
          </ul>
        </div>
      )}

      {/* ==================== WALAS CHAPTERS ==================== */}
      {chapter === 'walas_absensi' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-6">
            <GuideImageCard
              src="/src/assets/images/guide_laporan_barcode_1796395717091.jpg"
              alt="Absensi Kelas Wali Kelas Filter Per Hari dan Edit Kehadiran"
              caption="Halaman Absensi Kelas Saya untuk Wali Kelas: tersedia Filter Per Hari, Absen Manual oleh Wali Kelas, dan Edit Kehadiran."
            />
          </div>
          <div className="lg:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Absensi Kelas Saya (Filter Per Hari), Absen Manual &amp; Edit Kehadiran
            </h3>
            <ol className="list-decimal pl-5 space-y-2">
              <li>
                <strong>Filter Per Hari:</strong> Pilih tanggal tertentu di kotak <em>Filter Per Hari</em> untuk melihat
                siapa saja yang hadir/terlambat/izin pada hari tersebut, atau centang <strong>Semua Tanggal</strong> untuk
                melihat seluruh riwayat kelas. Tersedia juga filter <em>Status</em> dan pencarian <em>Nama/NISN</em>.
              </li>
              <li>
                <strong>Absen Manual oleh Wali Kelas:</strong> Jika siswa lupa membawa kartu QR atau ponsel bermasalah,
                gunakan kartu <em>Absen Manual Siswa oleh Wali Kelas</em> untuk langsung mencatat kehadirannya.
              </li>
              <li>
                <strong>Edit Kehadiran Kelas:</strong> Klik tombol <strong>Edit</strong> di tabel Absensi Kelas (atau menu
                Laporan &rarr; Log Harian) untuk memperbarui Status, Jam Masuk, maupun Jam Pulang siswa di kelas perwalian
                Anda.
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
              <strong>Setujui</strong> atau <strong>Tolak</strong>.
            </li>
          </ol>
        </div>
      )}

      {chapter === 'walas_rekap' && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            Kirim Rekap WhatsApp Kelas &amp; Laporan PDF 3 TTD Barcode
          </h3>
          <ul className="list-disc pl-5 space-y-2">
            <li>
              Pada bagian atas halaman <strong>Absensi Kelas Saya</strong>, klik tombol{' '}
              <strong>Kirim Rekap WA Kelas</strong> untuk mengirimkan ringkasan kehadiran ke nomor WhatsApp orang tua
              siswa melalui Fonnte.
            </li>
            <li>
              Buka menu <strong>Laporan</strong> untuk menyaring rekap bulanan khusus kelas Anda dan mengekspor laporan PDF
              lengkap dengan QR TTD Barcode Wali Kelas, WKS, dan Kepala Sekolah.
            </li>
          </ul>
        </div>
      )}

      {/* ==================== GURU MAPEL CHAPTERS ==================== */}
      {chapter === 'guru_scan' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-6">
            <GuideImageCard
              src="/src/assets/images/guide_three_step_absen_1796306411806.jpg"
              alt="Mode Cepat Scan QR dan Absen Siswa Per Mata Pelajaran"
              caption="Mode Cepat Scan QR untuk Guru Mata Pelajaran beserta pemilihan status cepat dan daftar siswa kelas."
            />
          </div>
          <div className="lg:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Mode Cepat Scan QR &amp; Daftar Siswa Mata Pelajaran
            </h3>
            <ol className="list-decimal pl-5 space-y-2">
              <li>
                Pilih <strong>Kelas Target</strong> dan ketik nama <strong>Mata Pelajaran</strong> yang sedang Anda ajar.
              </li>
              <li>
                Tentukan <strong>Status Cepat</strong> bawaan (Hadir, Terlambat, Izin, atau Sakit) sebelum memindai kartu
                QR siswa.
              </li>
              <li>
                Pindai QR Kartu Siswa lewat kamera, ketik NISN, atau tekan langsung tombol <strong>H / T / I / S</strong>{' '}
                di sebelah nama siswa pada panel <em>Daftar Siswa Kelas</em>.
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
              Buka menu <strong>Laporan</strong> dari side menu atau Top Bar untuk melihat rekap bulanan siswa dan mencetak
              laporan PDF/Excel.
            </li>
          </ul>
        </div>
      )}

      {/* ==================== SISWA CHAPTERS ==================== */}
      {chapter === 'siswa_riwayat' && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            Riwayat Kehadiran (Filter Pencarian) &amp; Kartu QR Saya
          </h3>
          <ol className="list-decimal pl-5 space-y-2">
            <li>
              Buka menu <strong>Riwayat Kehadiran</strong>. Gunakan kotak <strong>Cari Tanggal / Status / Metode</strong>,
              dropdown <strong>Semua Status</strong>, dan pemilih <strong>Tanggal</strong> di atas tabel untuk menemukan
              catatan presensi Anda dengan cepat.
            </li>
            <li>
              Tabel menampilkan kolom Tanggal, Jam Masuk, Jam Pulang, Status, Jarak (meter), serta <strong>Metode</strong>{' '}
              (mis. <code>GPS+QR+Wajah</code> atau <code>GPS+Wajah (Tanpa Barcode)</code>).
            </li>
            <li>
              Buka menu <strong>Kartu QR Saya</strong> untuk menampilkan QR Code <code>STAR:NISN</code> atau menyimpannya ke
              galeri ponsel.
            </li>
          </ol>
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
              <strong>Kirim Pengajuan</strong>. Status persetujuan Wali Kelas/WKS tampil langsung di daftar pengajuan dan
              menu <strong>Laporan</strong>.
            </li>
          </ol>
        </div>
      )}

      {/* ==================== ORTU CHAPTERS ==================== */}
      {chapter === 'ortu_riwayat' && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-4 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            Filter Riwayat Kehadiran Ananda &amp; Log Notifikasi WhatsApp
          </h3>
          <ol className="list-decimal pl-5 space-y-2">
            <li>
              Di menu <strong>Riwayat Kehadiran Anak</strong>, Anda dapat menyaring catatan masuk &amp; pulang ananda
              menggunakan kotak <strong>Cari Tanggal / Status / Metode</strong>, filter <strong>Status</strong>, dan
              filter <strong>Tanggal</strong>.
            </li>
            <li>
              Buka menu <strong>Notifikasi WA Sekolah</strong> untuk meninjau riwayat pemberitahuan WhatsApp otomatis yang
              dikirim sekolah (jam tiba, keterlambatan, izin/alpa, maupun rekap bulanan).
            </li>
          </ol>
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
              Klik <strong>Export PDF</strong> untuk mengunduh laporan resmi sekolah lengkap dengan barcode pengesahan, atau{' '}
              <strong>Export Excel (.xlsx)</strong> untuk arsip keluarga.
            </li>
          </ol>
        </div>
      )}
    </div>
  );
};
