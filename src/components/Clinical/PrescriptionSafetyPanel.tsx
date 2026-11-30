import React, { useEffect, useState } from 'react';
import { ShieldAlert, ShieldCheck } from 'lucide-react';

export interface SafetyAlertView {
  id: string;
  level: 'kontraindikasi' | 'mayor' | 'moderat' | 'info';
  kategori: string;
  pesan: string;
  obat: string[];
  wajib_konfirmasi: boolean;
}

export interface SafetyState {
  alerts: SafetyAlertView[];
  required: SafetyAlertView[];
  reason: string;
  checked: boolean;
}

const LEVEL_STYLE: Record<SafetyAlertView['level'], string> = {
  kontraindikasi: 'bg-rose-950/70 border-rose-600 text-rose-100',
  mayor: 'bg-orange-950/60 border-orange-600 text-orange-100',
  moderat: 'bg-amber-950/40 border-amber-700 text-amber-100',
  info: 'bg-slate-800 border-slate-600 text-slate-200'
};

/**
 * Pemeriksa keselamatan resep (aturan tetap di server): alergi, interaksi, duplikasi, dosis.
 * Peringatan kontraindikasi/mayor wajib dikonfirmasi dokter dengan alasan sebelum disimpan.
 */
export function PrescriptionSafetyPanel({
  obat,
  alergi,
  beratKg,
  usiaTahun,
  onChange
}: {
  obat: Array<{ name: string; qty?: string; rules?: string }>;
  alergi: string;
  beratKg?: number | null;
  usiaTahun?: number | null;
  onChange: (s: SafetyState) => void;
}) {
  const [alerts, setAlerts] = useState<SafetyAlertView[]>([]);
  const [checked, setChecked] = useState(false);
  const [error, setError] = useState('');
  const [reason, setReason] = useState('');

  useEffect(() => {
    if (obat.length === 0) {
      setAlerts([]);
      setChecked(true);
      return;
    }
    setChecked(false);
    const t = window.setTimeout(async () => {
      try {
        const res = await fetch('/api/v1/safety/check', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ obat, alergi, berat_kg: beratKg, usia_tahun: usiaTahun })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data?.message || `HTTP ${res.status}`);
        setAlerts(data.alerts || []);
        setError('');
      } catch (err: any) {
        setError(err?.message || 'Pemeriksaan keselamatan gagal.');
        setAlerts([]);
      } finally {
        setChecked(true);
      }
    }, 400);
    return () => window.clearTimeout(t);
  }, [JSON.stringify(obat), alergi, beratKg, usiaTahun]);

  useEffect(() => {
    onChange({ alerts, required: alerts.filter((a) => a.wajib_konfirmasi), reason, checked: checked && !error });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alerts, reason, checked, error]);

  if (obat.length === 0) return null;
  const required = alerts.filter((a) => a.wajib_konfirmasi);

  return (
    <div className="mt-3 space-y-2" aria-live="polite">
      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
        {alerts.length ? <ShieldAlert className="w-3.5 h-3.5 text-orange-400" /> : <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />}
        Pemeriksa keselamatan resep (aturan tetap)
      </p>
      {!checked && <p className="text-xs text-slate-400">Memeriksa…</p>}
      {error && <p className="text-xs text-amber-300">Pemeriksaan gagal: {error}. Periksa resep secara manual.</p>}
      {checked && !error && alerts.length === 0 && (
        <p className="text-xs text-emerald-300">Tidak ada peringatan alergi, interaksi, duplikasi, atau dosis dari aturan yang tersedia.</p>
      )}
      {alerts.map((a) => (
        <div key={a.id} className={`rounded-lg border p-2.5 text-xs ${LEVEL_STYLE[a.level]}`}>
          <p className="font-bold uppercase tracking-wide text-[10px]">
            {a.level} · {a.kategori}
            {a.wajib_konfirmasi ? ' · wajib konfirmasi' : ''}
          </p>
          <p className="mt-0.5">{a.pesan}</p>
          {a.obat.length > 0 && <p className="mt-0.5 opacity-80">Obat: {a.obat.join(', ')}</p>}
        </div>
      ))}
      {required.length > 0 && (
        <div className="rounded-lg border border-rose-700 bg-slate-900 p-2.5 space-y-1.5">
          <label className="text-xs font-bold text-rose-200 block">
            Alasan klinis tetap meresepkan ({required.length} peringatan berat). Wajib diisi untuk menyimpan; dicatat di audit.
          </label>
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="mis. Sudah dikonfirmasi pasien tidak alergi; manfaat > risiko"
            className="w-full p-2 bg-slate-800 border border-slate-600 rounded-lg text-xs text-white outline-none focus:border-rose-500"
          />
        </div>
      )}
    </div>
  );
}
