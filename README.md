# STAR — School of Tarakanita Attendance Record (v1.2.8)

> **"Kedisiplinan yang Terdata dengan Presisi"** — Sistem Presensi Siswa berbasis Progressive Web App (PWA) & Native Android APK dengan Database Terpusat Lintas Perangkat, Sinkronisasi 13-Sheet Google Spreadsheet Real-Time, GPS Geofencing, QR Code, Biometrik Fingerprint/WebAuthn, Push Notification Orang Tua, dan Notifikasi WhatsApp Fonnte.

---

## 1. Alamat Akses & Arsitektur Database Terpusat

STAR mendukung akses multi-perangkat secara bersamaan dengan konfigurasi database yang tersimpan terpusat di server lokal:

| Lingkungan | URL Akses | Port Default |
|---|---|---|
| **Publik Sekolah (Subpath `/star/`)** | `http://tarakanita.ddns.net/star/` | `7410` (di balik Reverse Proxy) |
| **Server Lokal / LAN Sekolah** | `http://localhost:7410/` atau `http://<IP-Server>:7410/star/` | `7410` |
| **Preview Cloud** | URL preview cloud | `3000` (otomatis via env cloud) |

### Keunggulan Sinkronisasi v1.2.8:
- **Database Terpusat Lintas Perangkat:** Begitu server lokal terhubung ke Google Spreadsheet & Apps Script, komputer maupun HP lain yang membuka `http://tarakanita.ddns.net/star/` (atau LAN port `7410`) **langsung terhubung ke database yang sama** tanpa perlu mengisi ulang link Spreadsheet maupun Apps Script.
- **Tarik Data Otomatis Saat Login & Kirim Data Seketika:** Saat pengguna login, server menarik data terbaru dari Google Spreadsheet. Setiap perubahan di seluruh fitur langsung dikirim (*push*) ke database secara cepat.
- **Status Online/Offline Real-Time (Setiap 1 Menit):** Konektivitas ke Google Spreadsheet dipantau setiap **1 menit** melalui endpoint cepat `ping` (`Code.gs v1.2.8`) dan disiarkan real-time melalui SSE (`/api/system/events`) ke side menu, header atas, dan halaman Database.
- **Branding Yayasan Tarakanita & Notifikasi 5 Detik:** Logo, ikon dashboard, login, splash screen, favicon, dan ikon PWA memakai lambang resmi Yayasan Tarakanita. Seluruh notifikasi sukses/gagal otomatis tertutup dalam **5 detik**.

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

