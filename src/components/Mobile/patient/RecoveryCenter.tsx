import React, { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { AlertTriangle, Bell, HeartPulse, Sparkles, Trash2, X } from 'lucide-react';
import { patientApi, cardClass, inputClass, labelClass, primaryBtn, ghostBtn, todayJakarta } from './api';

interface Visit {
  id: string;
  poli: string;
  dokter: string;
  tanggal: string;
}
interface Report {
  id: string;
  appointment_id: string;
  kondisi: string;
  skala: number;
  ringkasan: string;
  ai_generated: boolean;
  perlu_perhatian: boolean;
  pesan: string;
  red_flags: Array<{ label: string }>;
  balasan: { aksi: string; catatan: string | null; oleh: string | null; pada: string | null } | null;
  sent_at: string | null;
}
interface Guide {
  ringkasan: string;
  aturan_obat: Array<{ obat: string; cara: string }>;
  tanda_waspada: string[];
  kontrol: string;
  ai_generated: boolean;
}
interface Reminder {
  id: string;
  obat: string;
  dosis: string;
  jam: string[];
  sampai: string;
  diminum_hari_ini: string[];
}

const EFEK = ['Mual', 'Pusing', 'Mengantuk', 'Diare', 'Ruam / gatal', 'Bengkak', 'Sesak'];
const AKSI_LABEL: Record<string, string> = {
  kontrol: '📅 Dijadwalkan kontrol / tindak lanjut',
  edukasi: '📘 Catatan edukasi dari tim klinik',
  selesai: '✓ Ditinjau, lanjutkan pemantauan mandiri'
};

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-[80] bg-slate-900/50 flex items-end sm:items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true">
      <div className="bg-white w-full sm:max-w-lg max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <h3 className="text-base font-extrabold text-slate-900">{title}</h3>
          <button type="button" onClick={onClose} className="p-2 rounded-lg hover:bg-slate-100" aria-label="Tutup">
            <X className="w-4 h-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** Pemulihan pasca-kunjungan (panduan pulang, laporan kondisi) + pengingat obat. */
export function RecoveryCenter({ token }: { token: string | null }) {
  const [visits, setVisits] = useState<Visit[]>([]);
  const [reports, setReports] = useState<Report[]>([]);
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [saran, setSaran] = useState<Array<{ obat: string; dosis: string; aturan: string }>>([]);
  const [guideFor, setGuideFor] = useState<Visit | null>(null);
  const [guide, setGuide] = useState<Guide | null>(null);
  const [guideConsent, setGuideConsent] = useState(false);
  const [reportFor, setReportFor] = useState<Visit | null>(null);
  const [form, setForm] = useState({ kondisi: '', skala: 3, efek: [] as string[], catatan: '', consent: false });
  const [draft, setDraft] = useState<Report | null>(null);
  const [busy, setBusy] = useState(false);
  const [remForm, setRemForm] = useState({ obat: '', dosis: '', jam: '08:00, 20:00', sampai: todayJakarta() });

  const load = useCallback(async () => {
    if (!token) return;
    const [r1, r2] = await Promise.all([patientApi('/api/patient/recovery', token), patientApi('/api/patient/reminders', token)]);
    if (r1.ok) {
      setVisits(r1.data.visits || []);
      setReports(r1.data.reports || []);
    }
    if (r2.ok) {
      setReminders(r2.data.reminders || []);
      setSaran(r2.data.saran || []);
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  const openGuide = async (v: Visit, consent: boolean) => {
    setBusy(true);
    const { ok, data } = await patientApi('/api/patient/recovery/guide', token, { method: 'POST', body: { appointment_id: v.id, consent_ai: consent } });
    setBusy(false);
    if (!ok) return toast.error(data.message || 'Panduan gagal dimuat.');
    setGuide(data.guide);
  };

  const submitReport = async () => {
    if (!reportFor || !form.kondisi) return toast.error('Pilih kondisi Anda.');
    setBusy(true);
    const { ok, data } = await patientApi('/api/patient/recovery/report', token, {
      method: 'POST',
      body: { appointment_id: reportFor.id, kondisi: form.kondisi, skala: form.skala, efek_samping: form.efek, catatan: form.catatan, consent_ai: form.consent }
    });
    setBusy(false);
    if (!ok) return toast.error(data.message || 'Laporan gagal dibuat.');
    setDraft(data.report);
  };

  const confirmReport = async () => {
    if (!draft) return;
    setBusy(true);
    const { ok, data } = await patientApi(`/api/patient/recovery/report/${draft.id}/confirm`, token, { method: 'POST', body: { ringkasan: draft.ringkasan } });
    setBusy(false);
    if (!ok) return toast.error(data.message || 'Laporan gagal dikirim.');
    toast.success(data.report.perlu_perhatian ? 'Laporan dikirim ke tim klinik.' : 'Laporan tersimpan. Kondisi stabil.');
    setReportFor(null);
    setDraft(null);
    setForm({ kondisi: '', skala: 3, efek: [], catatan: '', consent: false });
    load();
  };

  const addReminder = async () => {
    const jam = remForm.jam.split(/[,\s]+/).map((x) => x.trim()).filter(Boolean);
    const { ok, data } = await patientApi('/api/patient/reminders', token, { method: 'POST', body: { ...remForm, jam } });
    if (!ok) return toast.error(data.message || 'Pengingat gagal dibuat.');
    toast.success('Pengingat obat aktif. Pesan WhatsApp dikirim di jam yang dipilih.');
    setRemForm({ obat: '', dosis: '', jam: '08:00, 20:00', sampai: todayJakarta() });
    load();
  };

  const toggleTaken = async (r: Reminder, jam: string) => {
    const undo = r.diminum_hari_ini.includes(jam);
    const { ok, data } = await patientApi(`/api/patient/reminders/${r.id}/taken`, token, { method: 'POST', body: { jam, undo } });
    if (ok) setReminders((list) => list.map((x) => (x.id === r.id ? data.reminder : x)));
  };

  const removeReminder = async (id: string) => {
    const { ok } = await patientApi(`/api/patient/reminders/${id}`, token, { method: 'DELETE' });
    if (ok) setReminders((list) => list.filter((x) => x.id !== id));
  };

  return (
    <div className="space-y-4">
      {/* Pemulihan */}
      <div className={cardClass}>
        <div className="flex items-center gap-2 pb-2.5 border-b border-slate-100">
          <HeartPulse className="w-4 h-4 text-[#0B3D91]" />
          <h3 className="text-sm font-extrabold text-slate-900">Pemulihan Setelah Kunjungan</h3>
        </div>
        {visits.length === 0 ? (
          <p className="text-xs text-slate-500">Belum ada kunjungan yang selesai.</p>
        ) : (
          <ul className="space-y-2.5">
            {visits.map((v) => {
              const last = reports.find((r) => r.appointment_id === v.id);
              return (
                <li key={v.id} className="rounded-xl border border-slate-200 p-3 space-y-2">
                  <p className="text-sm font-bold text-slate-900">
                    {v.poli} <span className="font-normal text-slate-500">· {v.tanggal}</span>
                  </p>
                  {last && (
                    <div className="text-xs rounded-lg bg-slate-50 border border-slate-200 p-2 space-y-1">
                      <p className="text-slate-600">Laporan terakhir: {last.ringkasan}</p>
                      {last.balasan ? (
                        <p className="text-emerald-700 font-semibold">
                          {AKSI_LABEL[last.balasan.aksi] || 'Sudah ditinjau'}
                          {last.balasan.catatan ? `: ${last.balasan.catatan}` : ''}
                        </p>
                      ) : (
                        <p className="text-slate-500">{last.perlu_perhatian ? 'Menunggu tinjauan tim klinik.' : 'Tercatat stabil.'}</p>
                      )}
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className={ghostBtn}
                      onClick={() => {
                        setGuideFor(v);
                        setGuide(null);
                      }}
                    >
                      Panduan Pulang
                    </button>
                    <button type="button" className={`${ghostBtn} !border-[#0B3D91] !text-[#0B3D91]`} onClick={() => setReportFor(v)}>
                      Lapor Kondisi
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Pengingat obat */}
      <div className={cardClass}>
        <div className="flex items-center gap-2 pb-2.5 border-b border-slate-100">
          <Bell className="w-4 h-4 text-[#0B3D91]" />
          <h3 className="text-sm font-extrabold text-slate-900">Pengingat Minum Obat</h3>
        </div>
        {reminders.map((r) => (
          <div key={r.id} className="rounded-xl border border-slate-200 p-3 space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-900 truncate">{r.obat}</p>
                <p className="text-[11px] text-slate-500">
                  {r.dosis ? `${r.dosis} · ` : ''}sampai {r.sampai}
                </p>
              </div>
              <button type="button" onClick={() => removeReminder(r.id)} className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg" aria-label="Hapus pengingat">
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {r.jam.map((j) => {
                const done = r.diminum_hari_ini.includes(j);
                return (
                  <button
                    key={j}
                    type="button"
                    onClick={() => toggleTaken(r, j)}
                    className={`text-xs font-bold px-2.5 py-1.5 rounded-lg border ${done ? 'bg-emerald-50 border-emerald-300 text-emerald-700' : 'border-slate-300 text-slate-700'}`}
                  >
                    {done ? '✓ ' : ''}
                    {j}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
        <div className="space-y-2 pt-1">
          {saran.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {saran.map((s) => (
                <button key={s.obat} type="button" className={ghostBtn} onClick={() => setRemForm((f) => ({ ...f, obat: s.obat, dosis: s.dosis || '' }))}>
                  + {s.obat}
                </button>
              ))}
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <input className={inputClass} placeholder="Nama obat" value={remForm.obat} onChange={(e) => setRemForm({ ...remForm, obat: e.target.value })} />
            <input className={inputClass} placeholder="Dosis (mis. 1 tablet)" value={remForm.dosis} onChange={(e) => setRemForm({ ...remForm, dosis: e.target.value })} />
            <input className={inputClass} placeholder="Jam: 08:00, 20:00" value={remForm.jam} onChange={(e) => setRemForm({ ...remForm, jam: e.target.value })} />
            <input type="date" className={inputClass} min={todayJakarta()} value={remForm.sampai} onChange={(e) => setRemForm({ ...remForm, sampai: e.target.value })} />
          </div>
          <button type="button" className={`${primaryBtn} w-full`} disabled={!remForm.obat} onClick={addReminder}>
            Aktifkan Pengingat
          </button>
          <p className="text-[11px] text-slate-500">Pengingat dikirim lewat WhatsApp ke nomor di profil Anda. Ikuti aturan dari dokter/apoteker.</p>
        </div>
      </div>

      {guideFor && (
        <Modal title={`Panduan Pulang · ${guideFor.poli}`} onClose={() => setGuideFor(null)}>
          {!guide ? (
            <div className="space-y-3">
              <label className="flex items-start gap-2 text-xs text-slate-700">
                <input type="checkbox" className="mt-0.5" checked={guideConsent} onChange={(e) => setGuideConsent(e.target.checked)} />
                <span>Jelaskan dengan bahasa sederhana menggunakan AI (Google Gemini). Tanpa centang, panduan ditampilkan apa adanya.</span>
              </label>
              <button type="button" className={`${primaryBtn} w-full`} disabled={busy} onClick={() => openGuide(guideFor, guideConsent)}>
                {busy ? 'Menyiapkan…' : 'Tampilkan Panduan'}
              </button>
            </div>
          ) : (
            <div className="space-y-3 text-sm">
              {guide.ai_generated && (
                <p className="text-[11px] text-indigo-700 flex items-center gap-1">
                  <Sparkles className="w-3.5 h-3.5" /> Disederhanakan AI dari catatan dokter. Bila ragu, ikuti etiket obat & tanyakan apoteker.
                </p>
              )}
              <p className="text-slate-800">{guide.ringkasan}</p>
              {guide.aturan_obat.length > 0 && (
                <div>
                  <p className="text-xs font-bold text-slate-500 mb-1">Cara minum obat</p>
                  <ul className="space-y-1">
                    {guide.aturan_obat.map((o) => (
                      <li key={o.obat} className="text-xs">
                        <strong>{o.obat}</strong> — {o.cara}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <p className="text-xs">
                <strong>Kontrol:</strong> {guide.kontrol}
              </p>
              <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-800">
                <p className="font-bold mb-1">Segera ke IGD / hubungi 119 bila:</p>
                <ul className="list-disc pl-4 space-y-0.5">
                  {guide.tanda_waspada.map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </Modal>
      )}

      {reportFor && (
        <Modal
          title={`Lapor Kondisi · ${reportFor.poli}`}
          onClose={() => {
            setReportFor(null);
            setDraft(null);
          }}
        >
          {!draft ? (
            <div className="space-y-3">
              <div>
                <p className={labelClass}>Bagaimana kondisi Anda dibanding saat kunjungan?</p>
                <div className="grid grid-cols-3 gap-2">
                  {(['membaik', 'sama', 'memburuk'] as const).map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setForm({ ...form, kondisi: k })}
                      className={`py-2 rounded-xl border text-xs font-bold capitalize ${form.kondisi === k ? 'border-[#0B3D91] bg-blue-50 text-[#0B3D91]' : 'border-slate-300 text-slate-700'}`}
                    >
                      {k}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className={labelClass}>Berat keluhan saat ini: {form.skala}/10</label>
                <input type="range" min={0} max={10} value={form.skala} onChange={(e) => setForm({ ...form, skala: Number(e.target.value) })} className="w-full" />
              </div>
              <div>
                <p className={labelClass}>Efek samping obat (bila ada)</p>
                <div className="flex flex-wrap gap-1.5">
                  {EFEK.map((e) => {
                    const on = form.efek.includes(e);
                    return (
                      <button
                        key={e}
                        type="button"
                        onClick={() => setForm({ ...form, efek: on ? form.efek.filter((x) => x !== e) : [...form.efek, e] })}
                        className={`text-xs px-2.5 py-1.5 rounded-lg border ${on ? 'border-amber-400 bg-amber-50 text-amber-800 font-bold' : 'border-slate-300 text-slate-700'}`}
                      >
                        {e}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div>
                <label className={labelClass}>Ceritakan perkembangan Anda</label>
                <textarea rows={3} className={inputClass} value={form.catatan} onChange={(e) => setForm({ ...form, catatan: e.target.value })} maxLength={800} />
              </div>
              <label className="flex items-start gap-2 text-xs text-slate-700">
                <input type="checkbox" className="mt-0.5" checked={form.consent} onChange={(e) => setForm({ ...form, consent: e.target.checked })} />
                <span>Rangkum laporan saya dengan AI (Google Gemini) untuk tim klinik.</span>
              </label>
              <button type="button" className={`${primaryBtn} w-full`} disabled={busy || !form.kondisi} onClick={submitReport}>
                {busy ? 'Menyiapkan…' : 'Periksa Laporan'}
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {draft.red_flags.length > 0 && (
                <div role="alert" className="rounded-xl border border-rose-300 bg-rose-50 p-3 flex gap-2 text-xs text-rose-800">
                  <AlertTriangle className="w-5 h-5 shrink-0" />
                  <p className="font-bold">{draft.pesan}</p>
                </div>
              )}
              <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-xl p-3">
                <strong>Periksa sebelum dikirim.</strong> {draft.ai_generated ? 'Ringkasan disusun AI dan bisa keliru.' : ''} Perbaiki bila perlu.
              </p>
              <textarea rows={3} className={inputClass} value={draft.ringkasan} onChange={(e) => setDraft({ ...draft, ringkasan: e.target.value })} />
              {!draft.red_flags.length && <p className="text-xs text-slate-600">{draft.pesan}</p>}
              <div className="flex gap-2 justify-end">
                <button type="button" className={ghostBtn} onClick={() => setDraft(null)}>
                  Edit Ulang
                </button>
                <button type="button" className={primaryBtn} disabled={busy} onClick={confirmReport}>
                  {busy ? 'Mengirim…' : 'Kirim Laporan ke Klinik'}
                </button>
              </div>
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}
