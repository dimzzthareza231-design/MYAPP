import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { AlertTriangle, ClipboardCheck, Sparkles, X } from 'lucide-react';
import { patientApi, inputClass, labelClass, primaryBtn, ghostBtn } from './api';

interface Brief {
  keluhan_utama: string;
  durasi: string;
  gejala_penyerta: string[];
  obat_dikonsumsi: string[];
  alergi_dilaporkan: string;
  riwayat_relevan: string;
  pertanyaan_pasien: string;
  ringkasan_pasien: string;
}

interface Intake {
  id: string;
  status: 'tanya' | 'draf' | 'dikirim' | 'dilewati';
  consent_ai: boolean;
  keluhan: string;
  questions: string[];
  brief: Brief | null;
  red_flags: Array<{ kode: string; label: string }>;
  red_flag_message: string | null;
  ai_generated: boolean;
  sent_at: string | null;
  reviewed: boolean;
}

function RedFlagBanner({ intake }: { intake: Intake | null }) {
  if (!intake?.red_flags?.length) return null;
  return (
    <div role="alert" className="rounded-xl border border-rose-300 bg-rose-50 p-3.5 flex gap-2.5">
      <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
      <div className="text-xs text-rose-800 space-y-1">
        <p className="font-extrabold">{intake.red_flag_message}</p>
        <p>Terdeteksi: {intake.red_flags.map((r) => r.label).join(', ')}.</p>
        <p className="font-mono font-bold">IGD 24 jam · 119 / 112</p>
      </div>
    </div>
  );
}

