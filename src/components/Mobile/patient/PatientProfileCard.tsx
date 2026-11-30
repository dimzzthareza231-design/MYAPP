import React, { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { UserCog } from 'lucide-react';
import { patientApi, cardClass, inputClass, labelClass, primaryBtn, ghostBtn } from './api';

interface Profile {
  no_rm: string;
  nama: string;
  nik_masked: string;
  tanggal_lahir: string;
  no_hp: string;
  email: string;
  alamat: string;
  penjamin: string;
  alergi: string[];
  kontak_darurat_nama: string;
  kontak_darurat_hp: string;
}

/** Kartu profil pasien: lihat & ubah kontak, alamat, alergi, kontak darurat. */
export function PatientProfileCard({ token }: { token: string | null }) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ no_hp: '', email: '', alamat: '', alergi: '', kontak_darurat_nama: '', kontak_darurat_hp: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!token) return;
    patientApi<{ profile: Profile }>('/api/patient/profile', token).then(({ ok, data }) => {
      if (ok) setProfile(data.profile);
      else setError(data.message || 'Profil belum tersedia.');
    });
  }, [token]);

  const startEdit = () => {
    if (!profile) return;
    setForm({
      no_hp: profile.no_hp || '',
      email: profile.email || '',
      alamat: profile.alamat === '-' ? '' : profile.alamat || '',
      alergi: (profile.alergi || []).join(', '),
      kontak_darurat_nama: profile.kontak_darurat_nama || '',
      kontak_darurat_hp: profile.kontak_darurat_hp || ''
    });
    setEditing(true);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const { ok, data } = await patientApi<{ profile: Profile }>('/api/patient/profile', token, { method: 'PUT', body: form });
    setBusy(false);
    if (!ok) {
      toast.error(data.message || 'Profil gagal disimpan.');
      return;
    }
    setProfile(data.profile);
    setEditing(false);
    toast.success('Profil berhasil disimpan.');
  };

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <div className={cardClass}>
      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
        <div className="flex items-center gap-2">
          <UserCog className="w-4 h-4 text-[#0B3D91]" />
          <h3 className="text-sm font-extrabold text-slate-900">Profil & Kontak</h3>
        </div>
        {profile && !editing && (
          <button type="button" onClick={startEdit} className={ghostBtn}>
            Ubah
          </button>
        )}
      </div>

      {!profile ? (
        <p className="text-xs text-slate-500">{error || 'Memuat profil…'}</p>
      ) : editing ? (
        <form onSubmit={save} className="space-y-3">
          <div>
            <label className={labelClass}>No. WhatsApp</label>
            <input required type="tel" className={inputClass} value={form.no_hp} onChange={set('no_hp')} />
          </div>
          <div>
            <label className={labelClass}>Email</label>
            <input type="email" className={inputClass} value={form.email} onChange={set('email')} />
          </div>
          <div>
            <label className={labelClass}>Alamat</label>
            <textarea rows={2} className={inputClass} value={form.alamat} onChange={set('alamat')} maxLength={300} />
          </div>
          <div>
            <label className={labelClass}>Alergi (pisahkan dengan koma)</label>
            <input className={inputClass} placeholder="mis. Penisilin, Udang" value={form.alergi} onChange={set('alergi')} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={labelClass}>Kontak Darurat</label>
              <input className={inputClass} placeholder="Nama" value={form.kontak_darurat_nama} onChange={set('kontak_darurat_nama')} />
            </div>
            <div>
              <label className={labelClass}>No. HP Kontak Darurat</label>
              <input type="tel" className={inputClass} value={form.kontak_darurat_hp} onChange={set('kontak_darurat_hp')} />
            </div>
          </div>
          <div className="flex gap-2 justify-end">
            <button type="button" onClick={() => setEditing(false)} className={ghostBtn}>
              Batal
            </button>
            <button type="submit" disabled={busy} className={primaryBtn}>
              {busy ? 'Menyimpan…' : 'Simpan'}
            </button>
          </div>
        </form>
      ) : (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-xs">
          {[
            ['No. RM', profile.no_rm],
            ['NIK', profile.nik_masked || '-'],
            ['No. WhatsApp', profile.no_hp || '-'],
            ['Email', profile.email || '-'],
            ['Alamat', profile.alamat || '-'],
            ['Penjamin', profile.penjamin || '-'],
            ['Alergi', profile.alergi?.length ? profile.alergi.join(', ') : 'Tidak ada'],
            [
              'Kontak darurat',
              profile.kontak_darurat_nama
                ? `${profile.kontak_darurat_nama}${profile.kontak_darurat_hp ? ` (${profile.kontak_darurat_hp})` : ''}`
                : '-'
            ]
          ].map(([k, v]) => (
            <React.Fragment key={k}>
              <dt className="text-slate-500">{k}</dt>
              <dd className="font-semibold text-slate-800 break-words min-w-0">{v}</dd>
            </React.Fragment>
          ))}
        </dl>
      )}
    </div>
  );
}
