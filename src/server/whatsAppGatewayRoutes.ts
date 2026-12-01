/**
 * WhatsApp Gateway aplikasi inti: staf mengirim pesan, gambar atau dokumen ke pasien lewat bot
 * Fonnte live (`src/server/whatsapp.ts`). Semua pengiriman dicatat ke log keluar di D1
 * (`inti.waOutbox`) sehingga layar WA Gateway menampilkan riwayat dan status yang nyata.
 */
import type express from 'express';
import { persistArray } from './persistence';
import { normalizeWhatsAppNumber, sendWhatsApp, whatsAppDeviceStatus, type WhatsAppDeviceStatus } from './whatsapp';

export interface WaOutboxEntry {
  id: string;
  to: string;
  kategori: string;
  type: 'text' | 'image' | 'document';
  preview: string;
  status: 'sent' | 'failed' | 'not_configured' | 'invalid_number';
  detail?: string;
  by: string;
  at: string;
}

const outbox: WaOutboxEntry[] = [];
let persisted = false;
const MAX_LOG = 300;
const RATE_WINDOW_MS = 10 * 60_000;
const RATE_MAX = 30;
const sentByStaff = new Map<string, number[]>();
let statusCache: { at: number; value: WhatsAppDeviceStatus } | null = null;

function ensurePersisted() {
  if (persisted) return;
  persistArray('inti.waOutbox', 'inti', outbox, MAX_LOG);
  persisted = true;
}

export function listWaOutbox(): WaOutboxEntry[] {
  ensurePersisted();
  return outbox;
}

function isHttpsUrl(v: unknown): v is string {
  if (typeof v !== 'string') return false;
  try {
    return new URL(v).protocol === 'https:';
  } catch {
    return false;
  }
}

export function registerWhatsAppGatewayRoutes(app: express.Express) {
  ensurePersisted();

  app.get('/api/v1/whatsapp/status', async (_req, res) => {
    if (!statusCache || Date.now() - statusCache.at > 30_000) {
      statusCache = { at: Date.now(), value: await whatsAppDeviceStatus() };
    }
    res.json({ success: true, ...statusCache.value });
  });

  app.get('/api/v1/whatsapp/messages', (req, res) => {
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), MAX_LOG);
    const today = new Date().toISOString().slice(0, 10);
    const todays = outbox.filter((m) => m.at.startsWith(today));
    res.json({
      success: true,
      messages: outbox.slice(0, limit),
      stats: {
        today_sent: todays.filter((m) => m.status === 'sent').length,
        today_failed: todays.filter((m) => m.status !== 'sent').length,
        total: outbox.length,
      },
    });
  });

  app.post('/api/v1/whatsapp/send', async (req, res) => {
    const staff = req.staff;
    const by = staff ? staff.username : 'unknown';
    const { to, message, kategori, mediaUrl, mediaType, filename } = req.body || {};
    const text = typeof message === 'string' ? message.trim() : '';
    const target = normalizeWhatsAppNumber(to);

    if (!target) return res.status(400).json({ success: false, message: 'Nomor WhatsApp tujuan tidak valid (format 08xx / 628xx).' });
    if (mediaUrl !== undefined && mediaUrl !== '' && !isHttpsUrl(mediaUrl)) {
      return res.status(400).json({ success: false, message: 'Lampiran harus berupa URL https yang bisa diakses publik.' });
    }
    const hasMedia = isHttpsUrl(mediaUrl);
    if (!text && !hasMedia) return res.status(400).json({ success: false, message: 'Isi pesan wajib diisi.' });
    if (text.length > 4000) return res.status(400).json({ success: false, message: 'Pesan maksimal 4000 karakter.' });

    const now = Date.now();
    const recent = (sentByStaff.get(by) || []).filter((t) => now - t < RATE_WINDOW_MS);
    if (recent.length >= RATE_MAX) {
      return res.status(429).json({ success: false, message: `Batas ${RATE_MAX} pesan per 10 menit tercapai. Coba lagi nanti.` });
    }
    recent.push(now);
    sentByStaff.set(by, recent);

    const type: WaOutboxEntry['type'] = !hasMedia ? 'text' : mediaType === 'image' ? 'image' : 'document';
    const result = await sendWhatsApp({
      to: target,
      message: text,
      imageUrl: hasMedia ? mediaUrl : undefined,
      filename: type === 'document' && typeof filename === 'string' && filename.trim() ? filename.trim().slice(0, 120) : undefined,
    });

    const entry: WaOutboxEntry = {
      id: `WA-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      to: target,
      kategori: typeof kategori === 'string' && kategori.trim() ? kategori.trim().slice(0, 60) : 'Pesan Langsung',
      type,
      preview: (text || (typeof filename === 'string' ? filename : '') || '(lampiran)').slice(0, 300),
      status: result.status,
      detail: result.detail,
      by,
      at: new Date(now).toISOString(),
    };
    outbox.unshift(entry);
    if (outbox.length > MAX_LOG) outbox.length = MAX_LOG;

    const status = result.sent ? 200 : result.status === 'not_configured' ? 503 : result.status === 'invalid_number' ? 400 : 502;
    res.status(status).json({ success: result.sent, message: result.sent ? 'Pesan terkirim.' : result.detail, entry });
  });
}

/** Untuk test. */
export function _resetWhatsAppGatewayForTests() {
  outbox.length = 0;
  sentByStaff.clear();
  statusCache = null;
  persisted = false;
}
