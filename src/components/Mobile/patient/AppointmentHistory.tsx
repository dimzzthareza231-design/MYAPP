import React, { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { History } from 'lucide-react';
import { patientApi, cardClass, inputClass, ghostBtn, primaryBtn, todayJakarta } from './api';
import { PreVisitIntake } from './PreVisitIntake';

interface Appointment {
  id: string;
  poli: string;
  dokter: string;
  tanggal: string;
  jam_praktek: string;
  nomor_antrian: string;
  status: string;
  keluhan?: string;
  bisa_diubah: boolean;
}

const STATUS_STYLE: Record<string, string> = {
  Menunggu: 'bg-amber-50 text-amber-700 border-amber-200',
  Panggil: 'bg-blue-50 text-blue-700 border-blue-200',
  Diperiksa: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  Selesai: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Dibatalkan: 'bg-slate-100 text-slate-500 border-slate-200'
};

/** Riwayat & janji temu pasien: daftar kunjungan, batalkan, atau pindah tanggal. */
export function AppointmentHistory({ token, refreshKey = 0, onChanged }: { token: string | null; refreshKey?: number; onChanged?: () => void }) {
  const [items, setItems] = useState<Appointment[] | null>(null);
  const [error, setError] = useState('');
  const [rescheduleId, setRescheduleId] = useState<string | null>(null);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  const [newDate, setNewDate] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [intakeFor, setIntakeFor] = useState<Appointment | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    const { ok, data } = await patientApi<{ appointments: Appointment[] }>('/api/patient/appointments', token);
    if (ok) {
      setItems(data.appointments);
      setError('');
    } else setError(data.message || 'Riwayat janji temu gagal dimuat.');
  }, [token]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const act = async (id: string, path: 'cancel' | 'reschedule', body?: unknown) => {
    setBusyId(id);
    const { ok, data } = await patientApi(`/api/patient/appointments/${id}/${path}`, token, { method: 'POST', body: body ?? {} });
    setBusyId(null);
    if (!ok) {
      toast.error(data.message || 'Permintaan gagal.');
      return;
    }
    toast.success(data.message || 'Berhasil.');
    if ((data as any).whatsapp?.sent) toast.success('Konfirmasi dikirim ke WhatsApp Anda.');
    setRescheduleId(null);
    setConfirmCancelId(null);
    await load();
    onChanged?.();
  };

  return (
    <div className={cardClass}>
      <div className="flex items-center gap-2 pb-2.5 border-b border-slate-100">
        <History className="w-4 h-4 text-[#0B3D91]" />
        <h3 className="text-sm font-extrabold text-slate-900">Riwayat & Janji Temu</h3>
      </div>
      {error && <p className="text-xs text-rose-600">{error}</p>}
      {!items && !error && <p className="text-xs text-slate-500">Memuat riwayat…</p>}
      {items && items.length === 0 && <p className="text-xs text-slate-500">Belum ada janji temu.</p>}
      <ul className="space-y-2.5">
        {items?.map((a) => (
          <li key={a.id} className="rounded-xl border border-slate-200 p-3.5 space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-900 truncate">{a.poli}</p>
                <p className="text-xs text-slate-500 truncate">{a.dokter}</p>
              </div>
              <span className={`shrink-0 text-[11px] font-bold px-2 py-0.5 rounded-full border ${STATUS_STYLE[a.status] || STATUS_STYLE.Menunggu}`}>
                {a.status}
              </span>
            </div>
            <p className="text-xs text-slate-700">
              <span className="font-mono font-bold">{a.nomor_antrian}</span> · {a.tanggal} · {a.jam_praktek}
            </p>
            {a.keluhan && <p className="text-xs text-slate-500">Keluhan: {a.keluhan}</p>}

            {a.bisa_diubah && rescheduleId !== a.id && confirmCancelId !== a.id && (
              <div className="flex flex-wrap gap-2 pt-1">
                <button type="button" className={`${ghostBtn} !border-[#0B3D91] !text-[#0B3D91]`} onClick={() => setIntakeFor(a)}>
                  Pre-Visit Check-in
                </button>
                <button
                  type="button"
                  className={ghostBtn}
                  onClick={() => {
                    setRescheduleId(a.id);
                    setNewDate(a.tanggal);
                  }}
                >
                  Ubah Jadwal
                </button>
                <button type="button" className={`${ghostBtn} hover:!border-rose-500 hover:!text-rose-600`} onClick={() => setConfirmCancelId(a.id)}>
                  Batalkan
                </button>
              </div>
            )}

            {rescheduleId === a.id && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <input type="date" min={todayJakarta()} value={newDate} onChange={(e) => setNewDate(e.target.value)} className={`${inputClass} !w-auto`} />
                <button type="button" disabled={busyId === a.id || !newDate} className={primaryBtn} onClick={() => act(a.id, 'reschedule', { tanggal: newDate })}>
                  Simpan
                </button>
                <button type="button" className={ghostBtn} onClick={() => setRescheduleId(null)}>
                  Batal
                </button>
              </div>
            )}

            {confirmCancelId === a.id && (
              <div className="rounded-lg bg-rose-50 border border-rose-200 p-2.5 space-y-2">
                <p className="text-xs text-rose-700 font-semibold">Batalkan antrean {a.nomor_antrian}? Tindakan ini tidak bisa diurungkan.</p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={busyId === a.id}
                    className="inline-flex items-center justify-center rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs font-bold px-3 py-2 min-h-[36px] cursor-pointer"
                    onClick={() => act(a.id, 'cancel')}
                  >
                    Ya, batalkan
                  </button>
                  <button type="button" className={ghostBtn} onClick={() => setConfirmCancelId(null)}>
                    Tidak
                  </button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
      {intakeFor && <PreVisitIntake token={token} appointment={intakeFor} onClose={() => setIntakeFor(null)} />}
    </div>
  );
}
