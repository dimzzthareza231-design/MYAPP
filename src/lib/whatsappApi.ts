/** Klien API WhatsApp Gateway aplikasi inti (bot Fonnte live di server). */

export interface WaStatus {
  configured: boolean;
  connected: boolean;
  device?: string;
  name?: string;
  quota?: string;
  detail?: string;
}

export interface WaMessage {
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

export interface WaSendInput {
  to: string;
  message: string;
  kategori?: string;
  mediaUrl?: string;
  mediaType?: 'image' | 'document';
  filename?: string;
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.success === false) throw new Error(data?.message || `Permintaan gagal (HTTP ${res.status}).`);
  return data as T;
}

export const getWaStatus = () => call<WaStatus>('/api/v1/whatsapp/status');

export const listWaMessages = (limit = 50) =>
  call<{ messages: WaMessage[]; stats: { today_sent: number; today_failed: number; total: number } }>(
    `/api/v1/whatsapp/messages?limit=${limit}`,
  );

export const sendWa = (input: WaSendInput) =>
  call<{ entry: WaMessage; message: string }>('/api/v1/whatsapp/send', { method: 'POST', body: JSON.stringify(input) });

export const broadcastApam = (input: { title: string; body: string; target: 'rm' | 'all'; no_rm?: string; whatsapp?: boolean }) =>
  call<{ recipients: number; delivered_realtime: number; whatsapp?: { sent: boolean; status: string; detail?: string } }>(
    '/api/v1/patient-notifications/broadcast',
    { method: 'POST', body: JSON.stringify(input) },
  );

/** Tampilkan nomor 628xx sebagai 08xx yang mudah dibaca. */
export const prettyWaNumber = (n?: string) => (n ? n.replace(/^62/, '0') : '-');
