import React, { useCallback, useEffect, useState } from 'react';
import { Activity, AlertTriangle, BedDouble, Building2, ClipboardList, Globe2, RefreshCw, UserPlus, Users } from 'lucide-react';

interface Antrean {
  total: number;
  menunggu: number;
  dipanggil: number;
  diperiksa: number;
  selesai: number;
  dibatalkan: number;
  online: number;
  sudah_checkin: number;
  online_belum_datang: number;
  igd: number;
}

interface BranchRow {
  id: string;
  name: string;
  city: string;
  aktif: boolean;
  antrean: Antrean;
  bed: { tercatat: number; terisi: number; kapasitas_terdaftar: number };
  tren_7_hari: Array<{ tanggal: string; kunjungan: number }>;
}

export interface CommandCenterData {
  cabang: string;
  tanggal: string;
  generated_at: string;
  ringkasan: { antrean: Antrean; pasien_baru_hari_ini: number; checkpoint_terbuka: number; checkpoint_darurat: number; eskalasi_pemulihan: number };
  per_cabang: BranchRow[];
  per_poli: Array<{ poli: string } & Antrean>;
  catatan: string;
}

export function useCommandCenter(scope: string, intervalMs = 15000) {
  const [data, setData] = useState<CommandCenterData | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/v1/command-center?cabang=${encodeURIComponent(scope)}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json?.message || `HTTP ${res.status}`);
      setData(json);
      setError('');
    } catch (err: any) {
      setError(err?.message || 'Data command center gagal dimuat.');
    }
  }, [scope]);
  useEffect(() => {
    load();
    const t = window.setInterval(load, intervalMs);
    return () => window.clearInterval(t);
  }, [load, intervalMs]);
  return { data, error, reload: load };
}

function Tile({ icon, label, value, sub, tone = 'slate' }: { icon: React.ReactNode; label: string; value: React.ReactNode; sub?: string; tone?: 'slate' | 'rose' | 'amber' | 'emerald' | 'sky' }) {
  const tones: Record<string, string> = {
    slate: 'border-slate-200 dark:border-slate-700',
    rose: 'border-rose-300 bg-rose-50/60 dark:bg-rose-950/30',
    amber: 'border-amber-300 bg-amber-50/60 dark:bg-amber-950/30',
    emerald: 'border-emerald-300 bg-emerald-50/50 dark:bg-emerald-950/30',
    sky: 'border-sky-300 bg-sky-50/50 dark:bg-sky-950/30'
  };
  return (
    <div className={`rounded-2xl border bg-white dark:bg-slate-800 p-4 ${tones[tone]}`}>
      <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 text-xs font-semibold">
        {label}
        {icon}
      </div>
      <p className="mt-1.5 text-2xl font-extrabold text-slate-900 dark:text-white tabular-nums">{value}</p>
      {sub && <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{sub}</p>}
    </div>
  );
}

function Sparkline({ points }: { points: number[] }) {
  const max = Math.max(1, ...points);
  return (
    <div className="flex items-end gap-0.5 h-8" aria-hidden="true">
      {points.map((p, i) => (
        <div key={i} className="w-2 rounded-sm bg-sky-500/70" style={{ height: `${Math.max(6, (p / max) * 100)}%` }} />
      ))}
    </div>
  );
}