/** Pre-visit check-in: keluhan → pertanyaan lanjutan → konfirmasi ringkasan (Checkpoint Pasien 1). */
export function PreVisitIntake({
  token,
  appointment,
  onClose
}: {
  token: string | null;
  appointment: { id: string; poli: string; dokter: string; tanggal: string; keluhan?: string };
  onClose: () => void;
}) {
  const [intake, setIntake] = useState<Intake | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [keluhan, setKeluhan] = useState(appointment.keluhan || '');
  const [consent, setConsent] = useState(false);
  const [answers, setAnswers] = useState<string[]>([]);
  const [obat, setObat] = useState('');
  const [catatan, setCatatan] = useState('');
  const [edit, setEdit] = useState<Brief | null>(null);

  useEffect(() => {
    patientApi<{ intake: Intake | null }>(`/api/patient/intake?appointment_id=${encodeURIComponent(appointment.id)}`, token).then(({ ok, data }) => {
      if (ok && data.intake && data.intake.status !== 'dilewati') {
        setIntake(data.intake);
        setKeluhan(data.intake.keluhan);
        setAnswers(data.intake.questions.map(() => ''));
        if (data.intake.brief) setEdit(data.intake.brief);
      }
      setLoading(false);
    });
  }, [appointment.id, token]);

  const start = async () => {
    setBusy(true);
    const { ok, data } = await patientApi<{ intake: Intake }>('/api/patient/intake/start', token, {
      method: 'POST',
      body: { appointment_id: appointment.id, keluhan, consent_ai: consent }
    });
    setBusy(false);
    if (!ok) return toast.error(data.message || 'Gagal memulai pre-visit check-in.');
    setIntake(data.intake);
    setAnswers(data.intake.questions.map(() => ''));
  };

  const submitAnswers = async () => {
    if (!intake) return;
    setBusy(true);
    const { ok, data } = await patientApi<{ intake: Intake }>(`/api/patient/intake/${intake.id}/answers`, token, {
      method: 'POST',
      body: { answers, obat, catatan }
    });
    setBusy(false);
    if (!ok) return toast.error(data.message || 'Ringkasan gagal dibuat.');
    setIntake(data.intake);
    setEdit(data.intake.brief);
  };

  const confirm = async () => {
    if (!intake || !edit) return;
    setBusy(true);
    const { ok, data } = await patientApi<{ intake: Intake }>(`/api/patient/intake/${intake.id}/confirm`, token, {
      method: 'POST',
      body: { edits: edit }
    });
    setBusy(false);
    if (!ok) return toast.error(data.message || 'Ringkasan gagal dikirim.');
    setIntake(data.intake);
    toast.success('Ringkasan terkirim ke klinik.');
  };

  const skip = async () => {
    if (intake) await patientApi(`/api/patient/intake/${intake.id}/skip`, token, { method: 'POST' });
    toast('Dilewati. Keluhan akan dicatat petugas di klinik.');
    onClose();
  };

  const setField = (k: keyof Brief, v: string) =>
    setEdit((e) => (e ? { ...e, [k]: k === 'gejala_penyerta' || k === 'obat_dikonsumsi' ? v.split(',').map((x) => x.trim()) : v } : e));

  return (
    <div className="fixed inset-0 z-[80] bg-slate-900/50 flex items-end sm:items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true">
      <div className="bg-white w-full sm:max-w-lg max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-bold text-[#0B3D91] flex items-center gap-1.5">
              <ClipboardCheck className="w-4 h-4" /> Pre-Visit Check-in
            </p>
            <h3 className="text-base font-extrabold text-slate-900">
              {appointment.poli} · {appointment.tanggal}
            </h3>
            <p className="text-xs text-slate-500">{appointment.dokter}</p>
          </div>
          <button type="button" onClick={onClose} className="p-2 rounded-lg hover:bg-slate-100" aria-label="Tutup">
            <X className="w-4 h-4" />
          </button>
        </div>

        <RedFlagBanner intake={intake} />

        {loading ? (
          <p className="text-sm text-slate-500">Memuat…</p>
        ) : !intake ? (
          <div className="space-y-3">
            <p className="text-xs text-slate-600">
              Ceritakan keluhan Anda sebelum datang agar tenaga kesehatan bisa bersiap. Ini <strong>bukan diagnosis</strong>.
            </p>
            <div>
              <label className={labelClass}>Keluhan utama</label>
              <textarea rows={3} className={inputClass} value={keluhan} onChange={(e) => setKeluhan(e.target.value)} maxLength={800} placeholder="mis. Batuk berdahak dan demam sejak 3 hari" />
            </div>
            <label className="flex items-start gap-2 text-xs text-slate-700">
              <input type="checkbox" className="mt-0.5" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
              <span>
                Saya setuju keluhan saya diproses AI (Google Gemini) untuk menyusun pertanyaan dan ringkasan bagi tenaga kesehatan. Tanpa persetujuan, formulir baku dipakai.
              </span>
            </label>
            <div className="flex gap-2 justify-end">
              <button type="button" className={ghostBtn} onClick={skip}>
                Lewati (isi di klinik)
              </button>
              <button type="button" className={primaryBtn} disabled={busy || keluhan.trim().length < 3} onClick={start}>
                {busy ? 'Menyiapkan…' : 'Lanjut'}
              </button>
            </div>
          </div>
        ) : intake.status === 'tanya' ? (
          <div className="space-y-3">
            {intake.ai_generated && (
              <p className="text-[11px] text-indigo-700 flex items-center gap-1">
                <Sparkles className="w-3.5 h-3.5" /> Pertanyaan disusun AI berdasarkan keluhan Anda.
              </p>
            )}
            {intake.questions.map((q, idx) => (
              <div key={idx}>
                <label className={labelClass}>{q}</label>
                <input className={inputClass} value={answers[idx] || ''} onChange={(e) => setAnswers((a) => a.map((x, i) => (i === idx ? e.target.value : x)))} maxLength={400} />
              </div>
            ))}
            <div>
              <label className={labelClass}>Obat yang dibawa / sedang diminum</label>
              <input className={inputClass} value={obat} onChange={(e) => setObat(e.target.value)} placeholder="mis. Paracetamol 500 mg" maxLength={300} />
            </div>
            <div>
              <label className={labelClass}>Catatan lain untuk dokter (opsional)</label>
              <textarea rows={2} className={inputClass} value={catatan} onChange={(e) => setCatatan(e.target.value)} maxLength={400} />
            </div>
            <div className="flex gap-2 justify-end">
              <button type="button" className={ghostBtn} onClick={skip}>
                Lewati
              </button>
              <button type="button" className={primaryBtn} disabled={busy} onClick={submitAnswers}>
                {busy ? 'Menyusun ringkasan…' : 'Buat Ringkasan'}
              </button>
            </div>
          </div>
        ) : intake.status === 'draf' && edit ? (
          <div className="space-y-3">
            <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900">
              <strong>Periksa sebelum dikirim.</strong> {intake.ai_generated ? 'Ringkasan ini disusun AI dari jawaban Anda dan bisa keliru.' : 'Ringkasan disusun dari jawaban Anda.'} Perbaiki bagian yang tidak tepat.
            </div>
            <p className="text-sm text-slate-800 bg-slate-50 rounded-xl p-3 border border-slate-200">{edit.ringkasan_pasien}</p>
            {(
              [
                ['keluhan_utama', 'Keluhan utama'],
                ['durasi', 'Sejak kapan'],
                ['gejala_penyerta', 'Keluhan lain (pisahkan koma)'],
                ['obat_dikonsumsi', 'Obat yang diminum (pisahkan koma)'],
                ['alergi_dilaporkan', 'Alergi'],
                ['pertanyaan_pasien', 'Pertanyaan untuk dokter']
              ] as Array<[keyof Brief, string]>
            ).map(([k, label]) => (
              <div key={k}>
                <label className={labelClass}>{label}</label>
                <input
                  className={inputClass}
                  value={Array.isArray(edit[k]) ? (edit[k] as string[]).join(', ') : (edit[k] as string)}
                  onChange={(e) => setField(k, e.target.value)}
                />
              </div>
            ))}
            <div className="flex flex-wrap gap-2 justify-end">
              <button type="button" className={ghostBtn} onClick={skip}>
                Lewati
              </button>
              <button type="button" className={ghostBtn} onClick={() => setIntake({ ...intake, status: 'tanya' })}>
                Perbaiki Jawaban
              </button>
              <button type="button" className={primaryBtn} disabled={busy} onClick={confirm}>
                {busy ? 'Mengirim…' : 'Kirim ke Klinik'}
              </button>
            </div>
          </div>
        ) : intake.status === 'dikirim' ? (
          <div className="space-y-2 text-sm">
            <p className="font-bold text-emerald-700">✓ Ringkasan sudah dikirim ke klinik.</p>
            <p className="text-xs text-slate-600">
              {intake.reviewed ? 'Sudah ditinjau tenaga kesehatan.' : 'Menunggu ditinjau tenaga kesehatan.'} Tunjukkan Kartu QR saat tiba untuk check-in.
            </p>
            {intake.brief && <p className="text-xs bg-slate-50 rounded-xl p-3 border border-slate-200">{intake.brief.ringkasan_pasien}</p>}
          </div>
        ) : null}
      </div>
    </div>
  );
}
