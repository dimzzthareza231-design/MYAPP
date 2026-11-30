import React, { useState } from 'react';
import toast from 'react-hot-toast';
import { CloudflareTurnstile } from '../../Common/CloudflareTurnstile';
import type { PatientDossierPayload } from '../../../server/patientPortalService';
import { patientApi, inputClass, labelClass, primaryBtn } from './api';

/** Formulir daftar akun pasien baru (tanpa harus membuat janji temu). */
export function PatientRegisterForm({
  onRegistered
}: {
  onRegistered: (token: string, dossier: PatientDossierPayload) => void;
}) {
  const [form, setForm] = useState({
    nama: '',
    tanggal_lahir: '',
    jenis_kelamin: 'L',
    nik: '',
    no_hp: '',
    email: '',
    alamat: ''
  });
  const [captcha, setCaptcha] = useState('');
  const [captchaKey, setCaptchaKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!captcha) {
      toast.error('Selesaikan verifikasi keamanan terlebih dahulu.');
      return;
    }
    setBusy(true);
    const { ok, data } = await patientApi('/api/patient/register', null, {
      method: 'POST',
      body: { ...form, turnstileToken: captcha }
    });
    setBusy(false);
    if (!ok || !data.token) {
      toast.error(data.message || 'Pendaftaran akun gagal.');
      setCaptcha('');
      setCaptchaKey((k) => k + 1);
      return;
    }
    toast.success(`Akun dibuat. No. RM Anda: ${data.profile.no_rm}`, { duration: 8000 });
    if (data.whatsapp?.sent) toast.success('No. RM juga dikirim ke WhatsApp Anda.');
    onRegistered(data.token, data.dossier);
  };

  return (
    <form onSubmit={submit} className="space-y-3.5">
      <p className="text-xs text-slate-500">
        Belum pernah berobat? Buat akun pasien di sini. No. RM akan langsung terbit dan dikirim ke WhatsApp Anda.
      </p>
      <div>
        <label className={labelClass}>Nama Lengkap (sesuai KTP) *</label>
        <input required className={inputClass} value={form.nama} onChange={set('nama')} maxLength={120} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={labelClass}>Tanggal Lahir *</label>
          <input required type="date" className={inputClass} value={form.tanggal_lahir} onChange={set('tanggal_lahir')} />
        </div>
        <div>
          <label className={labelClass}>Jenis Kelamin</label>
          <select className={inputClass} value={form.jenis_kelamin} onChange={set('jenis_kelamin')}>
            <option value="L">Laki-laki</option>
            <option value="P">Perempuan</option>
          </select>
        </div>
      </div>
      <div>
        <label className={labelClass}>NIK (16 digit)</label>
        <input className={inputClass} inputMode="numeric" value={form.nik} onChange={set('nik')} maxLength={16} pattern="\d{16}" />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className={labelClass}>No. WhatsApp *</label>
          <input required type="tel" className={inputClass} placeholder="08xxxxxxxxxx" value={form.no_hp} onChange={set('no_hp')} />
        </div>
        <div>
          <label className={labelClass}>Email</label>
          <input type="email" className={inputClass} value={form.email} onChange={set('email')} />
        </div>
      </div>
      <div>
        <label className={labelClass}>Alamat</label>
        <textarea className={inputClass} rows={2} value={form.alamat} onChange={set('alamat')} maxLength={300} />
      </div>
      <CloudflareTurnstile key={captchaKey} action="patient_register" onSuccess={setCaptcha} onExpire={() => setCaptcha('')} />
      <button type="submit" disabled={busy} className={`${primaryBtn} w-full`}>
        {busy ? 'Membuat akun…' : 'Buat Akun Pasien'}
      </button>
    </form>
  );
}
