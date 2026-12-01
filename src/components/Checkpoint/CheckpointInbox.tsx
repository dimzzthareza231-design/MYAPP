import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, ClipboardList, RefreshCw, Sparkles, XCircle } from 'lucide-react';

interface Brief {
  keluhan_utama: string;
  durasi: string;
  gejala_penyerta: string[];
  obat_dikonsumsi: string[];
  alergi_dilaporkan: string;
  riwayat_relevan: string;
  pertanyaan_pasien: string;
}

interface CheckpointItem {
  id: string;
  type: string;
  status: 'open' | 'ditinjau' | 'ditolak';
  urgency: 'normal' | 'darurat';
  title: string;
  no_rm: string;
  pasien_nama: string;
  created_at: string;
  resolved_at: string | null;
  resolved_by: string | null;
  resolution_note: string | null;
  brief: Brief | null;
  red_flags: Array<{ kode: string; label: string }>;
  ai_generated: boolean;
  ai_model: string | null;
  edited_by_patient: boolean;
  qa?: Array<{ q: string; a: string }>;
  resolution_action?: string | null;
  report?: { kondisi: string; skala: number; efek_samping: string[]; catatan: string; ringkasan: string; alasan: string[]; tanggal_kunjungan: string; poli: string } | null;
}

const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' }) : '');

