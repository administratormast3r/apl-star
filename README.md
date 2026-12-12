# STAR — School of Tarakanita Attendance Record (v1.2.9)

> **"Kedisiplinan yang Terdata dengan Presisi"** — Sistem Presensi Siswa berbasis Progressive Web App (PWA) & Native Android APK dengan Database Terpusat Lintas Perangkat, Sinkronisasi 13-Sheet Google Spreadsheet Real-Time, GPS Geofencing, QR Code, Biometrik Fingerprint/WebAuthn, Tanda Tangan Digital Barcode/Gambar, Push Notification Orang Tua, dan Notifikasi WhatsApp Fonnte.

---

## 1. Alamat Akses & Arsitektur Database Terpusat

STAR mendukung akses multi-perangkat secara bersamaan dengan konfigurasi database yang tersimpan terpusat di server lokal:

| Lingkungan | URL Akses | Port Default |
|---|---|---|
| **Publik Sekolah (Subpath `/star/`)** | `http://tarakanita.ddns.net/star/` | `7410` (di balik Reverse Proxy) |
| **Server Lokal / LAN Sekolah** | `http://localhost:7410/` atau `http://<IP-Server>:7410/star/` | `7410` |
| **Preview Cloud** | URL preview cloud | `3000` (otomatis via env cloud) |

### Pembaruan Utama v1.2.9:
- **Registrasi & Pembaruan Fingerprint Mandiri Lewat HP Siswa:** Siswa dapat mendaftarkan maupun mengganti/daftar ulang sidik jari (`Fingerprint_ID` & `Fingerprint_Template_JSON`) langsung melalui HP masing-masing dari panel **Fingerprint Attendance** di Dashboard.
- **Ubah Nomor WhatsApp Orang Tua Mandiri:** Akun **Siswa** dan **Orang Tua (`Ortu`)** dapat memperbarui `No. WhatsApp Orang Tua` secara mandiri lewat menu **Profil** maupun modal **Profil Saya**, langsung tersimpan ke data Siswa (`No_HP_Ortu`) dan akun terkait (`Users`, `Users_Siswa`, `Users_Ortu`) serta tersinkron ke Google Sheets.
- **Tanda Tangan Digital Barcode / Upload Gambar TTD & Laporan Kondisional:** Setiap **Guru, Wali Kelas, Kepala Sekolah, dan WKS** memiliki pembuat TTD QR Barcode maupun unggah gambar TTD beserta pratinjau langsung. Saat mencetak laporan PDF untuk **Semua Kelas / Seluruh Sekolah**, kolom TTD Wali Kelas disembunyikan; saat mencetak **per satu kelas**, TTD Wali Kelas kelas tersebut tampil otomatis.
- **Tampilan Ringkas & Produktif:** Panel **Grafik Kehadiran Mingguan** di Dashboard Admin/Pimpinan/Guru mendukung fitur *minimize* dan kini **ter-minimize secara default**; tabel referensi jabatan di halaman **Data Guru** juga dapat di-minimize.
- **Login Cepat Admin (Impersonasi) & Pengaturan Database Tersembunyi:** Admin dapat masuk (*login*) langsung ke akun pengguna lain lewat tombol **Login** pada tabel akun. Di layar Login, tersedia modal **Pengaturan Database Tersembunyi** (akses lewat **5x ketuk** teks status/footer atau `Ctrl/Cmd + Shift + D` + verifikasi Passcode Admin).
- **Database Terpusat, Pull Saat Login & Status Online 1 Menit:** Konektivitas ke Google Spreadsheet dipantau setiap **1 menit** melalui endpoint cepat `ping` (`Code.gs v1.2.9`) dan disiarkan real-time melalui SSE (`/api/system/events`). Setiap perubahan di seluruh fitur langsung dikirim (*push*) ke database & Google Sheets.

---

## 2. Instalasi & Menjalankan di Server Lokal (Port 7410)

### Prasyarat
- **Node.js 22 / 24** dan **npm**
- Variabel lingkungan di `.env` (salin dari `.env.example`):
  ```env
  PORT=7410
  APP_BASE_PATH=/star
  ADMIN_PASSCODE=123456
  APPS_SCRIPT_URL=https://script.google.com/macros/s/.../exec
  SPREADSHEET_URL=https://docs.google.com/spreadsheets/d/.../edit
  FONNTE_TOKEN=
  JWT_SECRET=
  ```

### Menjalankan Server
```bash
# 1. Pasang dependensi
npm install

# 2. Mode Production (disarankan untuk http://tarakanita.ddns.net/star/)
npm run build
npm run start:local

# Atau Mode Development (port 7410)
npm run dev:local
```

---

## 3. Konfigurasi Reverse Proxy `http://tarakanita.ddns.net/star/`

