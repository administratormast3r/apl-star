# STAR — School of Tarakanita Attendance Record (v1.3.0)

> **"Kedisiplinan yang Terdata dengan Presisi"** — Sistem Presensi Siswa berbasis Progressive Web App (PWA) & Native Android APK dengan Database Terpisah Per Tahun Ajaran & Semester (`Gasal` / `Genap`), Akun Admin Lintas Tahun Ajaran, Sinkronisasi 13-Sheet Terpisah Google Spreadsheet Real-Time, GPS Geofencing, QR Code, Biometrik Fingerprint/WebAuthn, Tanda Tangan Digital Barcode/Gambar, Push Notification Orang Tua, dan Notifikasi WhatsApp Fonnte.

---

## 1. Alamat Akses & Arsitektur Database Terpusat (Port 7410)

STAR berjalan pada port **`7410`** baik untuk akses **server lokal (LAN)** maupun **IP Publik / DDNS** (diikat ke `0.0.0.0:7410`):

| Lingkungan | URL Akses | Port Default |
|---|---|---|
| **IP Publik / DDNS Sekolah** | `http://<IP-Publik>:7410/star/` atau `http://tarakanita.ddns.net:7410/star/` | `7410` |
| **Server Lokal / LAN Sekolah** | `http://localhost:7410/star/` atau `http://<IP-Lokal>:7410/star/` | `7410` |
| **Preview Cloud** | URL preview cloud | `3000` (otomatis via env cloud) |

### Pembaruan Utama v1.3.0:
- **Database & 13-Sheet Terpisah Per Tahun Ajaran & Semester (`Gasal` / `Genap`):** Setiap periode memiliki berkas database lokal tersendiri (`.data/star-db-<TA>-<sem>.json`) sekaligus **13 tab sheet terpisah** di Google Spreadsheet (`Users_<TA>_<Sem>`, `Siswa_<TA>_<Sem>`, `Presensi_<TA>_<Sem>`, dst.). Admin dapat membuat atau berpindah Tahun Ajaran & Semester kapan saja lewat **Pengaturan &rarr; Database &amp; Fonnte**.
- **Akun Admin Tetap Aktif di Setiap Tahun Ajaran:** Seluruh akun berperan `Admin` disimpan terpusat di registri bersama (`.data/star-admins.json`) dan otomatis dipertahankan serta disinkronkan di setiap Tahun Ajaran &amp; Semester (termasuk saat membuat tahun ajaran baru kosong maupun reset data).
- **Port Lokal & IP Publik `7410`:** Server lokal dan akses IP Publik/DDNS menggunakan port default `7410` (`http://<IP-Publik>:7410/star/`).
- **Fitur Lengkap v1.2.9 Tetap Tersedia:** Registrasi Fingerprint mandiri via HP, edit No. WA Ortu mandiri, TTD digital Barcode/Gambar laporan kondisional, Login Cepat Admin, Pengaturan Database Tersembunyi (`5x ketuk` / `Ctrl+Shift+D`), serta status Online/Offline tiap 1 menit.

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

# 2. Mode Production (lokal & IP Publik port 7410: http://<IP-Publik>:7410/star/ atau http://tarakanita.ddns.net:7410/star/)
npm run build
npm run start:local

# Atau Mode Development (port 7410)
npm run dev:local
```

---

## 3. Akses Port 7410 (Langsung & Reverse Proxy)

STAR mendengar langsung di `0.0.0.0:7410`, sehingga akses langsung lewat **`http://<IP-Publik>:7410/star/`** maupun **`http://<IP-Lokal>:7410/star/`** langsung aktif (pastikan port **7410/TCP** diteruskan / *port-forwarding* pada router/firewall sekolah). Jika tetap memakai Reverse Proxy di port `80` maupun `7410`:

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

