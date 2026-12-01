import React, { useCallback, useEffect, useState } from 'react';
import { Activity, ArrowRightLeft, Building2, FileBarChart2, MapPin, Plus } from 'lucide-react';
import { GoogleMapsHealthLocator } from '../Common/GoogleMapsHealthLocator';
import CommandCenter, { useCommandCenter } from '../CommandCenter/CommandCenter';
import { useAuth } from '../../contexts/AuthContext';

interface Branch {
  id: string;
  name: string;
  city: string;
  address: string;
  emergencyPhone: string;
  appointmentPhone: string;
  whatsappPhone: string;
  bedsCount: number;
  accreditation: string;
  hours: string;
  aktif: boolean;
}

async function api<T = any>(path: string, method = 'GET', body?: unknown): Promise<{ ok: boolean; data: T & { message?: string } }> {
  try {
    const res = await fetch(path, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok && data?.success !== false, data };
  } catch {
    return { ok: false, data: { message: 'Tidak bisa terhubung ke server.' } as any };
  }
}

function useBranches() {
  const [branches, setBranches] = useState<Branch[]>([]);
  const load = useCallback(async () => {
    const { ok, data } = await api<{ branches: Branch[] }>('/api/v1/branches');
    if (ok) setBranches(data.branches);
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  return { branches, reload: load };
}

const input = 'w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-sm';

export default function MultiBranchSystem() {
  const [activeTab, setActiveTab] = useState('dashboard');
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Multi-Cabang & Command Center</h1>
        <p className="text-gray-500 dark:text-gray-400 text-sm">Operasional real-time seluruh cabang, kelola cabang, pindah pasien antar-cabang, dan laporan konsolidasi.</p>
      </div>
      <div className="bg-white dark:bg-slate-800 rounded-lg border border-gray-200 dark:border-slate-700 shadow-sm overflow-x-auto custom-scrollbar">
        <div className="flex p-1 min-w-max">
          <TabButton active={activeTab === 'dashboard'} onClick={() => setActiveTab('dashboard')} icon={<Activity size={18} />} label="Command Center" />
          <TabButton active={activeTab === 'facilities'} onClick={() => setActiveTab('facilities')} icon={<Building2 size={18} />} label="Cabang" />
          <TabButton active={activeTab === 'maps'} onClick={() => setActiveTab('maps')} icon={<MapPin size={18} />} label="Peta Jaringan" />
          <TabButton active={activeTab === 'transfer'} onClick={() => setActiveTab('transfer')} icon={<ArrowRightLeft size={18} />} label="Pindah Cabang" />
          <TabButton active={activeTab === 'reports'} onClick={() => setActiveTab('reports')} icon={<FileBarChart2 size={18} />} label="Laporan Konsolidasi" />
        </div>
      </div>
      <div>
        {activeTab === 'dashboard' && <CommandCenter embedded />}
        {activeTab === 'facilities' && <BranchManager />}
        {activeTab === 'maps' && (
          <GoogleMapsHealthLocator
            initialQuery="Jaringan MYITARU dan Mitra Kesehatan Terdekat"
            defaultCategory="hospital"
            title="Peta Interaktif Jaringan MYITARU & Cabang"
            subtitle="Lokasi cabang, jarak antar-unit, dan rute rujukan"
          />
        )}
        {activeTab === 'transfer' && <TransferTab />}
        {activeTab === 'reports' && <ReportsTab />}
      </div>
    </div>
  );
}

function TabButton({ active, onClick, icon, label }: { active: boolean; onClick: () => void; icon: React.ReactNode; label: string }) {
  return (
    <button
      onClick={onClick}
      className={`flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
        active ? 'bg-indigo-50 text-indigo-700' : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900'
      }`}
    >
      {icon}
      {label}
    </button>
  );
}

/** Daftar & kelola cabang (admin bisa menambah, mengubah kapasitas, dan menonaktifkan). */
function BranchManager() {
  const { branches, reload } = useBranches();
  const { isAdmin } = useAuth();
  const [form, setForm] = useState({ id: '', name: '', city: '', address: '', bedsCount: '' });
  const [msg, setMsg] = useState('');

  const save = async (b: Branch, patch: Partial<Branch>) => {
    const { ok, data } = await api(`/api/v1/branches/${b.id}`, 'PUT', patch);
    setMsg(ok ? `Cabang ${b.name} diperbarui.` : data.message || 'Gagal menyimpan.');
    reload();
  };
  const add = async () => {
    const { ok, data } = await api('/api/v1/branches', 'POST', { ...form, bedsCount: Number(form.bedsCount) || 0 });
    setMsg(ok ? 'Cabang baru ditambahkan.' : data.message || 'Gagal menambah cabang.');
    if (ok) setForm({ id: '', name: '', city: '', address: '', bedsCount: '' });
    reload();
  };

  return (
    <div className="space-y-4">
      {msg && <p className="text-sm text-indigo-700 dark:text-indigo-300">{msg}</p>}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
        {branches.map((b) => (
          <div key={b.id} className={`rounded-xl border p-4 bg-white dark:bg-slate-800 space-y-2 ${b.aktif ? 'border-gray-200 dark:border-slate-700' : 'border-dashed border-gray-300 opacity-70'}`}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-bold text-gray-900 dark:text-white">{b.name}</p>
                <p className="text-xs text-gray-500 font-mono">
                  {b.id} · {b.city}
                </p>
              </div>
              <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${b.aktif ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-500'}`}>{b.aktif ? 'Aktif' : 'Nonaktif'}</span>
            </div>
            <p className="text-xs text-gray-600 dark:text-gray-300">{b.address}</p>
            <p className="text-xs text-gray-500">{b.hours}</p>
            <p className="text-xs text-gray-500">Kapasitas bed terdaftar: {b.bedsCount}</p>
            {isAdmin && (
              <div className="flex gap-2 pt-1">
                <button type="button" onClick={() => save(b, { aktif: !b.aktif })} className="text-xs font-bold px-3 py-1.5 rounded-lg border border-gray-300 dark:border-slate-600">
                  {b.aktif ? 'Nonaktifkan' : 'Aktifkan'}
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
      {isAdmin && (
        <div className="rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-4 space-y-2">
          <p className="font-bold text-gray-900 dark:text-white flex items-center gap-1.5">
            <Plus className="w-4 h-4" /> Tambah cabang
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
            <input className={input} placeholder="Kode (mis. MYI-BDG)" value={form.id} onChange={(e) => setForm({ ...form, id: e.target.value })} />
            <input className={input} placeholder="Nama cabang" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <input className={input} placeholder="Kota" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
            <input className={input} placeholder="Alamat" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
            <input className={input} placeholder="Jumlah bed" inputMode="numeric" value={form.bedsCount} onChange={(e) => setForm({ ...form, bedsCount: e.target.value })} />
          </div>
          <button type="button" onClick={add} disabled={!form.id || !form.name} className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-bold disabled:opacity-50">
            Simpan Cabang
          </button>
        </div>
      )}
    </div>
  );
}

interface AptRow {
  id: string;
  pasien_nama: string;
  no_rm: string;
  poli: string;
  tanggal: string;
  nomor_antrian: string;
  status: string;
  cabang_id?: string;
  riwayat_cabang?: Array<{ dari: string; ke: string; alasan: string; oleh: string; pada: string }>;
}

/** Pindahkan janji temu pasien ke cabang lain (mis. poli penuh, alat tidak tersedia). */
function TransferTab() {
  const { branches } = useBranches();
  const [apts, setApts] = useState<AptRow[]>([]);
  const [sel, setSel] = useState({ appointment_id: '', ke_cabang: '', alasan: '' });
  const [msg, setMsg] = useState('');
  const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);

  const load = useCallback(async () => {
    const { ok, data } = await api<{ data: AptRow[] }>(`/api/v1/appointments?tanggal=${today}`);
    if (ok) setApts((data.data || []).filter((a) => a.status !== 'Selesai' && a.status !== 'Dibatalkan'));
  }, [today]);
  useEffect(() => {
    load();
  }, [load]);

  const name = (id?: string) => branches.find((b) => b.id === (id || 'MYI-JKT'))?.name || id || 'MYI-JKT';
  const submit = async () => {
    const { ok, data } = await api('/api/v1/branches/transfer', 'POST', sel);
    setMsg(ok ? 'Pasien berhasil dipindahkan.' : data.message || 'Gagal memindahkan.');
    if (ok) setSel({ appointment_id: '', ke_cabang: '', alasan: '' });
    load();
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-4 space-y-2">
        <p className="font-bold text-gray-900 dark:text-white">Pindahkan antrean hari ini ke cabang lain</p>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
          <select className={input} value={sel.appointment_id} onChange={(e) => setSel({ ...sel, appointment_id: e.target.value })}>
            <option value="">Pilih pasien / antrean…</option>
            {apts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.nomor_antrian} · {a.pasien_nama} · {a.poli} ({name(a.cabang_id)})
              </option>
            ))}
          </select>
          <select className={input} value={sel.ke_cabang} onChange={(e) => setSel({ ...sel, ke_cabang: e.target.value })}>
            <option value="">Cabang tujuan…</option>
            {branches.filter((b) => b.aktif).map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
          <input className={input} placeholder="Alasan (mis. alat CT scan tersedia di cabang tujuan)" value={sel.alasan} onChange={(e) => setSel({ ...sel, alasan: e.target.value })} />
        </div>
        <button type="button" onClick={submit} disabled={!sel.appointment_id || !sel.ke_cabang} className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-bold disabled:opacity-50">
          Pindahkan
        </button>
        {msg && <p className="text-sm text-indigo-700 dark:text-indigo-300">{msg}</p>}
      </div>
      <div className="rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-4">
        <p className="font-bold text-gray-900 dark:text-white mb-2">Riwayat pemindahan hari ini</p>
        {apts.filter((a) => a.riwayat_cabang?.length).length === 0 ? (
          <p className="text-sm text-gray-500">Belum ada pemindahan.</p>
        ) : (
          <ul className="space-y-1.5 text-sm">
            {apts
              .filter((a) => a.riwayat_cabang?.length)
              .flatMap((a) => (a.riwayat_cabang || []).map((r, i) => ({ a, r, i })))
              .map(({ a, r, i }) => (
                <li key={`${a.id}-${i}`} className="text-gray-700 dark:text-gray-300">
                  <strong>{a.nomor_antrian}</strong> {a.pasien_nama}: {name(r.dari)} → {name(r.ke)} · {r.alasan} · {r.oleh}
                </li>
              ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/** Laporan konsolidasi 7 hari per cabang (dari data kunjungan sistem). */
function ReportsTab() {
  const { data, error } = useCommandCenter('ALL', 60000);
  if (error) return <p className="text-sm text-rose-600">{error}</p>;
  if (!data) return <p className="text-sm text-gray-500">Memuat…</p>;
  const days = data.per_cabang[0]?.tren_7_hari.map((t) => t.tanggal) || [];
  const total = (idx: number) => data.per_cabang.reduce((s, b) => s + (b.tren_7_hari[idx]?.kunjungan || 0), 0);
  return (
    <div className="rounded-xl border border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 overflow-x-auto">
      <table className="w-full text-sm min-w-[720px]">
        <thead className="text-xs text-gray-500 border-b border-gray-200 dark:border-slate-700">
          <tr>
            <th className="p-3 text-left">Cabang</th>
            {days.map((d) => (
              <th key={d} className="p-3 text-right font-mono">
                {d.slice(5)}
              </th>
            ))}
            <th className="p-3 text-right">Total 7 hari</th>
          </tr>
        </thead>
        <tbody>
          {data.per_cabang.map((b) => (
            <tr key={b.id} className="border-b border-gray-100 dark:border-slate-700/60">
              <td className="p-3 font-semibold text-gray-900 dark:text-white">{b.name}</td>
              {b.tren_7_hari.map((t) => (
                <td key={t.tanggal} className="p-3 text-right tabular-nums">
                  {t.kunjungan}
                </td>
              ))}
              <td className="p-3 text-right tabular-nums font-bold">{b.tren_7_hari.reduce((s, t) => s + t.kunjungan, 0)}</td>
            </tr>
          ))}
          <tr className="font-bold">
            <td className="p-3">Semua cabang</td>
            {days.map((d, i) => (
              <td key={d} className="p-3 text-right tabular-nums">
                {total(i)}
              </td>
            ))}
            <td className="p-3 text-right tabular-nums">{days.reduce((s, _d, i) => s + total(i), 0)}</td>
          </tr>
        </tbody>
      </table>
      <p className="text-[11px] text-gray-500 p-3">Jumlah kunjungan (tanpa yang dibatalkan) per tanggal kunjungan, dari data antrean sistem.</p>
    </div>
  );
}
