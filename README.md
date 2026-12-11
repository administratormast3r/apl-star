# STAR — School of Tarakanita Attendance Record (v1.2.7)

> **"Kedisiplinan yang Terdata dengan Presisi"** — Sistem Presensi Siswa berbasis Progressive Web App (PWA) & Native Android APK dengan GPS Geofencing, QR Code, Biometrik Fingerprint/WebAuthn, Push Notification Orang Tua, Notifikasi WhatsApp Fonnte, dan Sinkronisasi 13-Sheet Google Spreadsheet.

---

## 1. Alamat Akses & Arsitektur Server

STAR mendukung dua mode akses secara bersamaan tanpa konfigurasi terpisah:

| Lingkungan | URL Akses | Port Default |
|---|---|---|
| **Publik Sekolah (Subpath `/star/`)** | `http://tarakanita.ddns.net/star/` | `7410` (di balik Reverse Proxy) |
| **Server Lokal / LAN Sekolah** | `http://localhost:7410/` atau `http://<IP-Server>:7410/star/` | `7410` |
| **Preview Cloud** | URL preview cloud | `3000` (otomatis via env cloud) |

> **Catatan:** Server Express otomatis mendeteksi dan melayani prefix `/star/` maupun root `/`, serta mengatur atribut cookie sesi (`SameSite=Lax` untuk akses HTTP lokal/DDNS dan `SameSite=None; Secure; Partitioned` untuk akses HTTPS/iframe).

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
        # Mendukung Server-Sent Events (SSE) notifikasi real-time Orang Tua & Siswa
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

> **Tip Keamanan & Biometrik:** Jika ingin fitur sensor WebAuthn (`FaceID`/`TouchID`) dan GPS akurasi tinggi berjalan di seluruh browser HP melalui domain publik, aktifkan SSL/HTTPS (misal Let's Encrypt / Cloudflare Tunnel) di depan `tarakanita.ddns.net`. Untuk HTTP LAN/DDNS biasa, presensi tetap berjalan lancar menggunakan USB Fingerprint Reader, Mode Sensor Sekolah, dan Scan QR Barcode Petugas.

---

## 4. Panduan Singkat Seluruh Role (7 Peran RBAC)

Semua peran mengakses portal yang sama di **`http://tarakanita.ddns.net/star/`** (atau melalui aplikasi PWA / Android APK):

1. **Admin / Operator TU**
   - Kelola master **Data Siswa** (import Excel dengan preservasi angka `0` di depan NISN, registrasi `Fingerprint_ID`), **Data Guru**, dan **Data Kelas**.
   - **Generate Massal Akun** idempoten (memisahkan akun Siswa di `Users_Siswa`, Orang Tua di `Users_Ortu`, dan Guru di `Users_Guru`, password awal = username).
   - Atur titik GPS geofencing (default SMA Tarakanita Citra Raya: radius `100m`, batas terlambat `06:55`, pulang `14:35`), Logo/Banner, 3 Pejabat TTD Barcode, hak akses 7 role, Sinkronisasi 13-Sheet (`Code.gs v1.2.7`), WhatsApp Fonnte, Backup/Restore, Muat Data Percobaan, dan Reset Data.
2. **Kepala Sekolah (`Kepsek`)**
   - Pantau dashboard eksekutif, grafik kehadiran mingguan & per tingkat (`X`, `XI`, `XII`), daftar siswa bermasalah + alasan keterlambatan.
   - Setujui/tolak pengajuan izin Guru & Staf, edit koreksi presensi, dan unduh Laporan PDF resmi ber-3 TTD Barcode.
3. **Wakil Kepala Sekolah (`WKS`)**
   - Operasikan **Scan Barcode & Fingerprint** petugas gerbang, pantau daftar siswa terlambat secara langsung, kirim teguran WA ke orang tua, catat pelanggaran, cetak **Surat Panggilan Orang Tua (PDF)**, serta setujui izin panjang (`> 3 hari`).
4. **Wali Kelas (`Walas`)**
   - Pantau kehadiran khusus kelas perwalian, lakukan **Scan Gerbang**, input **Absen Manual** maupun **Edit Kehadiran**, setujui izin/sakit kelas, dan kirim rekap harian/bulanan ke WhatsApp orang tua (via Gateway Fonnte Server atau Peluncur Antrean WA Pribadi).
5. **Guru Mata Pelajaran (`Guru_Mapel`)**
   - Bantu piket **Scan Barcode & Fingerprint** gerbang, lakukan **Presensi Per Mata Pelajaran** cepat via Scan QR Kartu Siswa atau tombol cepat `H/T/I/S`, serta pantau tabel dan laporan kehadiran mapel.
6. **Siswa (`Siswa`)**
   - Lakukan presensi **Masuk & Pulang** dari Dashboard menggunakan panel **Fingerprint Attendance** (verifikasi GPS radius 100m + sensor sidik jari) atau tunjukkan **Barcode Presensi** ke petugas, isi alasan keterlambatan, ajukan izin/sakit lengkap dengan durasi hari, dan pantau grafik bulanan serta notifikasi real-time.
7. **Orang Tua / Wali (`Ortu`)**
   - Login memakai akun `ortu_<NISN>` untuk memantau status kehadiran putra-putri secara real-time, aktifkan notifikasi PWA/Web Push & SSE di HP, tinjau alasan keterlambatan serta log WhatsApp dari sekolah, dan unduh laporan PDF/Excel ananda.

---

## 5. Integrasi Google Apps Script (`Code.gs v1.2.7`)

File skrip resmi tersedia di `docs/google-apps-script/Code.gs` (dan dapat disalin langsung dari menu **Database & Fonnte** atau **Buku Panduan** untuk role Admin):
1. Buka Google Spreadsheet sekolah -> **Extensions -> Apps Script**.
2. Tempel seluruh isi `docs/google-apps-script/Code.gs` (**v1.2.7**).
3. Jalankan fungsi `setupSheets()` sekali untuk membentuk **13 Sheet** dengan format teks polos (`@`) pada kolom ID, NISN, NIP, No_HP, dan Jam.
4. **Deploy -> New deployment -> Web app** (*Execute as: Me*, *Who has access: Anyone*).
5. Opsional: Tambahkan Trigger harian pukul `08:00 - 09:00` pada fungsi `cekAlpaOtomatis` untuk pengecekan Alpa otomatis.

---

## 6. Otomatisasi Build Android APK (GitHub Actions)

Workflow `.github/workflows/build-apk.yml` otomatis mengompilasi aplikasi web dan membungkusnya menjadi APK Android via Capacitor (`Node.js 24`, `Java 21 Temurin`, `Android SDK`):
- Setiap `git push` otomatis memicu build APK dan mengunggah hasilnya di tab **Actions -> Artifacts: `STAR-Attendance-APK`**.
- Push tag versi (misal `git tag v1.2.7 && git push origin v1.2.7`) otomatis membuat GitHub Release dengan file `.apk` siap pasang.
