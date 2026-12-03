export const SYNC_WEBHOOK_GS = `/**
 * SyncWebhook.gs — Google Apps Script Web App untuk Sinkronisasi Gratis eRapor v2
 * Cara Pasang:
 * 1. Buka Google Sheets baru (atau existing) -> Ekstensi -> Apps Script.
 * 2. Ganti isi Code.gs dengan skrip di bawah ini.
 * 3. Deploy -> New deployment -> Web app -> Execute as: Me -> Who has access: Anyone.
 * 4. Salin URL Web App ke menu Pengaturan -> Google Drive & Script di aplikasi eRapor.
 */

var SYNC_SECRET = ''; // Opsional: samakan dengan APPS_SCRIPT_SYNC_KEY di eRapor jika ingin kunci pengaman

var TABLES = [
  'SETTINGS', 'ACADEMIC_YEARS', 'USERS', 'CLASSES', 'STUDENTS',
  'ENROLLMENTS', 'SUBJECTS', 'SCORES', 'RECAP', 'EXTRACURRICULAR',
  'TEACHER_NOTES', 'REPORT_FILES', 'AUDIT_LOGS'
];

function doGet(e) {
  return handleRequest(e, null);
}

function doPost(e) {
  var payload = null;
  try {
    payload = JSON.parse(e.postData.contents);
  } catch (err) {
    return jsonResponse({ ok: false, error: 'Payload JSON tidak valid' });
  }
  return handleRequest(e, payload);
}

function handleRequest(e, payload) {
  var key = (e && e.parameter && e.parameter.key) || (payload && payload.syncKey) || '';
  if (SYNC_SECRET && key !== SYNC_SECRET) {
    return jsonResponse({ ok: false, error: 'Sync key tidak cocok' });
  }

  var action = (e && e.parameter && e.parameter.action) || (payload && payload.action) || 'ping';
  var ss = SpreadsheetApp.getActiveSpreadsheet();

  if (action === 'ping') {
    return jsonResponse({
      ok: true,
      sheetName: ss.getName(),
      sheetUrl: ss.getUrl(),
      timestamp: new Date().toISOString()
    });
  }

  if (action === 'push' && payload && payload.data) {
    TABLES.forEach(function (tableName) {
      var rows = payload.data[tableName];
      if (tableName === 'SETTINGS' && !Array.isArray(rows)) {
        rows = Object.keys(rows || {}).map(function (k) {
          var v = rows[k];
          return { KEY: k, VALUE: typeof v === 'object' ? JSON.stringify(v) : String(v) };
        });
      }
      if (!Array.isArray(rows)) return;
      writeTableToSheet(ss, tableName, rows);
    });
    return jsonResponse({
      ok: true,
      sheetName: ss.getName(),
      sheetUrl: ss.getUrl(),
      syncedAt: new Date().toISOString()
    });
  }

  if (action === 'pull') {
    var result = {};
    TABLES.forEach(function (tableName) {
      var sheet = ss.getSheetByName(tableName);
      if (!sheet) return;
      var values = sheet.getDataRange().getValues();
      if (values.length < 2) {
        result[tableName] = [];
        return;
      }
      var headers = values[0];
      var items = [];
      for (var r = 1; r < values.length; r++) {
        var obj = {};
        for (var c = 0; c < headers.length; c++) {
          obj[headers[c]] = values[r][c];
        }
        items.push(obj);
      }
      result[tableName] = items;
    });
    return jsonResponse({
      ok: true,
      sheetName: ss.getName(),
      sheetUrl: ss.getUrl(),
      data: result
    });
  }

  return jsonResponse({ ok: false, error: 'Action tidak dikenal: ' + action });
}

function writeTableToSheet(ss, name, rows) {
  var sheet = ss.getSheetByName(name) || ss.insertSheet(name);
  sheet.clearContents();
  if (!rows || rows.length === 0) return;

  var headers = Object.keys(rows[0]);
  var matrix = [headers];
  rows.forEach(function (row) {
    matrix.push(headers.map(function (h) {
      var val = row[h];
      if (val === null || val === undefined) return '';
      if (typeof val === 'object') return JSON.stringify(val);
      return val;
    }));
  });
  sheet.getRange(1, 1, matrix.length, headers.length).setValues(matrix);
  sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold').setBackground('#064e3b').setFontColor('#ffffff');
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
`;

export const CODE_GS_TEMPLATE = `/**
 * Code.gs — Backend Google Apps Script Mandiri untuk eRapor Sekolah / Pesantren v2
 * Dapat dideploy gratis sebagai Web App langsung di Google Drive / Google Sheets.
 */

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('eRapor Sekolah & Pesantren v2')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function getSpreadsheet() {
  return SpreadsheetApp.getActiveSpreadsheet();
}

function ensureSheet(name, headers) {
  var ss = getSpreadsheet();
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    if (headers && headers.length) {
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
    }
  }
  return sheet;
}

function readTable(name) {
  var ss = getSpreadsheet();
  var sheet = ss.getSheetByName(name);
  if (!sheet) return [];
  var data = sheet.getDataRange().getValues();
  if (data.length < 2) return [];
  var headers = data[0];
  return data.slice(1).map(function (row) {
    var obj = {};
    headers.forEach(function (h, i) { obj[h] = row[i]; });
    return obj;
  });
}

function saveTable(name, rows) {
  var ss = getSpreadsheet();
  var sheet = ss.getSheetByName(name) || ss.insertSheet(name);
  sheet.clearContents();
  if (!rows || !rows.length) return { ok: true };
  var headers = Object.keys(rows[0]);
  var values = [headers].concat(rows.map(function (r) {
    return headers.map(function (h) { return r[h] === undefined || r[h] === null ? '' : r[h]; });
  }));
  sheet.getRange(1, 1, values.length, headers.length).setValues(values);
  return { ok: true, count: rows.length };
}
`;

export const INDEX_HTML_TEMPLATE = `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>eRapor Sekolah &amp; Pesantren v2 — Apps Script</title>
  <link href="https://fonts.googleapis.com/css2?family=Amiri:wght@400;700&family=Plus+Jakarta+Sans:wght@400;600;700&display=swap" rel="stylesheet" />
  <style>
    body { font-family: 'Plus Jakarta Sans', sans-serif; background: #f6f2e8; color: #0f172a; margin: 0; padding: 24px; }
    .card { max-width: 720px; margin: 40px auto; background: #fdfaf3; border: 1px solid #e6dcc6; border-radius: 12px; padding: 28px; }
    h1 { color: #064e3b; margin-top: 0; }
    .ar { font-family: 'Amiri', serif; font-size: 24px; color: #064e3b; direction: rtl; }
    .btn { background: #064e3b; color: #fff; border: none; padding: 10px 18px; border-radius: 8px; cursor: pointer; font-weight: 600; }
  </style>
</head>
<body>
  <div class="card">
    <div class="ar">نظام كشف الدرجات الإلكتروني</div>
    <h1>eRapor Sekolah &amp; Pesantren v2</h1>
    <p>Web App Google Apps Script terhubung dengan Google Spreadsheet aktif. Gunakan tombol di bawah untuk memeriksa koneksi sheet.</p>
    <button class="btn" onclick="checkTables()">Periksa Sheet Database</button>
    <pre id="out" style="margin-top:16px;background:#f0eadc;padding:12px;border-radius:8px;"></pre>
  </div>
  <script>
    function checkTables() {
      google.script.run.withSuccessHandler(function(res) {
        document.getElementById('out').textContent = 'Siswa tercatat: ' + (res ? res.length : 0);
      }).readTable('STUDENTS');
    }
  </script>
</body>
</html>
`;