Agar `http://tarakanita.ddns.net/star/` mengarah mulus ke aplikasi STAR yang berjalan pada port **7410**, gunakan salah satu konfigurasi berikut:

### Nginx
```nginx
server {
    listen 80;
    server_name tarakanita.ddns.net;

    location = /star {
        return 301 /star/;
    }

    location /star/ {
        proxy_pass http://127.0.0.1:7410/star/;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        # Mendukung Server-Sent Events (SSE) status database & notifikasi real-time
        proxy_buffering off;
        proxy_cache off;
    }
}
```

### Apache HTTP Server (`mod_proxy`)
```apache
ProxyPreserveHost On
RedirectMatch 301 ^/star$ /star/
ProxyPass /star/ http://127.0.0.1:7410/star/
ProxyPassReverse /star/ http://127.0.0.1:7410/star/
```

> **Tip Keamanan & Biometrik:** Jika ingin sensor WebAuthn (`FaceID`/`TouchID`) berjalan di domain publik, aktifkan SSL/HTTPS (Let's Encrypt / Cloudflare Tunnel). Saat berjalan pada HTTP LAN/DDNS biasa, registrasi dan presensi sidik jari dari HP siswa tetap berjalan mulus melalui **Mode Sensor Sekolah**, **USB Fingerprint Reader**, dan **Scan QR Barcode** menggunakan zona waktu **WIB (`Asia/Jakarta`)**.

---

## 4. Panduan Lengkap Seluruh Role (7 Peran RBAC)

Semua peran mengakses portal yang sama di **`http://tarakanita.ddns.net/star/`** (atau via PWA / Android APK), langsung terhubung ke database server tanpa setup ulang:

1. **Admin / Operator TU**
   - Kelola master **Data Siswa** (import Excel dengan preservasi angka `0` di depan NISN, registrasi/reset `Fingerprint_ID`), **Data Guru** (banner referensi jabatan dapat di-minimize + atur TTD Barcode/Gambar setiap guru), dan **Data Kelas**.
   - **Generate Massal Akun** idempoten (memisahkan akun Siswa di `Users_Siswa`, Orang Tua di `Users_Ortu`, dan Guru di `Users_Guru`, password awal = username) serta tombol **Login** cepat khusus Admin untuk masuk ke akun tertentu tanpa mengetik ulang sandi.
   - Atur titik GPS geofencing (default SMA Tarakanita Citra Raya: radius `100m`, batas terlambat `06:55`, pulang `14:35`), Logo/Banner, TTD Digital **Kepala Sekolah & WKS** (Barcode QR atau Upload Gambar TTD + Pratinjau), hak akses 7 role, Sinkronisasi 13-Sheet (`Code.gs v1.2.9` + status **Online/Offline 1 menit**), **Bersihkan Log Aktivitas**, WhatsApp Fonnte, Backup/Restore, Muat Data Percobaan, dan Reset Data.
   - Pantau **Grafik Kehadiran Mingguan** (bisa di-*minimize*, default *minimize*) serta cetak Laporan PDF/Excel (saat memilih *Semua Kelas* kolom TTD Wali Kelas otomatis disembunyikan; saat memilih satu kelas, TTD Wali Kelas tampil otomatis).
2. **Kepala Sekolah (`Kepsek`)**
   - Pantau dashboard eksekutif, **Grafik Kehadiran Mingguan** (dapat dibuka/*minimize*), grafik kehadiran per tingkat (`X`, `XI`, `XII`), status sinkronisasi real-time, serta daftar siswa bermasalah + alasan keterlambatan.
   - Atur **Tanda Tangan Digital Laporan** (Barcode QR / Upload Gambar TTD + Pratinjau) langsung lewat menu **Profil Saya**.
   - Setujui/tolak pengajuan izin Guru & Staf (langsung tersinkron ke database & Sheets), edit koreksi presensi, dan unduh Laporan PDF resmi (TTD Kepsek & WKS tampil selalu; TTD Wali Kelas muncul khusus pada cetak per satu kelas).
3. **Wakil Kepala Sekolah (`WKS`)**
   - Operasikan **Scan Barcode & Fingerprint** petugas gerbang (QR Kamera, USB Reader, WebAuthn/Sensor Sekolah dengan waktu WIB), pantau **Grafik Kehadiran Mingguan** (*minimize* default), pantau daftar siswa terlambat secara langsung, kirim teguran WA ke orang tua, catat pelanggaran, cetak **Surat Panggilan Orang Tua (PDF)**, serta setujui izin panjang (`> 3 hari`).
   - Atur **Tanda Tangan Digital Laporan** (Barcode QR / Upload Gambar TTD + Pratinjau) di menu **Profil Saya** dan cetak laporan sesuai cakupan kelas.
4. **Wali Kelas (`Walas`)**
   - Pantau kehadiran khusus kelas perwalian dan **Grafik Kehadiran Mingguan** (*minimize* default), lakukan **Scan Gerbang**, input **Absen Manual** maupun **Edit Kehadiran** (langsung tersinkron), setujui izin/sakit kelas, kirim rekap harian/bulanan ke WhatsApp orang tua (via Fonnte Gateway atau Antrean WA Pribadi).
   - Atur **Tanda Tangan Digital Wali Kelas** (Barcode QR / Upload Gambar TTD + Pratinjau) di menu **Profil Saya** agar tampil saat mencetak Laporan PDF kelas perwalian.
5. **Guru Mata Pelajaran (`Guru_Mapel`)**
   - Bantu piket **Scan Barcode & Fingerprint** gerbang, lakukan **Presensi Per Mata Pelajaran** cepat via Scan QR Kartu Siswa atau tombol cepat `H/T/I/S`, pantau **Grafik Kehadiran Mingguan** (*minimize* default), tabel kehadiran mapel, serta atur TTD digital di **Profil Saya**.
6. **Siswa (`Siswa`)**
   - **Registrasi & Presensi Fingerprint dari HP Sendiri:** Siswa dapat mendaftarkan maupun mengganti/daftar ulang sidik jari langsung dari HP masing-masing pada panel **Fingerprint Attendance** (waktu WIB, verifikasi GPS radius 100m, WebAuthn HTTPS maupun Mode Sensor Sekolah HTTP LAN) atau tunjukkan **Barcode Presensi** (`STAR:<NISN>`) ke petugas.
   - **Ubah Nomor WhatsApp Orang Tua:** Siswa dapat mengubah `No. WhatsApp Orang Tua` di tab **Profil** atau modal **Profil Saya** dan langsung tersinkron ke database & Google Sheets.
   - Isi alasan keterlambatan, ajukan izin/sakit dengan durasi hari, dan pantau grafik kehadiran bulanan serta laporan pribadi.
7. **Orang Tua / Wali (`Ortu`)**
   - Login memakai akun `ortu_<NISN>` tanpa perlu setting database untuk memantau status kehadiran putra-putri secara real-time, aktifkan notifikasi PWA/Web Push & SSE di HP, tinjau alasan keterlambatan serta log WhatsApp dari sekolah.
   - **Ubah Nomor WhatsApp Orang Tua:** Perbarui langsung `No. WhatsApp Orang Tua` dari tab **Profil** atau modal **Profil Saya** agar notifikasi sekolah selalu terkirim ke nomor aktif (langsung tersimpan ke database & Sheets).
   - Unduh laporan PDF / Excel ananda lengkap dengan TTD Kepala Sekolah, WKS, dan Wali Kelas.

---

## 5. Integrasi Google Apps Script (`Code.gs v1.2.9`)

File skrip resmi tersedia di `docs/google-apps-script/Code.gs` (dan dapat disalin langsung dari menu **Database & Fonnte** atau **Buku Panduan** untuk role Admin):
1. Buka Google Spreadsheet sekolah -> **Extensions -> Apps Script**.
2. Tempel seluruh isi `docs/google-apps-script/Code.gs` (**v1.2.9** — mendukung pelacakan versi terpasang, fungsi `cekVersiUpdate()` / `action=update` untuk pembaruan header 13-Sheet tanpa menghapus data, kolom TTD digital `Guru` & `Setting_Sekolah`, fast-path `ping/version`, dan pembersihan sheet `Log_Aktivitas`).
3. Jalankan fungsi `setupSheets()` atau `cekVersiUpdate()` untuk membentuk/memperbarui **13 Sheet** dengan format teks polos (`@`) pada kolom ID, NISN, NIP, No_HP, dan Jam.
4. **Deploy -> New deployment** (atau **Manage deployments -> Edit -> New version**) -> **Web app** (*Execute as: Me*, *Who has access: Anyone*).
5. Opsional: Tambahkan Trigger harian pukul `08:00 - 09:00` pada fungsi `cekAlpaOtomatis` untuk pengecekan Alpa otomatis.

---

## 6. Otomatisasi Build Android APK (GitHub Actions)

Workflow `.github/workflows/build-apk.yml` otomatis mengompilasi aplikasi web dan membungkusnya menjadi APK Android via Capacitor (`Node.js 24`, `Java 21 Temurin`, `Android SDK`):
- Setiap `git push` otomatis memicu build APK dan mengunggah hasilnya di tab **Actions -> Artifacts: `STAR-Attendance-APK`** (`STAR-Attendance-v1.2.9.apk`).
- Push tag versi (misal `git tag v1.2.9 && git push origin v1.2.9`) otomatis membuat GitHub Release dengan file `.apk` siap pasang.
