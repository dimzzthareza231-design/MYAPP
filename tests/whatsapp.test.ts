import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeWhatsAppNumber, sendWhatsApp, bookingMessage, billingMessage } from '../src/server/whatsapp.ts';

test('nomor WhatsApp dinormalisasi ke format 62', () => {
  assert.equal(normalizeWhatsAppNumber('0812-3456-7890'), '6281234567890');
  assert.equal(normalizeWhatsAppNumber('+62 812 3456 7890'), '6281234567890');
  assert.equal(normalizeWhatsAppNumber('81234567890'), '6281234567890');
  assert.equal(normalizeWhatsAppNumber('021555123'), null);
  assert.equal(normalizeWhatsAppNumber(''), null);
});

test('tanpa FONNTE_TOKEN pesan tidak dikirim dan statusnya jujur', async () => {
  delete process.env.FONNTE_TOKEN;
  const r = await sendWhatsApp({ to: '081234567890', message: 'tes' });
  assert.deepEqual([r.sent, r.status], [false, 'not_configured']);
});

test('nomor tidak valid ditolak sebelum memanggil Fonnte', async () => {
  const r = await sendWhatsApp({ to: '123', message: 'tes' });
  assert.equal(r.status, 'invalid_number');
});

test('pesan dikirim ke Fonnte dengan token, target dan lampiran', async () => {
  process.env.FONNTE_TOKEN = 'tok-test';
  const orig = globalThis.fetch;
  let seen: { url: string; auth: string; body: FormData } | undefined;
  globalThis.fetch = (async (url: string, init: any) => {
    seen = { url, auth: init.headers.Authorization, body: init.body };
    return new Response(JSON.stringify({ status: true }), { status: 200 });
  }) as typeof fetch;
  try {
    const r = await sendWhatsApp({ to: '081234567890', message: 'halo', imageUrl: 'https://x/qr.png' });
    assert.equal(r.sent, true);
    assert.equal(seen?.url, 'https://api.fonnte.com/send');
    assert.equal(seen?.auth, 'tok-test');
    assert.equal(seen?.body.get('target'), '6281234567890');
    assert.equal(seen?.body.get('url'), 'https://x/qr.png');
  } finally {
    globalThis.fetch = orig;
    delete process.env.FONNTE_TOKEN;
  }
});

test('penolakan Fonnte dilaporkan sebagai gagal beserta alasannya', async () => {
  process.env.FONNTE_TOKEN = 'tok-test';
  const orig = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({ status: false, reason: 'token invalid' }))) as typeof fetch;
  try {
    const r = await sendWhatsApp({ to: '081234567890', message: 'halo' });
    assert.deepEqual([r.sent, r.status, r.detail], [false, 'failed', 'token invalid']);
  } finally {
    globalThis.fetch = orig;
    delete process.env.FONNTE_TOKEN;
  }
});

test('isi pesan pendaftaran & tagihan memuat data penting', () => {
  const m = bookingMessage({
    nama: 'Budi', no_rm: 'RM-1', nomor_antrian: 'PD-002', poli: 'Poli Dalam', dokter: 'dr. A',
    tanggal: '2026-12-01', jam_praktek: '08:00', penjamin: 'BPJS', isNewPatient: true,
  });
  assert.match(m, /Pasien Baru/);
  assert.match(m, /RM-1/);
  assert.match(m, /PD-002/);
  const t = billingMessage({
    nama: 'Budi', no_rm: 'RM-1', invoiceNumber: 'INV-9', status: 'Menunggu Pembayaran',
    totalBiaya: 150000, ditanggungPenjamin: 50000, penjamin: 'Umum', sisaTagihan: 100000,
    verifyUrl: 'https://db-publik.myitaru.my.id/verify/X',
  });
  assert.match(t, /INV-9/);
  assert.match(t, /Rp 100\.000/);
  assert.match(t, /verify\/X/);
});

test('QR PNG berformat PNG valid berukuran sesuai skala', async () => {
  const { qrPng } = await import('../src/server/qrPng.ts');
  const png = await qrPng('https://db-publik.myitaru.my.id/verify/MYT-PAY-INV1-AAAAA', 4, 4);
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  const width = new DataView(png.buffer, png.byteOffset).getUint32(16);
  assert.equal(width % 4, 0);
  assert.ok(width >= (21 + 8) * 4);
});