> **Tip Keamanan & Biometrik:** Jika ingin sensor WebAuthn (`FaceID`/`TouchID`) berjalan di domain publik, aktifkan SSL/HTTPS (Let's Encrypt / Cloudflare Tunnel). Saat berjalan pada HTTP LAN/DDNS biasa, presensi sidik jari tetap berjalan mulus melalui **Mode Sensor Sekolah**, **USB Fingerprint Reader**, dan **Scan QR Barcode** menggunakan zona waktu **WIB (`Asia/Jakarta`)**.

---

## 4. Panduan Singkat Seluruh Role (7 Peran RBAC)

Semua peran mengakses portal yang sama di **`http://tarakanita.ddns.net/star/`** (atau via PWA / Android APK), langsung terhubung ke database server tanpa setup ulang:

1. **Admin / Operator TU**
   - Kelola master **Data Siswa** (import Excel dengan preservasi angka `0` di depan NISN, registrasi `Fingerprint_ID`), **Data Guru**, dan **Data Kelas**.
   - **Generate Massal Akun** idempoten (memisahkan akun Siswa di `Users_Siswa`, Orang Tua di `Users_Ortu`, dan Guru di `Users_Guru`, password awal = username).
   - Atur titik GPS geofencing (default SMA Tarakanita Citra Raya: radius `100m`, batas terlambat `06:55`, pulang `14:35`), Logo/Banner, 3 Pejabat TTD Barcode (**Kepala Sekolah, WKS, Wali Kelas**), hak akses 7 role, Sinkronisasi 13-Sheet (`Code.gs v1.2.8` + status **Online/Offline 1 menit**), **Bersihkan Log Aktivitas**, WhatsApp Fonnte, Backup/Restore, Muat Data Percobaan, dan Reset Data.
2. **Kepala Sekolah (`Kepsek`)**
   - Pantau dashboard eksekutif, grafik kehadiran mingguan & per tingkat (`X`, `XI`, `XII`), status sinkronisasi real-time, serta daftar siswa bermasalah + alasan keterlambatan.
   - Setujui/tolak pengajuan izin Guru & Staf (langsung tersinkron ke Sheets), edit koreksi presensi, dan unduh Laporan PDF resmi lengkap dengan **3 kolom TTD Barcode (Kepala Sekolah, WKS, Wali Kelas)**.
3. **Wakil Kepala Sekolah (`WKS`)**
   - Operasikan **Scan Barcode & Fingerprint** petugas gerbang (QR Kamera, USB Reader, WebAuthn/Sensor Sekolah dengan waktu WIB), pantau daftar siswa terlambat secara langsung, kirim teguran WA ke orang tua, catat pelanggaran, cetak **Surat Panggilan Orang Tua (PDF)**, serta setujui izin panjang (`> 3 hari`).
4. **Wali Kelas (`Walas`)**
   - Pantau kehadiran khusus kelas perwalian, lakukan **Scan Gerbang**, input **Absen Manual** maupun **Edit Kehadiran** (langsung tersinkron), setujui izin/sakit kelas, kirim rekap harian/bulanan ke WhatsApp orang tua (via Fonnte Gateway atau Antrean WA Pribadi), dan ekspor Laporan **3 TTD Barcode**.
5. **Guru Mata Pelajaran (`Guru_Mapel`)**
   - Bantu piket **Scan Barcode & Fingerprint** gerbang, lakukan **Presensi Per Mata Pelajaran** cepat via Scan QR Kartu Siswa atau tombol cepat `H/T/I/S`, serta pantau tabel dan laporan kehadiran mapel.
6. **Siswa (`Siswa`)**
   - Lakukan presensi **Masuk & Pulang** dari Dashboard menggunakan panel **Fingerprint Attendance** (waktu WIB, verifikasi GPS radius 100m, WebAuthn HTTPS maupun Mode Sensor Sekolah HTTP LAN) atau tunjukkan **Barcode Presensi** (`STAR:<NISN>`) ke petugas, isi alasan keterlambatan, ajukan izin/sakit dengan durasi hari, dan pantau grafik bulanan serta notifikasi real-time.
7. **Orang Tua / Wali (`Ortu`)**
   - Login memakai akun `ortu_<NISN>` tanpa perlu setting database untuk memantau status kehadiran putra-putri secara real-time, aktifkan notifikasi PWA/Web Push & SSE di HP, tinjau alasan keterlambatan serta log WhatsApp dari sekolah, dan unduh laporan PDF 3 TTD Barcode / Excel ananda.

---

## 5. Integrasi Google Apps Script (`Code.gs v1.2.8`)

File skrip resmi tersedia di `docs/google-apps-script/Code.gs` (dan dapat disalin langsung dari menu **Database & Fonnte** atau **Buku Panduan** untuk role Admin):
1. Buka Google Spreadsheet sekolah -> **Extensions -> Apps Script**.
2. Tempel seluruh isi `docs/google-apps-script/Code.gs` (**v1.2.8** — mendukung fast-path `ping/version`, single-sheet ensuring cepat, dan pembersihan sheet `Log_Aktivitas`).
3. Jalankan fungsi `setupSheets()` sekali untuk membentuk **13 Sheet** dengan format teks polos (`@`) pada kolom ID, NISN, NIP, No_HP, dan Jam.
4. **Deploy -> New deployment** (atau **Manage deployments -> Edit -> New version**) -> **Web app** (*Execute as: Me*, *Who has access: Anyone*).
5. Opsional: Tambahkan Trigger harian pukul `08:00 - 09:00` pada fungsi `cekAlpaOtomatis` untuk pengecekan Alpa otomatis.

---

## 6. Otomatisasi Build Android APK (GitHub Actions)

Workflow `.github/workflows/build-apk.yml` otomatis mengompilasi aplikasi web dan membungkusnya menjadi APK Android via Capacitor (`Node.js 24`, `Java 21 Temurin`, `Android SDK`):
- Setiap `git push` otomatis memicu build APK dan mengunggah hasilnya di tab **Actions -> Artifacts: `STAR-Attendance-APK`** (`STAR-Attendance-v1.2.8.apk`).
- Push tag versi (misal `git tag v1.2.8 && git push origin v1.2.8`) otomatis membuat GitHub Release dengan file `.apk` siap pasang.
