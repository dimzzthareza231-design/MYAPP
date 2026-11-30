import React from 'react';
import { Sparkles } from 'lucide-react';

export interface ScribeDraftView {
  draft_id: string;
  model: string;
  draft: {
    s: string;
    o: string;
    a: string;
    p: string;
    icd10: Array<{ code: string; description: string }>;
    obat_disebut: string[];
    data_belum_ada: string[];
  };
}

const filled = (v: string) => v && v.trim() !== '-';

/** Draf SOAP dari AI Scribe (Checkpoint Inti 1): dokter memeriksa lalu menyetujui atau menolak. */
export function ScribeDraftPanel({
  result,
  onApprove,
  onReject,
  busy
}: {
  result: ScribeDraftView;
  onApprove: () => void;
  onReject: () => void;
  busy?: boolean;
}) {
  const d = result.draft;
  return (
    <div className="mt-2.5 p-3 bg-indigo-950/40 border border-indigo-700/60 rounded-xl space-y-2 text-xs">
      <p className="font-bold text-indigo-200 flex items-center gap-1.5">
        <Sparkles className="w-4 h-4" /> Draf AI Scribe · {result.model} — periksa sebelum diterapkan. Bukan diagnosis final.
      </p>
      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-slate-200">
        {(
          [
            ['S', d.s],
            ['O', d.o],
            ['A', d.a],
            ['P', d.p]
          ] as Array<[string, string]>
        ).map(([k, v]) => (
          <div key={k} className="min-w-0">
            <dt className="text-[10px] font-bold text-indigo-300">{k}</dt>
            <dd className={`break-words ${filled(v) ? '' : 'text-slate-500 italic'}`}>{filled(v) ? v : 'tidak disebut di transkrip'}</dd>
          </div>
        ))}
      </dl>
      {d.icd10.length > 0 && (
        <p className="text-slate-300">
          Saran ICD-10: {d.icd10.map((x) => `${x.code} ${x.description}`).join(' · ')}
        </p>
      )}
      {d.obat_disebut.length > 0 && (
        <p className="text-slate-300">
          Obat disebut di transkrip (tidak otomatis masuk resep — tambahkan manual bila sesuai): {d.obat_disebut.join(', ')}
        </p>
      )}
      {d.data_belum_ada.length > 0 && <p className="text-amber-300">Belum ada di transkrip: {d.data_belum_ada.join(', ')}</p>}
      <div className="flex gap-2 justify-end">
        <button type="button" disabled={busy} onClick={onReject} className="px-3 py-1.5 rounded-lg border border-slate-500 text-slate-200 font-bold disabled:opacity-50">
          Tolak Draf
        </button>
        <button type="button" disabled={busy} onClick={onApprove} className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold disabled:opacity-50">
          ✓ Setujui &amp; Terapkan ke SOAP
        </button>
      </div>
    </div>
  );
}
