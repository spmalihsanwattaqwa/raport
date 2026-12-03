import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { parseNik } from '@lokal-id/core';
import { getWilayah, listWilayah, wilayahName } from '@lokal-id/core/wilayah';
import { extractKartuKeluargaFromBase64 } from './server/kkExtractor.ts';

let firebaseWebApiKey = '';
try {
  const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  const cfgRaw = fs.readFileSync(cfgPath, 'utf-8');
  const cfgJson = JSON.parse(cfgRaw) as { apiKey?: string };
  firebaseWebApiKey = String(cfgJson.apiKey || '').trim();
} catch {
  firebaseWebApiKey = '';
}

const PORT = Number(process.env.PORT) || 3000;

function parseNikOffline(nikInput: string) {
  const clean = String(nikInput || '').replace(/\D/g, '');
  if (clean.length !== 16) {
    return { valid: false, error: 'NIK harus terdiri dari 16 digit angka' };
  }
  try {
    const info = parseNik(clean, { lookupWilayah: wilayahName });
    const districtWilayah = info.districtCode ? getWilayah(info.districtCode) : undefined;
    const villages = info.districtCode ? listWilayah(info.districtCode) : [];
    const validGender = info.valid && (info.gender === 'L' || info.gender === 'P') ? info.gender : undefined;
    return {
      valid: Boolean(info.valid),
      nik: info.nik || clean,
      gender: validGender,
      birthDate: info.birthDate || '',
      provinceCode: info.provinceCode || '',
      regencyCode: info.regencyCode || '',
      districtCode: info.districtCode || '',
      province: info.province || '',
      regency: info.regency || '',
      district: info.district || districtWilayah?.name || '',
      villages: villages.map((v) => ({
        code: v.code,
        name: v.name,
        type: v.type,
        postalCode: v.postalCode,
      })),
      errors: info.errors,
    };
  } catch (err) {
    return {
      valid: false,
      nik: clean,
      gender: undefined,
      birthDate: '',
      provinceCode: '',
      regencyCode: '',
      districtCode: '',
      province: '',
      regency: '',
      district: '',
      villages: [],
      error: err instanceof Error ? err.message : 'NIK tidak dikenali',
    };
  }
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = 15000
): Promise<globalThis.Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function verifyFirebaseBearerToken(authHeader: string | undefined): Promise<{ ok: boolean; reason?: string }> {
  const match = String(authHeader || '').match(/^Bearer\s+(.+)$/i);
  const idToken = match?.[1]?.trim();
  if (!idToken) {
    return { ok: false, reason: 'Sesi login tidak ditemukan. Silakan login kembali.' };
  }
  if (!firebaseWebApiKey) {
    return { ok: false, reason: 'Konfigurasi Firebase belum tersedia pada server.' };
  }
  try {
    const resp = await fetchWithTimeout(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseWebApiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      },
      8000
    );
    if (!resp.ok) {
      return { ok: false, reason: 'Sesi login tidak valid atau kedaluwarsa. Silakan login ulang.' };
    }
    const payload = (await resp.json()) as { users?: Array<{ localId?: string; disabled?: boolean }> };
    const user = payload.users?.[0];
    if (!user?.localId || user.disabled) {
      return { ok: false, reason: 'Akun tidak aktif atau tidak berhak mengakses layanan ini.' };
    }
    return { ok: true };
  } catch {
    return { ok: false, reason: 'Gagal memverifikasi sesi pengguna.' };
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  // 1. Offline Wilayah Endpoints (@lokal-id/core)
  app.get('/api/wilayah/parse-nik', (req, res) => {
    const nik = String(req.query.nik || '');
    res.json(parseNikOffline(nik));
  });

  app.post('/api/wilayah/parse-niks', (req, res) => {
    const niks = Array.isArray(req.body?.niks) ? (req.body.niks as string[]) : [];
    const results = niks.map((n) => parseNikOffline(String(n || '')));
    res.json({ results });
  });

  app.get('/api/wilayah/children', (req, res) => {
    const parent = req.query.parent ? String(req.query.parent) : undefined;
    try {
      const list = listWilayah(parent);
      res.json({ items: list });
    } catch {
      res.json({ items: [] });
    }
  });

  // 2. Stateless Google Apps Script Webhook Proxy (avoids browser CORS restriction)
  app.post('/api/sheets-proxy/pull', async (req, res) => {
    const { webhookUrl, syncKey } = req.body as { webhookUrl?: string; syncKey?: string };
    const cleanUrl = String(webhookUrl || '').trim();
    if (!cleanUrl || !/^https?:\/\//i.test(cleanUrl)) {
      res.status(400).json({ error: 'URL Web App Google Apps Script harus diawali http:// atau https://.' });
      return;
    }
    try {
      const response = await fetchWithTimeout(
        cleanUrl,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'pull', syncKey: String(syncKey || '') }),
        },
        15000
      );
      const json = (await response.json()) as {
        ok?: boolean;
        data?: Record<string, unknown[]>;
        sheetName?: string;
        sheetUrl?: string;
        error?: string;
      };
      if (!json.ok || !json.data) {
        res.status(400).json({ error: json.error || 'Gagal menarik data dari Google Sheets.' });
        return;
      }
      res.json({
        ok: true,
        data: json.data,
        sheetName: json.sheetName || '',
        sheetUrl: json.sheetUrl || '',
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Gagal menghubungi Google Apps Script Webhook.',
      });
    }
  });

  app.post('/api/sheets-proxy/push', async (req, res) => {
    const { webhookUrl, syncKey, data } = req.body as {
      webhookUrl?: string;
      syncKey?: string;
      data?: unknown;
    };
    const cleanUrl = String(webhookUrl || '').trim();
    if (!cleanUrl || !/^https?:\/\//i.test(cleanUrl)) {
      res.status(400).json({ error: 'URL Web App Google Apps Script harus diawali http:// atau https://.' });
      return;
    }
    try {
      const response = await fetchWithTimeout(
        cleanUrl,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'push',
            syncKey: String(syncKey || ''),
            data,
          }),
        },
        15000
      );
      const json = (await response.json()) as {
        ok?: boolean;
        sheetName?: string;
        sheetUrl?: string;
        error?: string;
      };
      if (!json.ok) {
        res.status(400).json({ error: json.error || 'Gagal sinkronisasi ke Google Sheets.' });
        return;
      }
      res.json({
        ok: true,
        sheetName: json.sheetName || '',
        sheetUrl: json.sheetUrl || '',
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Koneksi webhook Google Sheets gagal.',
      });
    }
  });

  // 2b. Kartu Keluarga (KK) Extraction Endpoint (Server-Side Gemini Multimodal)
  app.post('/api/kk/extract', async (req, res) => {
    const authCheck = await verifyFirebaseBearerToken(req.headers.authorization);
    if (!authCheck.ok) {
      res.status(401).json({ error: authCheck.reason || 'Akses ditolak.' });
      return;
    }

    const { fileData, mimeType } = (req.body || {}) as {
      fileData?: unknown;
      mimeType?: unknown;
    };
    if (typeof fileData !== 'string' || typeof mimeType !== 'string' || !fileData.trim() || !mimeType.trim()) {
      res.status(400).json({ error: 'File gambar atau PDF Kartu Keluarga wajib disertakan.' });
      return;
    }

    try {
      const extracted = await extractKartuKeluargaFromBase64({
        base64Data: fileData,
        mimeType,
      });
      res.json({ ok: true, data: extracted });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal membaca dokumen Kartu Keluarga.';
      const status =
        /format file|tidak valid|ukuran file/i.test(message)
          ? 400
          : /GEMINI_API_KEY/i.test(message)
            ? 500
            : 502;
      res.status(status).json({ error: message });
    }
  });

  // 3. Vite / Static Frontend
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`eRapor v2 server running on http://localhost:${PORT}`);
  });
}

void startServer();