/** Command Center: kondisi operasional real-time seluruh cabang (dari data sistem, diperbarui tiap 15 detik). */
export default function CommandCenter({ embedded = false }: { embedded?: boolean }) {
  const [scope, setScope] = useState('ALL');
  const { data, error, reload } = useCommandCenter(scope);
  const branches = data?.per_cabang || [];
  const [allBranches, setAllBranches] = useState<Array<{ id: string; name: string }>>([]);
  useEffect(() => {
    fetch('/api/v1/branches')
      .then((r) => r.json())
      .then((d) => setAllBranches((d?.branches || []).map((b: any) => ({ id: b.id, name: b.name }))))
      .catch(() => {});
  }, []);

  return (
    <div className={`space-y-4 ${embedded ? '' : 'max-w-7xl mx-auto p-1'}`}>
      <div className="flex items-center justify-between gap-3 flex-wrap">
        {!embedded && (
          <div>
            <h1 className="text-xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Activity className="w-5 h-5 text-sky-600" /> Command Center
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">Antrean, check-in, bed, dan checkpoint seluruh cabang secara real-time.</p>
          </div>
        )}
        <div className="flex items-center gap-2 ml-auto">
          <select
            value={scope}
            onChange={(e) => setScope(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-sm"
            aria-label="Pilih cabang"
          >
            <option value="ALL">Semua cabang</option>
            {allBranches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
          <button type="button" onClick={reload} className="p-2 rounded-lg border border-slate-300 dark:border-slate-600" aria-label="Muat ulang">
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {error && <p className="text-sm text-rose-600">{error}</p>}
      {!data && !error && <p className="text-sm text-slate-500">Memuat…</p>}

      {data && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
            <Tile icon={<Users className="w-4 h-4" />} label="Antrean hari ini" value={data.ringkasan.antrean.total} sub={`${data.ringkasan.antrean.menunggu} menunggu · ${data.ringkasan.antrean.selesai} selesai`} />
            <Tile icon={<Globe2 className="w-4 h-4" />} label="Booking online" value={data.ringkasan.antrean.online} sub={`${data.ringkasan.antrean.online_belum_datang} belum datang`} tone="sky" />
            <Tile icon={<Activity className="w-4 h-4" />} label="Sudah check-in" value={data.ringkasan.antrean.sudah_checkin} tone="emerald" />
            <Tile icon={<UserPlus className="w-4 h-4" />} label="Pasien baru" value={data.ringkasan.pasien_baru_hari_ini} sub="terdaftar hari ini" />
            <Tile
              icon={<ClipboardList className="w-4 h-4" />}
              label="Checkpoint terbuka"
              value={data.ringkasan.checkpoint_terbuka}
              sub={`${data.ringkasan.eskalasi_pemulihan} eskalasi pemulihan`}
              tone={data.ringkasan.checkpoint_terbuka ? 'amber' : 'slate'}
            />
            <Tile
              icon={<AlertTriangle className="w-4 h-4" />}
              label="Darurat"
              value={data.ringkasan.checkpoint_darurat}
              sub="tanda bahaya menunggu"
              tone={data.ringkasan.checkpoint_darurat ? 'rose' : 'slate'}
            />
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 overflow-x-auto">
            <table className="w-full text-sm min-w-[720px]">
              <thead className="text-left text-xs text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-700">
                <tr>
                  <th className="p-3">Cabang</th>
                  <th className="p-3 text-right">Antrean</th>
                  <th className="p-3 text-right">Menunggu</th>
                  <th className="p-3 text-right">Check-in</th>
                  <th className="p-3 text-right">Online belum datang</th>
                  <th className="p-3 text-right">Bed terisi</th>
                  <th className="p-3">Kunjungan 7 hari</th>
                </tr>
              </thead>
              <tbody>
                {branches.map((b) => (
                  <tr key={b.id} className="border-b border-slate-100 dark:border-slate-700/60 last:border-0">
                    <td className="p-3">
                      <p className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                        <Building2 className="w-3.5 h-3.5 text-slate-400" /> {b.name}
                        {!b.aktif && <span className="text-[10px] font-bold text-slate-500 border border-slate-300 rounded px-1">nonaktif</span>}
                      </p>
                      <p className="text-xs text-slate-500">{b.city}</p>
                    </td>
                    <td className="p-3 text-right tabular-nums font-bold">{b.antrean.total}</td>
                    <td className="p-3 text-right tabular-nums">{b.antrean.menunggu}</td>
                    <td className="p-3 text-right tabular-nums text-emerald-700 dark:text-emerald-400">{b.antrean.sudah_checkin}</td>
                    <td className="p-3 text-right tabular-nums text-amber-700 dark:text-amber-400">{b.antrean.online_belum_datang}</td>
                    <td className="p-3 text-right tabular-nums">
                      {b.bed.tercatat ? (
                        <>
                          {b.bed.terisi}/{b.bed.tercatat}
                        </>
                      ) : (
                        <span className="text-slate-400" title="Belum ada data bed tercatat untuk cabang ini">–</span>
                      )}
                    </td>
                    <td className="p-3">
                      <Sparkline points={b.tren_7_hari.map((t) => t.kunjungan)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-4">
            <h2 className="font-bold text-slate-900 dark:text-white mb-2 flex items-center gap-2">
              <BedDouble className="w-4 h-4 text-slate-400" /> Antrean per poli {scope === 'ALL' ? '(semua cabang)' : ''}
            </h2>
            {data.per_poli.length === 0 ? (
              <p className="text-sm text-slate-500">Belum ada antrean hari ini.</p>
            ) : (
              <ul className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
                {data.per_poli.map((p) => (
                  <li key={p.poli} className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 text-sm">
                    <p className="font-semibold text-slate-900 dark:text-white truncate">{p.poli}</p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {p.total} antrean · {p.menunggu} menunggu · {p.diperiksa + p.dipanggil} dilayani · {p.selesai} selesai
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {data.catatan} Diperbarui {new Date(data.generated_at).toLocaleTimeString('id-ID')} · tanggal {data.tanggal} (WIB).
          </p>
        </>
      )}
    </div>
  );
}