/** Kotak checkpoint staf: draf dari agen AI yang menunggu tinjauan manusia (sesuai peran). */
export default function CheckpointInbox() {
  const [status, setStatus] = useState<'open' | 'all'>('open');
  const [items, setItems] = useState<CheckpointItem[] | null>(null);
  const [error, setError] = useState('');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/v1/checkpoints?status=${status}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data?.message || `HTTP ${res.status}`);
      setItems(data.checkpoints);
      setError('');
    } catch (err: any) {
      setError(err?.message || 'Checkpoint gagal dimuat.');
    }
  }, [status]);

  useEffect(() => {
    load();
    const t = window.setInterval(load, 20000);
    return () => window.clearInterval(t);
  }, [load]);

  const resolve = async (id: string, action: 'approve' | 'reject' | 'kontrol' | 'edukasi' | 'selesai') => {
    setBusy(id);
    try {
      const res = await fetch(`/api/v1/checkpoints/${id}/resolve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, note: notes[id] || '' })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.message || 'Gagal menyimpan.');
      await load();
    } catch (err: any) {
      setError(err?.message || 'Gagal menyimpan.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-4 p-1">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <ClipboardList className="w-5 h-5 text-sky-600" /> Kotak Checkpoint
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Draf dari agen AI dan pasien yang menunggu tinjauan tenaga kesehatan. AI hanya menyiapkan konteks; keputusan tetap di tangan Anda.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as 'open' | 'all')}
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-sm"
          >
            <option value="open">Menunggu tinjauan</option>
            <option value="all">Semua</option>
          </select>
          <button type="button" onClick={load} className="p-2 rounded-lg border border-slate-300 dark:border-slate-600" aria-label="Muat ulang">
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {error && <p className="text-sm text-rose-600">{error}</p>}
      {!items && !error && <p className="text-sm text-slate-500">Memuat…</p>}
      {items?.length === 0 && (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-600 p-8 text-center text-sm text-slate-500">
          Tidak ada checkpoint {status === 'open' ? 'yang menunggu' : ''}.
        </div>
      )}

      {items?.map((c) => (
        <article
          key={c.id}
          className={`rounded-2xl border p-5 space-y-3 bg-white dark:bg-slate-800 ${
            c.urgency === 'darurat' ? 'border-rose-400 ring-1 ring-rose-300' : 'border-slate-200 dark:border-slate-700'
          }`}
        >
          <header className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-bold text-slate-900 dark:text-white">{c.title}</h2>
              <p className="text-xs text-slate-500 font-mono">
                {c.no_rm} · dikirim {fmt(c.created_at)}
              </p>
            </div>
            <div className="flex flex-col items-end gap-1 shrink-0">
              {c.ai_generated && (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-full px-2 py-0.5">
                  <Sparkles className="w-3 h-3" /> Draf AI{c.ai_model ? ` · ${c.ai_model}` : ''}
                </span>
              )}
              {c.edited_by_patient && <span className="text-[11px] font-bold text-amber-700">dikoreksi pasien</span>}
            </div>
          </header>

          {c.red_flags.length > 0 && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 flex gap-2 text-sm text-rose-800">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <span>
                <strong>Tanda bahaya (aturan tetap):</strong> {c.red_flags.map((r) => r.label).join(', ')}. Pasien sudah diarahkan ke IGD/119.
              </span>
            </div>
          )}

          {c.brief && (
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-sm">
              {[
                ['Keluhan utama', c.brief.keluhan_utama],
                ['Durasi', c.brief.durasi],
                ['Keluhan penyerta', c.brief.gejala_penyerta.join(', ')],
                ['Obat dikonsumsi', c.brief.obat_dikonsumsi.join(', ')],
                ['Alergi (dilaporkan)', c.brief.alergi_dilaporkan],
                ['Riwayat relevan', c.brief.riwayat_relevan],
                ['Pertanyaan pasien', c.brief.pertanyaan_pasien]
              ]
                .filter(([, v]) => v && v !== '-')
                .map(([k, v]) => (
                  <div key={k} className="min-w-0">
                    <dt className="text-xs text-slate-500">{k}</dt>
                    <dd className="text-slate-800 dark:text-slate-100 break-words">{v}</dd>
                  </div>
                ))}
            </dl>
          )}

          {c.report && (
            <div className="space-y-1.5 text-sm">
              <p className="text-slate-800 dark:text-slate-100">{c.report.ringkasan}</p>
              <p className="text-xs text-slate-500">
                Kondisi: <strong>{c.report.kondisi}</strong> · skala {c.report.skala}/10
                {c.report.efek_samping.length ? ` · efek samping: ${c.report.efek_samping.join(', ')}` : ''}
              </p>
              {c.report.alasan.length > 0 && <p className="text-xs font-bold text-orange-700">Alasan eskalasi: {c.report.alasan.join('; ')}</p>}
              {c.report.catatan && (
                <details className="text-xs">
                  <summary className="cursor-pointer text-sky-700 font-semibold">Catatan asli pasien</summary>
                  <p className="mt-1 text-slate-700 dark:text-slate-300">{c.report.catatan}</p>
                </details>
              )}
            </div>
          )}

          {(c.qa || []).length > 0 && (
            <details className="text-sm">
              <summary className="cursor-pointer text-sky-700 font-semibold">Jawaban asli pasien</summary>
              <ul className="mt-2 space-y-1 text-slate-700 dark:text-slate-300">
                {(c.qa || []).map((x, i) => (
                  <li key={i}>
                    <span className="text-slate-500">{x.q}</span> — {x.a || <em>tidak dijawab</em>}
                  </li>
                ))}
              </ul>
            </details>
          )}

          {c.status === 'open' ? (
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                value={notes[c.id] || ''}
                onChange={(e) => setNotes((n) => ({ ...n, [c.id]: e.target.value }))}
                placeholder={c.type === 'post_visit_report' ? 'Catatan untuk pasien (wajib untuk kontrol/edukasi, dikirim via WhatsApp)' : 'Catatan tinjauan (opsional)'}
                className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm"
              />
{c.type === 'post_visit_report' ? (
                <>
                  <button type="button" disabled={busy === c.id} onClick={() => resolve(c.id, 'kontrol')} className="px-3 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-sm font-bold disabled:opacity-60">
                    Jadwalkan Kontrol
                  </button>
                  <button type="button" disabled={busy === c.id} onClick={() => resolve(c.id, 'edukasi')} className="px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-bold disabled:opacity-60">
                    Beri Catatan Edukasi
                  </button>
                  <button type="button" disabled={busy === c.id} onClick={() => resolve(c.id, 'selesai')} className="px-3 py-2 rounded-lg border border-emerald-400 text-emerald-700 text-sm font-bold disabled:opacity-60">
                    Selesai Dipantau
                  </button>
                </>
              ) : (
                <>
              <button
                type="button"
                disabled={busy === c.id}
                onClick={() => resolve(c.id, 'approve')}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold disabled:opacity-60"
              >
                <CheckCircle2 className="w-4 h-4" /> Tandai Ditinjau
              </button>
              <button
                type="button"
                disabled={busy === c.id}
                onClick={() => resolve(c.id, 'reject')}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg border border-rose-300 text-rose-700 text-sm font-bold disabled:opacity-60"
              >
                <XCircle className="w-4 h-4" /> Tidak Relevan
              </button>
                </>
              )}
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              {c.status === 'ditolak' ? '✕ Ditandai tidak relevan' : c.resolution_action === 'kontrol' ? '📅 Dijadwalkan kontrol' : c.resolution_action === 'edukasi' ? '📘 Edukasi dikirim' : '✓ Ditinjau'} oleh {c.resolved_by} · {fmt(c.resolved_at)}
              {c.resolution_note ? ` — "${c.resolution_note}"` : ''}
            </p>
          )}
        </article>
      ))}
    </div>
  );
}
