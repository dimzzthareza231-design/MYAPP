import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { patientApi, ghostBtn } from './api';

/** Tombol kirim dokumen (hasil lab/radiologi atau resume medis) + QR verifikasi ke WhatsApp pasien. */
export function SendDocumentButton({ token, type, id }: { token: string | null; type: 'lab' | 'resume'; id?: string }) {
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    const { ok, data } = await patientApi('/api/patient/documents/whatsapp', token, { method: 'POST', body: { type, id } });
    setBusy(false);
    if (ok) toast.success(data.message || 'Dokumen terkirim ke WhatsApp Anda.');
    else toast.error(data.message || 'Dokumen gagal dikirim ke WhatsApp.');
  };
  return (
    <button type="button" onClick={send} disabled={busy || !token} className={`${ghostBtn} !border-emerald-300 !text-emerald-700 hover:!border-emerald-600`}>
      {busy ? 'Mengirim…' : 'Kirim ke WhatsApp'}
    </button>
  );
}
