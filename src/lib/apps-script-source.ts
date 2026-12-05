export const FULL_GOOGLE_APPS_SCRIPT = `/**
 * STAR - School of Tarakanita Attendance Record
 * Google Apps Script REST API & 08:00 Alpa Auto-Trigger
 * Versi 1.0.0 - 2026 | Developer: Antonius Seno Pratomo
 */

// Opsional: Tempel link Google Spreadsheet di sini jika script berdiri sendiri (standalone)
const SPREADSHEET_URL = 'https://docs.google.com/spreadsheets/d/1RJcojluXPYztnl31E7_9URke-flh9xj3q2vPTuol9kA/edit?usp=sharing';

const SHEET_SCHEMA = {
  Users: ['Username', 'Password_Hash', 'Role', 'NISN_NIP_Terkait', 'No_HP', 'Nama_Lengkap'],
  Users_Siswa: ['Username', 'Password_Hash', 'Role', 'NISN_NIP_Terkait', 'No_HP', 'Nama_Lengkap'],
  Users_Guru: ['Username', 'Password_Hash', 'Role', 'NISN_NIP_Terkait', 'No_HP', 'Nama_Lengkap'],
  Siswa: ['NISN', 'Nama', 'Kelas', 'No_HP_Ortu', 'NISN_Ortu_Login', 'Foto_Wajah_URL', 'Face_Descriptor_JSON', 'QR_Code_Data'],
  Guru: ['NIP', 'Nama_Guru', 'Role_Guru', 'Kelas_Wali', 'Mata_Pelajaran', 'No_HP_Guru'],
  Kelas: ['Nama_Kelas', 'Tingkat', 'Wali_Kelas_NIP', 'Kapasitas'],
  Presensi: ['ID', 'Tanggal', 'NISN', 'Nama', 'Kelas', 'Jam_Masuk', 'Jam_Pulang', 'Status', 'Foto_Bukti_URL', 'Latitude', 'Longitude', 'Jarak_Meter', 'Metode', 'Mata_Pelajaran', 'Dicatat_Oleh'],
  Izin: ['ID', 'Tanggal', 'NISN', 'Nama', 'Kelas', 'Jenis', 'Alasan', 'Bukti_Foto_URL', 'Status_Approve', 'Diapprove_Oleh', 'Durasi_Hari'],
  Setting_Sekolah: [
    'Nama_Sekolah',
    'Alamat_Sekolah',
    'Latitude_Sekolah',
    'Longitude_Sekolah',
    'Radius_Meter',
    'Jam_Batas_Terlambat',
    'Jam_Pulang_Min',
    'Auto_Sync_Interval_Min',
    'Spreadsheet_URL',
    'Nama_Kepsek',
    'NIP_Kepsek',
    'Nama_WKS',
    'NIP_WKS',
    'TTD_Barcode_Aktif',
    'JWT_Secret'
  ],
  Pelanggaran: ['ID', 'Tanggal', 'NISN', 'Nama', 'Kelas', 'Jenis_Pelanggaran', 'Keterangan', 'Tindak_Lanjut']
};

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

function setupSheets(spreadsheetUrlOrId) {
  const ss = getTargetSpreadsheet(spreadsheetUrlOrId);
  if (!ss) {
    throw new Error('Tidak dapat mengakses atau membuat Google Spreadsheet.');
  }
  Object.keys(SHEET_SCHEMA).forEach(function (name) {
    let sheet = ss.getSheetByName(name);
    if (!sheet) {
      sheet = ss.insertSheet(name);
    }
    if (sheet.getLastRow() === 0) {
      sheet.appendRow(SHEET_SCHEMA[name]);
    } else {
      const firstRow = sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), SHEET_SCHEMA[name].length)).getValues()[0];
      const needsHeaderUpdate = SHEET_SCHEMA[name].some(function (col, idx) {
        return String(firstRow[idx] || '') !== col;
      });
      if (needsHeaderUpdate) {
        sheet.getRange(1, 1, 1, SHEET_SCHEMA[name].length).setValues([SHEET_SCHEMA[name]]);
      }
    }
  });
  return ss;
}

function sheetToObjects(ss, sheetName) {
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet || sheet.getLastRow() < 2) return [];
  const values = sheet.getDataRange().getValues();
  const headers = values[0];
  return values.slice(1).map(function (row) {
    const obj = {};
    headers.forEach(function (h, idx) {
      obj[h] = row[idx];
    });
    return obj;
  });
}

function upsertRow(ss, sheetName, keyField, dataObj) {
  if (!SHEET_SCHEMA[sheetName]) return;
  let sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
    sheet.appendRow(SHEET_SCHEMA[sheetName]);
  }
  const headers = SHEET_SCHEMA[sheetName];
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(headers);
  }
  const values = sheet.getDataRange().getValues();
  const keyIdx = headers.indexOf(keyField);
  const rowArray = headers.map(function (h) {
    return dataObj[h] !== undefined && dataObj[h] !== null ? dataObj[h] : '';
  });

  if (keyIdx >= 0 && dataObj[keyField]) {
    for (let r = 1; r < values.length; r++) {
      if (String(values[r][keyIdx]) === String(dataObj[keyField])) {
        sheet.getRange(r + 1, 1, 1, headers.length).setValues([rowArray]);
        return;
      }
    }
  }
  sheet.appendRow(rowArray);
}

function replaceSheetRows(ss, sheetName, rawRows) {
  if (!SHEET_SCHEMA[sheetName]) return;
  let s = ss.getSheetByName(sheetName) || ss.insertSheet(sheetName);
  s.clearContents();
  const headers = SHEET_SCHEMA[sheetName];
  s.appendRow(headers);
  const rows = Array.isArray(rawRows) ? rawRows : (rawRows ? [rawRows] : []);
  if (rows.length > 0) {
    const matrix = rows.map(function (item) {
      return headers.map(function (h) {
        return item && item[h] !== undefined && item[h] !== null ? item[h] : '';
      });
    });
    s.getRange(2, 1, matrix.length, headers.length).setValues(matrix);
  }
}

function doGet(e) {
  try {
    const spreadsheetUrl = (e && e.parameter && e.parameter.spreadsheetUrl) || '';
    const ss = setupSheets(spreadsheetUrl);
    const action = (e && e.parameter && e.parameter.action) || 'getAll';
    if (action === 'getAll') {
      const payload = {};
      Object.keys(SHEET_SCHEMA).forEach(function (name) {
        payload[name] = sheetToObjects(ss, name);
      });
      return ContentService
        .createTextOutput(JSON.stringify({ status: 'ok', spreadsheetUrl: ss.getUrl(), data: payload }))
        .setMimeType(ContentService.MimeType.JSON);
    }
    return ContentService
      .createTextOutput(JSON.stringify({ status: 'ok', spreadsheetUrl: ss.getUrl(), message: 'STAR Apps Script Active' }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({ status: 'error', message: String(err && err.message ? err.message : err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

function doPost(e) {
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const action = body.action;
    const sheet = body.sheet;
    const data = body.data;
    const spreadsheetUrl =
      body.spreadsheetUrl ||
      (data && data.Setting_Sekolah && data.Setting_Sekolah.Spreadsheet_URL) ||
      (data && data.Spreadsheet_URL) ||
      '';

    const ss = setupSheets(spreadsheetUrl);
    const keyMap = {
      Users: 'Username',
      Users_Siswa: 'Username',
      Users_Guru: 'Username',
      Siswa: 'NISN',
      Guru: 'NIP',
      Kelas: 'Nama_Kelas',
      Presensi: 'ID',
      Izin: 'ID',
      Setting_Sekolah: 'Nama_Sekolah',
      Pelanggaran: 'ID'
    };

    if ((action === 'syncAll' || action === 'ensureAndSyncAll') && data) {
      Object.keys(SHEET_SCHEMA).forEach(function (name) {
        if (data[name] !== undefined) {
          replaceSheetRows(ss, name, data[name]);
        }
      });
    } else if (action === 'bulkUpsert' && sheet && data) {
      const list = Array.isArray(data) ? data : [data];
      list.forEach(function (item) {
        const keyCol = sheet === 'Guru' && (!item || !item.NIP) ? 'Nama_Guru' : (keyMap[sheet] || 'ID');
        upsertRow(ss, sheet, keyCol, item);
      });
    } else if (action === 'upsert' && sheet && data) {
      const keyCol = sheet === 'Guru' && (!data || !data.NIP) ? 'Nama_Guru' : (keyMap[sheet] || 'ID');
      upsertRow(ss, sheet, keyCol, data);
    }

    return ContentService
      .createTextOutput(JSON.stringify({
        status: 'ok',
        spreadsheetUrl: ss.getUrl(),
        timestamp: new Date().toISOString()
      }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({
        status: 'error',
        message: String(err && err.message ? err.message : err)
      }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

function kirimFonnteWA(token, targetHp, pesan) {
  if (!token || !targetHp) return;
  UrlFetchApp.fetch('https://api.fonnte.com/send', {
    method: 'post',
    headers: { Authorization: token },
    payload: { target: String(targetHp), message: pesan, countryCode: '62' },
    muteHttpExceptions: true
  });
}

// Pasang di Triggers -> Time-driven -> Day timer -> 08:00 - 09:00
function cekAlpaOtomatis() {
  const ss = setupSheets();
  const today = Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd');
  const token = PropertiesService.getScriptProperties().getProperty('FONNTE_TOKEN') || '';
  const siswaList = sheetToObjects(ss, 'Siswa');
  const presensiToday = sheetToObjects(ss, 'Presensi').filter(function (p) {
    return String(p.Tanggal).slice(0, 10) === today;
  });

  const hadirSet = {};
  presensiToday.forEach(function (p) { hadirSet[String(p.NISN)] = true; });

  siswaList.forEach(function (s) {
    if (!hadirSet[String(s.NISN)]) {
      upsertRow(ss, 'Presensi', 'ID', {
        ID: 'PRS-' + today + '-' + s.NISN,
        Tanggal: today,
        NISN: s.NISN,
        Nama: s.Nama,
        Kelas: s.Kelas,
        Jam_Masuk: '-',
        Jam_Pulang: '-',
        Status: 'Alpa',
        Metode: 'Auto Trigger 08:00'
      });
      const msg = 'Halo Bapak/Ibu, Ananda ' + s.Nama + ' pada hari ini belum tercatat hadir. Mohon konfirmasi ke wali kelas. Terima kasih - STAR';
      kirimFonnteWA(token, s.No_HP_Ortu, msg);
    }
  });
}
`;
