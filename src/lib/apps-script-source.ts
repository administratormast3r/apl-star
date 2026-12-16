export const FULL_GOOGLE_APPS_SCRIPT = `/**
 * STAR - School of Tarakanita Attendance Record
 * Google Apps Script REST API & 08:00 Alpa Auto-Trigger
 * Versi 1.3.0 - 2026 | Developer: Antonius Seno Pratomo
 *
 * =========================================================================
 * CATATAN PERUBAHAN (VERSION HISTORY)
 * =========================================================================
 * [Versi 1.3.0 - 2026] (Database Terpisah Per Tahun Ajaran & Semester, Admin Lintas Tahun, Port 7410)
 * - Memisahkan 13 tab sheet Google Spreadsheet per Tahun Ajaran & Semester (misal: Siswa_2025-2026_Gasal)
 *   berdasarkan parameter periodKey pada doGet() dan doPost().
 * - Menambahkan kolom 'Tahun_Ajaran' & 'Semester' pada Setting_Sekolah.
 * - Menyimpan periodKey aktif di PropertiesService (STAR_ACTIVE_PERIOD_KEY) untuk trigger cekAlpaOtomatis().
 * - Menyelaraskan APP_PUBLIC_URL ke 'http://tarakanita.ddns.net:7410/star/' (port lokal & IP publik 7410).
 *
 * [Versi 1.2.9 - 2026] (TTD Digital, Edit WA Ortu Mandiri, Chart Minimize & Version Update)
 * - Menambahkan pelacakan versi skema terpasang (STAR_SCRIPT_VERSION) di PropertiesService
 *   serta fungsi cekVersiUpdate() & action=update / upgradeSchema untuk pembaruan otomatis
 *   header 13-Sheet tanpa menghapus data yang sudah ada.
 * - Menyertakan metadata update (version, releaseDate, installedVersion, updateAvailable,
 *   updateNotes, schemaSheetCount) pada respons doGet ('ping'/'version'/'update') & doPost.
 * - Memastikan kolom tanda tangan digital pada sheet 'Guru' (TTD_Mode, TTD_Image_URL)
 *   serta sheet 'Setting_Sekolah' (TTD_Kepsek_Mode, TTD_Kepsek_Image_URL, TTD_WKS_Mode,
 *   TTD_WKS_Image_URL) selalu terbarui dan kompatibel dengan ekspor laporan PDF bersyarat.
 * - Mendukung sinkronisasi instan pembaruan No_HP_Ortu mandiri oleh Siswa & Orang Tua ke
 *   sheet Siswa, Users, Users_Siswa, dan Users_Ortu, login cepat Admin, serta kompatibilitas
 *   pengaturan database tersembunyi di halaman Login.
 *
 * [Versi 1.2.8 - 2026] (Optimasi Kecepatan Sync, Status Online 1 Menit & Clear Log)
 * - Fast-path doGet() untuk action 'ping' & 'version': langsung verifikasi Spreadsheet
 *   tanpa mengulang pengecekan format 13 sheet (respon cek konektivitas jauh lebih cepat).
 * - Fast-path doGet('getAll') & doPost('upsert'/'bulkUpsert'/'clearSheet'): hanya memvalidasi
 *   sheet target yang disentuh sehingga mutasi real-time & penarikan data saat login lebih gesit.
 * - Menambahkan aksi 'clearSheet' di doPost() untuk membersihkan seluruh baris data pada sheet
 *   tertentu (misal: tombol Bersihkan Log Aktivitas pada sheet Log_Aktivitas) sambil menjaga header.
 * - Menambahkan metadata onlineCheckAt pada respons ping/version untuk pemantauan status Online/Offline 1 menit.
 *
 * [Versi 1.2.7 - 2026] (Dukungan Subpath /star/ & Server Lokal Port 7410)
 * - Menambahkan konstanta APP_PUBLIC_URL ('http://tarakanita.ddns.net/star/') dan LOCAL_SERVER_PORT (7410).
 * - Mengembalikan metadata appUrl dan localPort pada respons doGet() (ping/version/getAll).
 * - Menyelaraskan pesan notifikasi Alpa 08:00 serta catatan log dengan portal resmi http://tarakanita.ddns.net/star/.
 *
 * [Versi 1.2.6 - 2026] (Integrasi Notifikasi Ortu: Auto-WA Setting, Bulk Blast & Push PWA)
 * - Menambahkan kolom 'Auto_WA_Presensi_Ortu' pada sheet 'Setting_Sekolah' untuk sinkronisasi
 *   toggle pengiriman WA otomatis ke orang tua saat siswa presensi.
 * - Memperbarui cekAlpaOtomatis() agar mematuhi pengaturan 'Auto_WA_Presensi_Ortu' dari sheet Setting_Sekolah.
 * - Mendukung pencatatan batch log WhatsApp dari broadcast massal Wali Kelas (Presensi Harian & Rekap Bulanan).
 * - Menegaskan toleransi NIP kosong pada sheet 'Guru' (keyMap fallback ke 'Nama_Guru') untuk guru honorer/GTT.
 *
 * [Versi 1.2.5 - 2026] (Sheet Khusus Akun Orang Tua: Users_Ortu)
 * - Menambahkan sheet khusus 'Users_Ortu' untuk memisahkan akun orang tua dari siswa.
 * - Total sheet menjadi 13 Sheet terstruktur.
 *
 * [Versi 1.2.4 - 2026] (Migrasi Biometrik Wajah -> Fingerprint Siswa)
 * - Mengganti kolom biometrik sheet Siswa dari Foto_Wajah_URL & Face_Descriptor_JSON
 *   menjadi 'Fingerprint_ID' dan 'Fingerprint_Template_JSON'.
 * - Menambahkan 'Fingerprint_ID' ke daftar TEXT_COLUMNS agar ID biometrik siswa
 *   selalu tersimpan sebagai Plain Text ('@') dan tidak berubah format otomatis.
 *
 * [Versi 1.2.3 - 2026] (Audit Lengkap 12-Sheet: Log_WA, Log_Aktivitas & Alasan_Terlambat)
 * - Menambahkan 2 sheet baru sehingga total menjadi 12 Sheet:
 *   * Log_WA (ID, Timestamp, Target_HP, Nama_Penerima, Jenis, Pesan, Status, Detail)
 *   * Log_Aktivitas (ID, Timestamp, Username, Nama, Role, Kategori, Aksi, Detail)
 * - Menambahkan kolom 'Alasan_Terlambat' pada sheet Presensi dan 'Role_Permissions'
 *   pada sheet Setting_Sekolah agar hak akses 7 role tersinkron 2-arah.
 * - Memperbarui TEXT_COLUMNS (termasuk Timestamp & Target_HP) serta keyMap di doPost.
 * - Memperbarui cekAlpaOtomatis() agar turut mencatat Pelanggaran, Log_WA, dan Log_Aktivitas.
 *
 * [Versi 1.2.2 - 2026] (Penyatuan Tab Database & Data Percobaan Non-Akun)
 * - Penyatuan banner Google Spreadsheet, struktur 10-Sheet, dan Code.gs ke
 *   dalam tab "Database & Auto-Sync" di menu Database & Fonnte.
 * - Pemisahan akun dari fitur Muat Data Percobaan: data percobaan hanya
 *   mengisi Siswa, Guru, Kelas, Presensi, Izin, Pelanggaran, dan Log WA,
 *   sedangkan sheet Users, Users_Siswa, dan Users_Guru diisi melalui tombol
 *   Generate Massal Akun secara idempoten.
 *
 * [Versi 1.2.1 - 2026] (Idempoten Akun, Reset Non-Admin & Sinkronisasi Penuh)
 * - Mendukung sinkronisasi reset total (ensureAndSyncAll dengan array kosong [])
 *   untuk membersihkan sheet Users_Siswa, Users_Guru, serta menghapus seluruh
 *   akun non-Admin pada sheet Users (hanya akun Admin yang dipertahankan).
 * - Mendukung pembuatan akun massal yang idempoten di server agar generate
 *   berulang pada Users, Users_Siswa, dan Users_Guru tidak membuat akun ganda.
 * - Menyempurnakan cekAlpaOtomatis() dengan isian Dicatat_Oleh dan penjagaan
 *   format NISN berawalan angka 0.
 *
 * [Versi 1.2.0 - 2026] (Preservasi Angka 0 di Depan NISN/NIP/Username)
 * - Menambahkan daftar TEXT_COLUMNS dan helper applyTextColumnFormats() dengan
 *   format Plain Text ('@') sebelum menulis baris pada replaceSheetRows() & upsertRow().
 * - Menjaga angka 0 di depan pada kolom NISN, NISN_Ortu_Login, Username (Siswa & Ortu),
 *   NISN_NIP_Terkait, NIP, No_HP, serta format waktu '06:55'/'14:35' agar tidak berubah
 *   menjadi angka atau objek tanggal otomatis oleh Google Sheets (contoh: 0012345678).
 * - Memperbarui sheetToObjects() agar membaca getDisplayValues() untuk kolom teks ID/jam/tanggal.
 *
 * [Versi 1.1.0 - 2026] (SMA Tarakanita Citra Raya Schema Update)
 * - Menambahkan kolom 'Must_Change_Password' pada sheet Users, Users_Siswa, dan Users_Guru
 *   untuk mendukung rekomendasi ganti password saat login pertama kali (password awal = username).
 * - Menambahkan kolom 'Tipe_Pemohon' ('Siswa' | 'Guru') pada sheet Izin.
 * - Menambahkan kolom 'Logo_Sekolah_URL' & 'Banner_Sekolah_URL' pada sheet Setting_Sekolah.
 * - Menambahkan endpoint GET action=version untuk verifikasi versi Apps Script aktif.
 * - Penyesuaian default identitas sekolah: SMA Tarakanita Citra Raya
 *   (Radius 100m, Batas Terlambat 06:55, Jam Pulang Min 14:35).
 *
 * [Versi 1.0.0 - 2026] (Rilis Awal)
 * - Rilis awal REST API doGet/doPost untuk 10 sheet (Users, Users_Siswa, Users_Guru,
 *   Siswa, Guru, Kelas, Presensi, Izin, Setting_Sekolah, Pelanggaran).
 * - Penjadwalan otomatis cekAlpaOtomatis() pukul 08:00 & pengiriman notifikasi WhatsApp Fonnte.
 * =========================================================================
 */

const SCRIPT_VERSION = '1.3.0';
const SCRIPT_RELEASE_DATE = '2026-07-01';
const SCRIPT_UPDATE_NOTES = 'Pemisahan 13-Sheet otomatis per Tahun Ajaran & Semester (*_<TA>_<Sem>), pelestarian akun Admin lintas tahun, serta sinkronisasi port lokal & IP publik 7410.';
const APP_PUBLIC_URL = 'http://tarakanita.ddns.net:7410/star/';
const LOCAL_SERVER_PORT = 7410;
// Opsional: Tempel link Google Spreadsheet di sini jika script berdiri sendiri (standalone)
const SPREADSHEET_URL = 'https://docs.google.com/spreadsheets/d/1RJcojluXPYztnl31E7_9URke-flh9xj3q2vPTuol9kA/edit?usp=sharing';

const SHEET_SCHEMA = {
  Users: ['Username', 'Password_Hash', 'Role', 'NISN_NIP_Terkait', 'No_HP', 'Nama_Lengkap', 'Must_Change_Password'],
  Users_Siswa: ['Username', 'Password_Hash', 'Role', 'NISN_NIP_Terkait', 'No_HP', 'Nama_Lengkap', 'Must_Change_Password'],
  Users_Ortu: ['Username', 'Password_Hash', 'Role', 'NISN_NIP_Terkait', 'No_HP', 'Nama_Lengkap', 'Must_Change_Password'],
  Users_Guru: ['Username', 'Password_Hash', 'Role', 'NISN_NIP_Terkait', 'No_HP', 'Nama_Lengkap', 'Must_Change_Password'],
  Siswa: ['NISN', 'Nama', 'Kelas', 'No_HP_Ortu', 'NISN_Ortu_Login', 'Fingerprint_ID', 'Fingerprint_Template_JSON', 'QR_Code_Data'],
  Guru: ['NIP', 'Nama_Guru', 'Role_Guru', 'Kelas_Wali', 'Mata_Pelajaran', 'No_HP_Guru', 'TTD_Mode', 'TTD_Image_URL'],
  Kelas: ['Nama_Kelas', 'Tingkat', 'Wali_Kelas_NIP', 'Kapasitas'],
  Presensi: ['ID', 'Tanggal', 'NISN', 'Nama', 'Kelas', 'Jam_Masuk', 'Jam_Pulang', 'Status', 'Foto_Bukti_URL', 'Latitude', 'Longitude', 'Jarak_Meter', 'Metode', 'Mata_Pelajaran', 'Dicatat_Oleh', 'Alasan_Terlambat'],
  Izin: ['ID', 'Tanggal', 'NISN', 'Nama', 'Kelas', 'Jenis', 'Alasan', 'Bukti_Foto_URL', 'Status_Approve', 'Diapprove_Oleh', 'Durasi_Hari', 'Tipe_Pemohon'],
  Setting_Sekolah: [
    'Nama_Sekolah',
    'Tahun_Ajaran',
    'Semester',
    'Alamat_Sekolah',
    'Latitude_Sekolah',
    'Longitude_Sekolah',
    'Radius_Meter',
    'Jam_Batas_Terlambat',
    'Jam_Pulang_Min',
    'Auto_WA_Presensi_Ortu',
    'Auto_Sync_Interval_Min',
    'Spreadsheet_URL',
    'Logo_Sekolah_URL',
    'Banner_Sekolah_URL',
    'Nama_Kepsek',
    'NIP_Kepsek',
    'TTD_Kepsek_Mode',
    'TTD_Kepsek_Image_URL',
    'Nama_WKS',
    'NIP_WKS',
    'TTD_WKS_Mode',
    'TTD_WKS_Image_URL',
    'TTD_Barcode_Aktif',
    'Role_Permissions',
    'JWT_Secret'
  ],
  Pelanggaran: ['ID', 'Tanggal', 'NISN', 'Nama', 'Kelas', 'Jenis_Pelanggaran', 'Keterangan', 'Tindak_Lanjut'],
  Log_WA: ['ID', 'Timestamp', 'Target_HP', 'Nama_Penerima', 'Jenis', 'Pesan', 'Status', 'Detail'],
  Log_Aktivitas: ['ID', 'Timestamp', 'Username', 'Nama', 'Role', 'Kategori', 'Aksi', 'Detail']
};

const TEXT_COLUMNS = {
  Username: true,
  NISN_NIP_Terkait: true,
  No_HP: true,
  NISN: true,
  NISN_Ortu_Login: true,
  Fingerprint_ID: true,
  No_HP_Ortu: true,
  NIP: true,
  No_HP_Guru: true,
  Wali_Kelas_NIP: true,
  NIP_Kepsek: true,
  NIP_WKS: true,
  Tanggal: true,
  Timestamp: true,
  Target_HP: true,
  Jam_Masuk: true,
  Jam_Pulang: true,
  Jam_Batas_Terlambat: true,
  Jam_Pulang_Min: true
};

function applyTextColumnFormats(sheet, headers, startRow, numRows) {
  if (!sheet || numRows <= 0) return;
  headers.forEach(function (h, idx) {
    if (TEXT_COLUMNS[h]) {
      sheet.getRange(startRow, idx + 1, numRows, 1).setNumberFormat('@');
    }
  });
}

function formatCellValueForWrite(headerName, val) {
  if (val === undefined || val === null) return '';
  if (TEXT_COLUMNS[headerName]) {
    return String(val);
  }
  return val;
}

function extractSpreadsheetId(urlOrId) {
  if (!urlOrId) return '';
  const text = String(urlOrId).trim();
  const match = text.match(/\\/spreadsheets\\/d\\/([a-zA-Z0-9-_]+)/);
  if (match && match[1]) return match[1];
  if (/^[a-zA-Z0-9-_]{20,}$/.test(text)) return text;
  return '';
}

function getTargetSpreadsheet(spreadsheetUrlOrId) {
  const props = PropertiesService.getScriptProperties();

  // 1. Prioritaskan URL/ID dari parameter request atau konstanta atas
  const candidateUrl = spreadsheetUrlOrId || SPREADSHEET_URL || '';
  const explicitId = extractSpreadsheetId(candidateUrl);
  if (explicitId) {
    try {
      const opened = SpreadsheetApp.openById(explicitId);
      if (opened) {
        props.setProperty('STAR_SPREADSHEET_ID', opened.getId());
        return opened;
      }
    } catch (err) {
      // Lanjut ke fallback berikutnya jika ID tidak dapat dibuka
    }
  }

  // 2. Coba ambil Spreadsheet aktif (jika script terikat ke Spreadsheet)
  try {
    const active = SpreadsheetApp.getActiveSpreadsheet();
    if (active) {
      props.setProperty('STAR_SPREADSHEET_ID', active.getId());
      return active;
    }
  } catch (err) {
    // Abaikan jika bukan container-bound script
  }

  // 3. Coba buka ID tersimpan di ScriptProperties
  const savedId = props.getProperty('STAR_SPREADSHEET_ID');
  if (savedId) {
    try {
      const reopened = SpreadsheetApp.openById(savedId);
      if (reopened) return reopened;
    } catch (err) {
      // Lanjut buat baru jika sudah terhapus
    }
  }

  // 4. Fallback otomatis: buat Spreadsheet baru bila dijalankan standalone
  const created = SpreadsheetApp.create('STAR - Database Attendance Record');
  props.setProperty('STAR_SPREADSHEET_ID', created.getId());
  Logger.log('Spreadsheet baru dibuat otomatis: ' + created.getUrl());
  return created;
}

function sanitizePeriodKey(rawKey) {
  if (!rawKey) return '';
  return String(rawKey).trim().replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
}

function getEffectivePeriodKey(rawKey) {
  const clean = sanitizePeriodKey(rawKey);
  if (clean) return clean;
  const props = PropertiesService.getScriptProperties();
  return sanitizePeriodKey(props.getProperty('STAR_ACTIVE_PERIOD_KEY') || '');
}

function saveActivePeriodKey(rawKey) {
  const clean = sanitizePeriodKey(rawKey);
  if (clean) {
    PropertiesService.getScriptProperties().setProperty('STAR_ACTIVE_PERIOD_KEY', clean);
  }
}

function resolveSheetName(baseName, periodKey) {
  const cleanKey = sanitizePeriodKey(periodKey);
  if (!cleanKey) return baseName;
  return (baseName + '_' + cleanKey).slice(0, 99);
}

function ensureSingleSheet(ss, name, forceFormatAll, periodKey) {
  if (!SHEET_SCHEMA[name]) return null;
  const targetName = resolveSheetName(name, periodKey);
  let sheet = ss.getSheetByName(targetName);
  let createdOrUpdated = false;
  if (!sheet) {
    sheet = ss.insertSheet(targetName);
    createdOrUpdated = true;
  }
  const headers = SHEET_SCHEMA[name];
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(headers);
    createdOrUpdated = true;
  } else if (forceFormatAll) {
    const firstRow = sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), headers.length)).getValues()[0];
    const needsHeaderUpdate = headers.some(function (col, idx) {
      return String(firstRow[idx] || '') !== col;
    });
    if (needsHeaderUpdate) {
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      createdOrUpdated = true;
    }
  }
  if (forceFormatAll || createdOrUpdated) {
    const maxRows = Math.max(sheet.getMaxRows() - 1, 1);
    applyTextColumnFormats(sheet, headers, 2, maxRows);
  }
  return sheet;
}

function setupSheets(spreadsheetUrlOrId, forceFormatAll, periodKey) {
  const ss = getTargetSpreadsheet(spreadsheetUrlOrId);
  if (!ss) {
    throw new Error('Tidak dapat mengakses atau membuat Google Spreadsheet.');
  }
  const activeKey = getEffectivePeriodKey(periodKey);
  if (periodKey) saveActivePeriodKey(periodKey);
  const shouldFormatAll = forceFormatAll !== false;
  Object.keys(SHEET_SCHEMA).forEach(function (name) {
    ensureSingleSheet(ss, name, shouldFormatAll, activeKey);
  });
  const props = PropertiesService.getScriptProperties();
  props.setProperty('STAR_SCRIPT_VERSION', SCRIPT_VERSION);
  props.setProperty('STAR_LAST_UPDATED_AT', new Date().toISOString());
  return ss;
}

// Jalankan fungsi ini kapan saja dari editor Apps Script saat memperbarui ke versi terbaru
function cekVersiUpdate(spreadsheetUrlOrId, periodKey) {
  const props = PropertiesService.getScriptProperties();
  const previousVersion = props.getProperty('STAR_SCRIPT_VERSION') || '1.0.0';
  const activeKey = getEffectivePeriodKey(periodKey);
  const ss = setupSheets(spreadsheetUrlOrId || '', true, activeKey);
  const info = {
    status: 'ok',
    version: SCRIPT_VERSION,
    releaseDate: SCRIPT_RELEASE_DATE,
    previousVersion: previousVersion,
    upgraded: previousVersion !== SCRIPT_VERSION,
    periodKey: activeKey,
    schemaSheetCount: Object.keys(SHEET_SCHEMA).length,
    updateNotes: SCRIPT_UPDATE_NOTES,
    spreadsheetUrl: ss.getUrl(),
    checkedAt: new Date().toISOString()
  };
  Logger.log('STAR Code.gs Version Check: ' + JSON.stringify(info));
  return info;
}

function getVersionMetadata(ss, periodKey) {
  const props = PropertiesService.getScriptProperties();
  const installedVersion = props.getProperty('STAR_SCRIPT_VERSION') || '';
  return {
    version: SCRIPT_VERSION,
    releaseDate: SCRIPT_RELEASE_DATE,
    installedVersion: installedVersion || SCRIPT_VERSION,
    updateAvailable: Boolean(installedVersion && installedVersion !== SCRIPT_VERSION),
    updateNotes: SCRIPT_UPDATE_NOTES,
    schemaSheetCount: Object.keys(SHEET_SCHEMA).length,
    periodKey: getEffectivePeriodKey(periodKey),
    appUrl: APP_PUBLIC_URL,
    localPort: LOCAL_SERVER_PORT,
    spreadsheetUrl: ss ? ss.getUrl() : ''
  };
}

function sheetToObjects(ss, sheetName, periodKey) {
  const targetName = resolveSheetName(sheetName, periodKey);
  let sheet = ss.getSheetByName(targetName);
  if (!sheet && (!periodKey || periodKey === '2025-2026_Gasal')) {
    sheet = ss.getSheetByName(sheetName);
  }
  if (!sheet || sheet.getLastRow() < 2) return [];
  const range = sheet.getDataRange();
  const values = range.getValues();
  const displayValues = range.getDisplayValues();
  const headers = values[0];
  return values.slice(1).map(function (row, rIdx) {
    const dispRow = displayValues[rIdx + 1] || [];
    const obj = {};
    headers.forEach(function (h, idx) {
      if (TEXT_COLUMNS[h] || row[idx] instanceof Date) {
        obj[h] = dispRow[idx] !== undefined ? String(dispRow[idx]).replace(/^'/, '') : String(row[idx] || '');
      } else {
        obj[h] = row[idx];
      }
    });
    return obj;
  });
}

function upsertRow(ss, sheetName, keyField, dataObj, periodKey) {
  if (!SHEET_SCHEMA[sheetName]) return;
  const sheet = ensureSingleSheet(ss, sheetName, false, periodKey);
  const headers = SHEET_SCHEMA[sheetName];
  const range = sheet.getDataRange();
  const values = range.getValues();
  const displayValues = range.getDisplayValues();
  const keyIdx = headers.indexOf(keyField);
  const rowArray = headers.map(function (h) {
    return formatCellValueForWrite(h, dataObj[h]);
  });

  if (keyIdx >= 0 && dataObj[keyField]) {
    const targetKey = String(dataObj[keyField]).trim();
    for (let r = 1; r < values.length; r++) {
      const cellStr = String(displayValues[r][keyIdx] || values[r][keyIdx] || '').trim().replace(/^'/, '');
      if (cellStr === targetKey) {
        applyTextColumnFormats(sheet, headers, r + 1, 1);
        sheet.getRange(r + 1, 1, 1, headers.length).setValues([rowArray]);
        return;
      }
    }
  }
  const nextRow = sheet.getLastRow() + 1;
  applyTextColumnFormats(sheet, headers, nextRow, 1);
  sheet.getRange(nextRow, 1, 1, headers.length).setValues([rowArray]);
}

function replaceSheetRows(ss, sheetName, rawRows, periodKey) {
  if (!SHEET_SCHEMA[sheetName]) return;
  const targetName = resolveSheetName(sheetName, periodKey);
  let s = ss.getSheetByName(targetName) || ss.insertSheet(targetName);
  s.clearContents();
  const headers = SHEET_SCHEMA[sheetName];
  s.appendRow(headers);
  const rows = Array.isArray(rawRows) ? rawRows : (rawRows ? [rawRows] : []);
  if (rows.length > 0) {
    const matrix = rows.map(function (item) {
      return headers.map(function (h) {
        return item ? formatCellValueForWrite(h, item[h]) : '';
      });
    });
    applyTextColumnFormats(s, headers, 2, matrix.length);
    s.getRange(2, 1, matrix.length, headers.length).setValues(matrix);
  }
}

function doGet(e) {
  try {
    const spreadsheetUrl = (e && e.parameter && e.parameter.spreadsheetUrl) || '';
    const action = (e && e.parameter && e.parameter.action) || 'getAll';
    const rawPeriodKey = (e && e.parameter && e.parameter.periodKey) || '';
    if (rawPeriodKey) saveActivePeriodKey(rawPeriodKey);
    const periodKey = getEffectivePeriodKey(rawPeriodKey);

    // Fast-path ping / version: langsung cek spreadsheet target tanpa loop 13 sheet
    if (action === 'ping' || action === 'version') {
      const ssFast = getTargetSpreadsheet(spreadsheetUrl);
      if (!ssFast) {
        throw new Error('Tidak dapat mengakses Google Spreadsheet.');
      }
      const metaFast = getVersionMetadata(ssFast, periodKey);
      return ContentService
        .createTextOutput(JSON.stringify({
          status: 'ok',
          version: metaFast.version,
          releaseDate: metaFast.releaseDate,
          installedVersion: metaFast.installedVersion,
          updateAvailable: metaFast.updateAvailable,
          updateNotes: metaFast.updateNotes,
          schemaSheetCount: metaFast.schemaSheetCount,
          periodKey: metaFast.periodKey,
          appUrl: metaFast.appUrl,
          localPort: metaFast.localPort,
          spreadsheetUrl: metaFast.spreadsheetUrl,
          onlineCheckAt: new Date().toISOString(),
          message: 'STAR Apps Script Active (v' + SCRIPT_VERSION + ') - ' + APP_PUBLIC_URL
        }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    if (action === 'update' || action === 'upgradeSchema') {
      const updateResult = cekVersiUpdate(spreadsheetUrl, periodKey);
      return ContentService
        .createTextOutput(JSON.stringify(updateResult))
        .setMimeType(ContentService.MimeType.JSON);
    }

    const ss = action === 'setup'
      ? setupSheets(spreadsheetUrl, true, periodKey)
      : getTargetSpreadsheet(spreadsheetUrl);

    if (action === 'getAll') {
      const payload = {};
      Object.keys(SHEET_SCHEMA).forEach(function (name) {
        const targetSheetName = resolveSheetName(name, periodKey);
        if (!ss.getSheetByName(targetSheetName)) {
          if ((!periodKey || periodKey === '2025-2026_Gasal') && ss.getSheetByName(name)) {
            payload[name] = sheetToObjects(ss, name, '');
            return;
          }
          ensureSingleSheet(ss, name, false, periodKey);
        }
        payload[name] = sheetToObjects(ss, name, periodKey);
      });
      // Pastikan akun Admin tetap terbawa meskipun sheet Users periode baru masih kosong
      if (periodKey && Array.isArray(payload.Users) && !payload.Users.some(function (u) { return u.Role === 'Admin'; })) {
        const legacyAdmins = sheetToObjects(ss, 'Users', '').filter(function (u) { return u.Role === 'Admin'; });
        if (legacyAdmins.length > 0) {
          payload.Users = legacyAdmins.concat(payload.Users);
        }
      }
      const metaAll = getVersionMetadata(ss, periodKey);
      return ContentService
        .createTextOutput(JSON.stringify({
          status: 'ok',
          version: metaAll.version,
          releaseDate: metaAll.releaseDate,
          installedVersion: metaAll.installedVersion,
          updateAvailable: metaAll.updateAvailable,
          updateNotes: metaAll.updateNotes,
          periodKey: metaAll.periodKey,
          appUrl: metaAll.appUrl,
          localPort: metaAll.localPort,
          spreadsheetUrl: metaAll.spreadsheetUrl,
          onlineCheckAt: new Date().toISOString(),
          data: payload
        }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    const metaOther = getVersionMetadata(ss, periodKey);
    return ContentService
      .createTextOutput(JSON.stringify({
        status: 'ok',
        version: metaOther.version,
        releaseDate: metaOther.releaseDate,
        installedVersion: metaOther.installedVersion,
        updateAvailable: metaOther.updateAvailable,
        updateNotes: metaOther.updateNotes,
        periodKey: metaOther.periodKey,
        appUrl: metaOther.appUrl,
        localPort: metaOther.localPort,
        spreadsheetUrl: metaOther.spreadsheetUrl,
        onlineCheckAt: new Date().toISOString(),
        message: 'STAR Apps Script Active (v' + SCRIPT_VERSION + ') - ' + APP_PUBLIC_URL
      }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({ status: 'error', version: SCRIPT_VERSION, message: String(err && err.message ? err.message : err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

function doPost(e) {
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const action = body.action;
    const sheet = body.sheet;
    const data = body.data;
    const rawPeriodKey = body.periodKey || '';
    if (rawPeriodKey) saveActivePeriodKey(rawPeriodKey);
    const periodKey = getEffectivePeriodKey(rawPeriodKey);
    const spreadsheetUrl =
      body.spreadsheetUrl ||
      (data && data.Setting_Sekolah && data.Setting_Sekolah.Spreadsheet_URL) ||
      (data && data.Spreadsheet_URL) ||
      '';

    if (action === 'upgradeSchema') {
      const upgradeRes = cekVersiUpdate(spreadsheetUrl, periodKey);
      return ContentService
        .createTextOutput(JSON.stringify(upgradeRes))
        .setMimeType(ContentService.MimeType.JSON);
    }

    const ss = action === 'ensureAndSyncAll'
      ? setupSheets(spreadsheetUrl, true, periodKey)
      : getTargetSpreadsheet(spreadsheetUrl);

    const keyMap = {
      Users: 'Username',
      Users_Siswa: 'Username',
      Users_Ortu: 'Username',
      Users_Guru: 'Username',
      Siswa: 'NISN',
      Guru: 'NIP',
      Kelas: 'Nama_Kelas',
      Presensi: 'ID',
      Izin: 'ID',
      Setting_Sekolah: 'Nama_Sekolah',
      Pelanggaran: 'ID',
      Log_WA: 'ID',
      Log_Aktivitas: 'ID'
    };

    if ((action === 'syncAll' || action === 'ensureAndSyncAll') && data) {
      Object.keys(SHEET_SCHEMA).forEach(function (name) {
        if (data[name] !== undefined) {
          replaceSheetRows(ss, name, data[name], periodKey);
        }
      });
    } else if (action === 'clearSheet' && sheet && SHEET_SCHEMA[sheet]) {
      replaceSheetRows(ss, sheet, [], periodKey);
    } else if (action === 'bulkUpsert' && sheet && data) {
      ensureSingleSheet(ss, sheet, false, periodKey);
      const list = Array.isArray(data) ? data : [data];
      list.forEach(function (item) {
        const keyCol = sheet === 'Guru' && (!item || !item.NIP) ? 'Nama_Guru' : (keyMap[sheet] || 'ID');
        upsertRow(ss, sheet, keyCol, item, periodKey);
      });
    } else if (action === 'upsert' && sheet && data) {
      ensureSingleSheet(ss, sheet, false, periodKey);
      const keyCol = sheet === 'Guru' && (!data || !data.NIP) ? 'Nama_Guru' : (keyMap[sheet] || 'ID');
      upsertRow(ss, sheet, keyCol, data, periodKey);
    }

    return ContentService
      .createTextOutput(JSON.stringify({
        status: 'ok',
        version: SCRIPT_VERSION,
        releaseDate: SCRIPT_RELEASE_DATE,
        periodKey: periodKey,
        spreadsheetUrl: ss.getUrl(),
        timestamp: new Date().toISOString()
      }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({
        status: 'error',
        version: SCRIPT_VERSION,
        message: String(err && err.message ? err.message : err)
      }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

function kirimFonnteWA(token, targetHp, pesan) {
  if (!targetHp) return { status: 'Gagal', detail: 'Nomor HP kosong' };
  if (!token) return { status: 'Simulasi', detail: 'FONNTE_TOKEN belum diisi di ScriptProperties Apps Script' };
  try {
    const resp = UrlFetchApp.fetch('https://api.fonnte.com/send', {
      method: 'post',
      headers: { Authorization: token },
      payload: { target: String(targetHp), message: pesan, countryCode: '62' },
      muteHttpExceptions: true
    });
    const code = resp.getResponseCode();
    return {
      status: code >= 200 && code < 300 ? 'Terkirim' : 'Gagal',
      detail: 'HTTP ' + code + ': ' + String(resp.getContentText() || '').slice(0, 120)
    };
  } catch (err) {
    return { status: 'Gagal', detail: String(err && err.message ? err.message : err) };
  }
}

// Pasang di Triggers -> Time-driven -> Day timer -> 08:00 - 09:00
function cekAlpaOtomatis() {
  const periodKey = getEffectivePeriodKey('');
  const ss = setupSheets('', false, periodKey);
  const today = Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd');
  const nowIso = new Date().toISOString();
  const token = PropertiesService.getScriptProperties().getProperty('FONNTE_TOKEN') || '';
  const settingRows = sheetToObjects(ss, 'Setting_Sekolah', periodKey);
  const setting = settingRows && settingRows.length > 0 ? settingRows[0] : null;
  const autoWaEnabled = setting
    ? setting.Auto_WA_Presensi_Ortu === true ||
      String(setting.Auto_WA_Presensi_Ortu).toUpperCase() === 'TRUE' ||
      String(setting.Auto_WA_Presensi_Ortu) === '1'
    : false;

  const siswaList = sheetToObjects(ss, 'Siswa', periodKey);
  const presensiToday = sheetToObjects(ss, 'Presensi', periodKey).filter(function (p) {
    return String(p.Tanggal).slice(0, 10) === today;
  });

  const hadirSet = {};
  presensiToday.forEach(function (p) { hadirSet[String(p.NISN)] = true; });

  let alpaCount = 0;
  let waSentCount = 0;
  siswaList.forEach(function (s) {
    const nisnStr = String(s.NISN || '').trim();
    if (!nisnStr) return;
    if (!hadirSet[nisnStr]) {
      alpaCount += 1;
      upsertRow(ss, 'Presensi', 'ID', {
        ID: 'PRS-' + today + '-' + nisnStr,
        Tanggal: today,
        NISN: nisnStr,
        Nama: s.Nama,
        Kelas: s.Kelas,
        Jam_Masuk: '-',
        Jam_Pulang: '-',
        Status: 'Alpa',
        Metode: 'Auto Trigger 08:00',
        Dicatat_Oleh: 'Auto Trigger 08:00'
      }, periodKey);
      upsertRow(ss, 'Pelanggaran', 'ID', {
        ID: 'PLG-GAS-' + today + '-' + nisnStr,
        Tanggal: today,
        NISN: nisnStr,
        Nama: s.Nama,
        Kelas: s.Kelas,
        Jenis_Pelanggaran: 'Alpa',
        Keterangan: 'Belum tercatat hadir melewati pukul 08:00 (Apps Script Trigger).',
        Tindak_Lanjut: autoWaEnabled ? 'WA Otomatis ke Orang Tua' : 'Tercatat Alpa Sistem'
      }, periodKey);
      if (s.No_HP_Ortu && autoWaEnabled) {
        const msg = 'Halo Bapak/Ibu, Ananda ' + s.Nama + ' pada hari ini belum tercatat hadir. Mohon konfirmasi ke wali kelas atau pantau di ' + APP_PUBLIC_URL + ' . Terima kasih - STAR';
        const waRes = kirimFonnteWA(token, s.No_HP_Ortu, msg);
        waSentCount += 1;
        upsertRow(ss, 'Log_WA', 'ID', {
          ID: 'WA-GAS-' + today + '-' + nisnStr,
          Timestamp: nowIso,
          Target_HP: String(s.No_HP_Ortu),
          Nama_Penerima: 'Orang Tua ' + s.Nama,
          Jenis: 'Peringatan Alpa 08:00 (Apps Script)',
          Pesan: msg,
          Status: waRes.status,
          Detail: waRes.detail
        }, periodKey);
      }
    }
  });

  upsertRow(ss, 'Log_Aktivitas', 'ID', {
    ID: 'ACT-GAS-' + Date.now(),
    Timestamp: nowIso,
    Username: 'apps-script-trigger',
    Nama: 'Google Apps Script 08:00',
    Role: 'System',
    Kategori: 'Presensi',
    Aksi: 'Auto Check Alpa 08:00',
    Detail: 'Pengecekan otomatis selesai pada ' + today + (periodKey ? ' [' + periodKey + ']' : '') + ': ' + alpaCount + ' siswa ditandai Alpa (' + waSentCount + ' notif WA dikirim, Auto-WA: ' + (autoWaEnabled ? 'Aktif' : 'Nonaktif') + ').'
  }, periodKey);
}
`;
