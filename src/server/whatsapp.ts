/**
 * Bot WhatsApp web publik MYITARU lewat Fonnte (https://fonnte.com).
 *
 * Token dibaca dari secret `FONNTE_TOKEN` (wrangler secret put FONNTE_TOKEN).
 * Tanpa token, pesan tidak dikirim dan status `not_configured` dikembalikan apa adanya.
 */

const FONNTE_URL = 'https://api.fonnte.com/send';
const TIMEOUT_MS = 10_000;

export type WhatsAppStatus = 'sent' | 'not_configured' | 'invalid_number' | 'failed';

export interface WhatsAppResult {
  sent: boolean;
  status: WhatsAppStatus;
  detail?: string;
}

/** Normalisasi nomor Indonesia ke format 62xxxxxxxxxx. Null bila tidak valid. */
export function normalizeWhatsAppNumber(raw: unknown): string | null {
  let d = String(raw ?? '').replace(/\D/g, '');
  if (d.startsWith('0')) d = '62' + d.slice(1);
  else if (d.startsWith('8')) d = '62' + d;
  return /^628\d{7,12}$/.test(d) ? d : null;
}

export async function sendWhatsApp(opts: {
  to: unknown;
  message: string;
  /** URL publik (https) gambar atau dokumen yang dilampirkan. */
  imageUrl?: string;
  /** Nama berkas untuk lampiran dokumen. */
  filename?: string;
}): Promise<WhatsAppResult> {
  const target = normalizeWhatsAppNumber(opts.to);
  if (!target) return { sent: false, status: 'invalid_number', detail: 'Nomor WhatsApp tidak valid.' };

  const token = process.env.FONNTE_TOKEN;
  if (!token) {
    return { sent: false, status: 'not_configured', detail: 'Bot WhatsApp belum dikonfigurasi (FONNTE_TOKEN).' };
  }

  const body = new FormData();
  body.set('target', target);
  body.set('message', opts.message);
  body.set('countryCode', '62');
  if (opts.imageUrl) body.set('url', opts.imageUrl);
  if (opts.imageUrl && opts.filename) body.set('filename', opts.filename);

  try {
    const res = await fetch(FONNTE_URL, {
      method: 'POST',
      headers: { Authorization: token },
      body,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const data: any = await res.json().catch(() => ({}));
    if (res.ok && data?.status === true) return { sent: true, status: 'sent' };
    return { sent: false, status: 'failed', detail: String(data?.reason || `HTTP ${res.status}`) };
  } catch (err: any) {
    return { sent: false, status: 'failed', detail: err?.name === 'TimeoutError' ? 'Timeout ke Fonnte.' : String(err?.message || err) };
  }
}

export interface WhatsAppDeviceStatus {
  configured: boolean;
  connected: boolean;
  device?: string;
  name?: string;
  quota?: string;
  detail?: string;
}

/** Status device Fonnte (nomor bot, tersambung atau tidak, sisa kuota). */
export async function whatsAppDeviceStatus(): Promise<WhatsAppDeviceStatus> {
  const token = process.env.FONNTE_TOKEN;
  if (!token) return { configured: false, connected: false, detail: 'FONNTE_TOKEN belum diset.' };
  try {
    const res = await fetch('https://api.fonnte.com/device', {
      method: 'POST',
      headers: { Authorization: token },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const d: any = await res.json().catch(() => ({}));
    if (!res.ok || d?.status !== true) {
      return { configured: true, connected: false, detail: String(d?.reason || `HTTP ${res.status}`) };
    }
    return {
      configured: true,
      connected: d.device_status === 'connect',
      device: d.device ? String(d.device) : undefined,
      name: d.name ? String(d.name) : undefined,
      quota: d.quota !== undefined ? String(d.quota) : undefined,
      detail: d.device_status ? String(d.device_status) : undefined,
    };
  } catch (err: any) {
    return { configured: true, connected: false, detail: err?.name === 'TimeoutError' ? 'Timeout ke Fonnte.' : String(err?.message || err) };
  }
}

const rupiah = (n: number) => 'Rp ' + Math.round(n).toLocaleString('id-ID');

export function bookingMessage(b: {
  nama: string;
  no_rm: string;
  nomor_antrian: string;
  poli: string;
  dokter: string;
  tanggal: string;
  jam_praktek: string;
  penjamin: string;
  isNewPatient: boolean;
}): string {
  const lines = [
    `*MYITARU · ${b.isNewPatient ? 'Pendaftaran Pasien Baru' : 'Pendaftaran Online'} Berhasil*`,
    '',
    `Halo ${b.nama},`,
    b.isNewPatient
      ? 'Akun pasien baru Anda sudah dibuat. Simpan No. RM berikut untuk kunjungan berikutnya.'
      : 'Pendaftaran online Anda sudah kami terima.',
    '',
    `No. RM      : *${b.no_rm}*`,
    `No. Antrean : *${b.nomor_antrian}*`,
    `Poliklinik  : ${b.poli}`,
    `Dokter      : ${b.dokter}`,
    `Jadwal      : ${b.tanggal}, ${b.jam_praktek}`,
    `Penjamin    : ${b.penjamin}`,
    '',
    'Datang 30 menit sebelum jadwal dan bawa KTP/kartu BPJS.',
    'Pesan otomatis, mohon tidak dibalas.',
  ];
  return lines.join('\n');
}

export function billingMessage(b: {
  nama: string;
  no_rm: string;
  invoiceNumber: string;
  status: string;
  totalBiaya: number;
  ditanggungPenjamin: number;
  penjamin: string;
  sisaTagihan: number;
  verifyUrl: string;
}): string {
  return [
    '*MYITARU · Tagihan Pelayanan*',
    '',
    `Halo ${b.nama} (No. RM ${b.no_rm}),`,
    `No. Tagihan : *${b.invoiceNumber}*`,
    `Status      : ${b.status}`,
    `Total biaya : ${rupiah(b.totalBiaya)}`,
    `Ditanggung ${b.penjamin}: -${rupiah(b.ditanggungPenjamin)}`,
    `*Sisa bayar : ${rupiah(b.sisaTagihan)}*`,
    '',
    'Tunjukkan QR ini di kasir. Keaslian tagihan bisa dicek di:',
    b.verifyUrl,
    '',
    'Pesan otomatis, mohon tidak dibalas.',
  ].join('\n');
}
