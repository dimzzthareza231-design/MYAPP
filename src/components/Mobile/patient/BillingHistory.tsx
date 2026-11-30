import React, { useEffect, useState } from 'react';
import { ReceiptText } from 'lucide-react';
import { patientApi, cardClass, formatRupiah } from './api';

interface Billing {
  invoiceNumber: string;
  status: string;
  penjamin: string;
  totalBiaya: number;
  ditanggungPenjamin: number;
  sisaTagihan: number;
  created_at: string;
}

const STATUS_STYLE: Record<string, string> = {
  Lunas: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  'Ditanggung BPJS': 'bg-blue-50 text-blue-700 border-blue-200',
  'Menunggu Pembayaran': 'bg-amber-50 text-amber-700 border-amber-200'
};

/** Riwayat tagihan pasien (dari database pasien D1). */
export function BillingHistory({ token }: { token: string | null }) {
  const [items, setItems] = useState<Billing[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!token) return;
    patientApi<{ billings: Billing[] }>('/api/patient/billings', token).then(({ ok, data }) => {
      if (ok) setItems(data.billings);
      else setError(data.message || 'Riwayat tagihan gagal dimuat.');
    });
  }, [token]);

  return (
    <div className={cardClass}>
      <div className="flex items-center gap-2 pb-2.5 border-b border-slate-100">
        <ReceiptText className="w-4 h-4 text-[#0B3D91]" />
        <h3 className="text-sm font-extrabold text-slate-900">Riwayat Tagihan</h3>
      </div>
      {error && <p className="text-xs text-rose-600">{error}</p>}
      {!items && !error && <p className="text-xs text-slate-500">Memuat riwayat…</p>}
      {items && items.length === 0 && <p className="text-xs text-slate-500">Belum ada tagihan.</p>}
      <ul className="divide-y divide-slate-100">
        {items?.map((b) => (
          <li key={b.invoiceNumber} className="py-2.5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-mono font-bold text-slate-800 truncate">{b.invoiceNumber}</p>
              <p className="text-[11px] text-slate-500">
                {b.created_at} · {b.penjamin}
              </p>
            </div>
            <div className="text-right shrink-0">
              <p className="text-sm font-extrabold text-slate-900 tabular-nums">{formatRupiah(b.sisaTagihan)}</p>
              <span className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded-full border ${STATUS_STYLE[b.status] || STATUS_STYLE['Menunggu Pembayaran']}`}>
                {b.status}
              </span>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