> **Tip Keamanan & Biometrik:** Jika ingin sensor WebAuthn (`FaceID`/`TouchID`) berjalan di domain publik, aktifkan SSL/HTTPS (Let's Encrypt / Cloudflare Tunnel). Saat berjalan pada HTTP LAN/IP Publik port `7410`, registrasi dan presensi sidik jari dari HP siswa tetap berjalan mulus melalui **Mode Sensor Sekolah**, **USB Fingerprint Reader**, dan **Scan QR Barcode** menggunakan zona waktu **WIB (`Asia/Jakarta`)**.

---

## 4. Panduan Lengkap Seluruh Role (7 Peran RBAC)

Semua peran mengakses portal yang sama di **`http://<IP-Publik>:7410/star/`** / **`http://tarakanita.ddns.net:7410/star/`** (atau via PWA / Android APK), langsung terhubung ke database tahun ajaran & semester yang aktif:

1. **Admin / Operator TU**
   - Kelola master **Data Siswa** (import Excel dengan preservasi angka `0` di depan NISN, registrasi/reset `Fingerprint_ID`), **Data Guru** (banner referensi jabatan dapat di-minimize + atur TTD Barcode/Gambar setiap guru), dan **Data Kelas**.
   - **Generate Massal Akun** idempoten (memisahkan akun Siswa di `Users_Siswa`, Orang Tua di `Users_Ortu`, dan Guru di `Users_Guru`, password awal = username) serta tombol **Login** cepat khusus Admin untuk masuk ke akun tertentu tanpa mengetik ulang sandi.
   - Atur titik GPS geofencing (default SMA Tarakanita Citra Raya: radius `100m`, batas terlambat `06:55`, pulang `14:35`), Logo/Banner, TTD Digital **Kepala Sekolah & WKS** (Barcode QR atau Upload Gambar TTD + Pratinjau), hak akses 7 role, Manajemen **Tahun Ajaran & Semester Terpisah**, Sinkronisasi 13-Sheet (`Code.gs v1.3.0` + status **Online/Offline 1 menit**), **Bersihkan Log Aktivitas**, WhatsApp Fonnte, Backup/Restore, Muat Data Percobaan, dan Reset Data.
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

## 5. Integrasi Google Apps Script (`Code.gs v1.3.0`)

File skrip resmi tersedia di `docs/google-apps-script/Code.gs` (dan dapat disalin langsung dari menu **Database & Fonnte** atau **Buku Panduan** untuk role Admin):
1. Buka Google Spreadsheet sekolah -> **Extensions -> Apps Script**.
2. Tempel seluruh isi `docs/google-apps-script/Code.gs` (**v1.3.0** — mendukung pemisahan 13 tab sheet otomatis per Tahun Ajaran & Semester `*_<TA>_<Sem>`, kolom `Tahun_Ajaran` & `Semester` di `Setting_Sekolah`, pelestarian Admin lintas tahun, serta port `7410`).
3. Jalankan fungsi `setupSheets()` atau `cekVersiUpdate()` untuk membentuk/memperbarui **13 Sheet** dengan format teks polos (`@`) pada kolom ID, NISN, NIP, No_HP, dan Jam.
4. **Deploy -> New deployment** (atau **Manage deployments -> Edit -> New version**) -> **Web app** (*Execute as: Me*, *Who has access: Anyone*).
5. Opsional: Tambahkan Trigger harian pukul `08:00 - 09:00` pada fungsi `cekAlpaOtomatis` untuk pengecekan Alpa otomatis.

---

## 6. Otomatisasi Build Android APK (GitHub Actions)

Workflow `.github/workflows/build-apk.yml` otomatis mengompilasi aplikasi web dan membungkusnya menjadi APK Android via Capacitor (`Node.js 24`, `Java 21 Temurin`, `Android SDK`):
- Setiap `git push` otomatis memicu build APK dan mengunggah hasilnya di tab **Actions -> Artifacts: `STAR-Attendance-APK`** (`STAR-Attendance-v1.3.0.apk`).
- Push tag versi (misal `git tag v1.3.0 && git push origin v1.3.0`) otomatis membuat GitHub Release dengan file `.apk` siap pasang.
