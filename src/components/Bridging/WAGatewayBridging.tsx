import React, { useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Send, Image, FileText, Settings, Smartphone, CheckCheck, Radio, RefreshCw, AlertTriangle, Link2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { getWaStatus, listWaMessages, sendWa, prettyWaNumber, type WaMessage, type WaStatus } from '../../lib/whatsappApi';

const card = 'bg-white dark:bg-slate-800 p-5 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm';
const input =
  'w-full p-2.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 text-sm focus:ring-2 focus:ring-emerald-500 outline-none';

function useWaStatus() {
  const [status, setStatus] = useState<WaStatus | null>(null);
  const [checking, setChecking] = useState(false);
  const refresh = useCallback(async (notify = false) => {
    setChecking(true);
    try {
      const s = await getWaStatus();
      setStatus(s);
      if (notify) {
        if (s.connected) toast.success(`Bot WhatsApp tersambung (${prettyWaNumber(s.device)}).`);
        else toast.error(`Bot WhatsApp belum tersambung: ${s.detail || 'cek device di Fonnte'}.`);
      }
    } catch (e) {
      setStatus({ configured: false, connected: false, detail: e instanceof Error ? e.message : 'Gagal cek status' });
      if (notify) toast.error('Gagal mengecek status WhatsApp Gateway.');
    } finally {
      setChecking(false);
    }
  }, []);
  useEffect(() => {
    refresh();
  }, [refresh]);
  return { status, checking, refresh };
}

export function WAGatewayBridging() {
  const [searchParams, setSearchParams] = useSearchParams();
  const tabFromUrl = searchParams.get('tab');
  const [activeTab, setActiveTab] = useState<string>(tabFromUrl || 'Manage');
  const { status, checking, refresh } = useWaStatus();

  useEffect(() => {
    if (tabFromUrl) setActiveTab(tabFromUrl);
  }, [tabFromUrl]);

  const handleTabChange = (tab: string) => {
    setActiveTab(tab);
    setSearchParams({ tab });
  };

  const tabs = ['Manage', 'Send Message', 'Send Image', 'Send File', 'Pengaturan'];
  const connected = !!status?.connected;

  return (
    <div className="p-6 max-w-7xl mx-auto h-full flex flex-col space-y-6">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 bg-white dark:bg-slate-800 p-6 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span
              className={`px-2.5 py-0.5 rounded-full text-xs font-extrabold border flex items-center gap-1.5 ${
                connected
                  ? 'bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                  : 'bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
              }`}
            >
              <span className={`w-2 h-2 rounded-full ${connected ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'}`}></span>
              {status === null ? 'Mengecek…' : connected ? 'Bot Tersambung' : status.configured ? 'Device Terputus' : 'Belum Dikonfigurasi'}
            </span>
            {status?.device && <span className="text-xs text-slate-400 font-mono">{prettyWaNumber(status.device)} (Fonnte)</span>}
          </div>
          <h1 className="text-2xl font-black text-slate-800 dark:text-white flex items-center gap-2">
            <span>💬</span> WhatsApp Gateway & Notifikasi
          </h1>
          <p className="text-slate-500 dark:text-slate-400 text-sm mt-0.5">
            Kirim pesan, gambar, dan dokumen ke nomor pasien lewat bot WhatsApp klinik (Fonnte). Semua pengiriman tercatat di server.
          </p>
        </div>
        <button
          onClick={() => refresh(true)}
          disabled={checking}
          className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white rounded-xl text-xs font-bold transition-all shadow-md shadow-emerald-900/20 flex items-center gap-1.5"
        >
          <Radio className={`w-3.5 h-3.5 ${checking ? 'animate-pulse' : ''}`} />
          Cek Koneksi
        </button>
      </div>

      <div className="flex gap-1.5 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-xl border border-slate-200 dark:border-slate-700 overflow-x-auto custom-scrollbar shrink-0">
        {tabs.map((tab) => (
          <button
            key={tab}
            onClick={() => handleTabChange(tab)}
            className={`px-4 py-2 rounded-lg text-xs font-bold whitespace-nowrap transition-all ${
              activeTab === tab
                ? 'bg-white dark:bg-slate-700 text-emerald-600 dark:text-emerald-400 shadow-sm'
                : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
            }`}
          >
            {tab}
          </button>
        ))}
      </div>

      <div className="flex-1">
        {activeTab === 'Manage' && <ManageTab status={status} onNavigate={handleTabChange} />}
        {activeTab === 'Send Message' && <SendMessageTab />}
        {activeTab === 'Send Image' && <SendMediaTab type="image" />}
        {activeTab === 'Send File' && <SendMediaTab type="file" />}
        {activeTab === 'Pengaturan' && <SettingsTab status={status} />}
      </div>
    </div>
  );
}

const STATUS_LABEL: Record<WaMessage['status'], { text: string; cls: string }> = {
  sent: { text: 'TERKIRIM', cls: 'text-emerald-600 dark:text-emerald-400' },
  failed: { text: 'GAGAL', cls: 'text-red-600 dark:text-red-400' },
  not_configured: { text: 'BELUM DIKONFIGURASI', cls: 'text-amber-600 dark:text-amber-400' },
  invalid_number: { text: 'NOMOR TIDAK VALID', cls: 'text-red-600 dark:text-red-400' },
};

function ManageTab({ status, onNavigate }: { status: WaStatus | null; onNavigate: (tab: string) => void }) {
  const [messages, setMessages] = useState<WaMessage[]>([]);
  const [stats, setStats] = useState({ today_sent: 0, today_failed: 0, total: 0 });
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const d = await listWaMessages(50);
      setMessages(d.messages);
      setStats(d.stats);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Gagal memuat riwayat pesan.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const todayTotal = stats.today_sent + stats.today_failed;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className={card}>
          <span className="text-xs font-semibold text-slate-400 block mb-1">Status Device</span>
          <div className={`text-xl font-bold flex items-center gap-1.5 ${status?.connected ? 'text-emerald-500' : 'text-amber-500'}`}>
            <Smartphone className="w-5 h-5" /> {status === null ? '…' : status.connected ? 'Tersambung' : 'Terputus'}
          </div>
          <span className="text-xs text-slate-500 mt-1 block truncate">{status?.name || status?.detail || '-'}</span>
        </div>
        <div className={card}>
          <span className="text-xs font-semibold text-slate-400 block mb-1">Terkirim Hari Ini</span>
          <div className="text-2xl font-black text-slate-800 dark:text-white">
            {stats.today_sent} <span className="text-xs font-normal text-slate-400">pesan</span>
          </div>
          <span className="text-xs text-slate-400 mt-1 block">
            {todayTotal ? `${Math.round((stats.today_sent / todayTotal) * 100)}% berhasil` : 'Belum ada pengiriman'}
          </span>
        </div>
        <div className={card}>
          <span className="text-xs font-semibold text-slate-400 block mb-1">Sisa Kuota Fonnte</span>
          <div className="text-2xl font-black text-blue-600 dark:text-blue-400">{status?.quota ?? '-'}</div>
          <span className="text-xs text-slate-400 mt-1 block">Dari akun device bot</span>
        </div>
        <div className={card}>
          <span className="text-xs font-semibold text-slate-400 block mb-1">Gagal Hari Ini</span>
          <div className={`text-2xl font-black ${stats.today_failed ? 'text-red-500' : 'text-slate-800 dark:text-white'}`}>{stats.today_failed}</div>
          <span className="text-xs text-slate-400 mt-1 block">Total log: {stats.total}</span>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-800 p-6 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm">
        <div className="flex flex-wrap gap-2 justify-between items-center mb-4">
          <div>
            <h3 className="font-bold text-slate-800 dark:text-white text-base">Riwayat Pengiriman WhatsApp</h3>
            <p className="text-xs text-slate-500">Log nyata dari server (50 terakhir).</p>
          </div>
          <div className="flex gap-2">
            <button onClick={load} className="px-3 py-1.5 bg-slate-100 dark:bg-slate-700 rounded-lg text-xs font-bold flex items-center gap-1.5">
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Muat Ulang
            </button>
            <button
              onClick={() => onNavigate('Send Message')}
              className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold flex items-center gap-1.5"
            >
              <Send className="w-3.5 h-3.5" /> Kirim Pesan
            </button>
          </div>
        </div>
        <div className="border border-slate-200 dark:border-slate-700 rounded-xl overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-600 dark:text-slate-400 font-bold border-b border-slate-200 dark:border-slate-700">
              <tr>
                <th className="p-3">Waktu</th>
                <th className="p-3">Penerima</th>
                <th className="p-3">Kategori</th>
                <th className="p-3">Isi Singkat</th>
                <th className="p-3">Oleh</th>
                <th className="p-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
              {messages.length === 0 && (
                <tr>
                  <td colSpan={6} className="p-6 text-center text-slate-400">
                    {loading ? 'Memuat…' : 'Belum ada pesan yang dikirim dari aplikasi inti.'}
                  </td>
                </tr>
              )}
              {messages.map((m) => (
                <tr key={m.id} className="hover:bg-slate-50 dark:hover:bg-slate-700/30">
                  <td className="p-3 font-mono text-slate-400 whitespace-nowrap">
                    {new Date(m.at).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' })}
                  </td>
                  <td className="p-3 font-semibold text-slate-800 dark:text-slate-200 font-mono">{prettyWaNumber(m.to)}</td>
                  <td className="p-3">
                    <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-300">
                      {m.kategori}
                      {m.type !== 'text' ? ` · ${m.type === 'image' ? 'gambar' : 'dokumen'}` : ''}
                    </span>
                  </td>
                  <td className="p-3 text-slate-600 dark:text-slate-300 max-w-md truncate">{m.preview}</td>
                  <td className="p-3 text-slate-500">{m.by}</td>
                  <td className="p-3" title={m.detail}>
                    <span className={`flex items-center gap-1 text-[11px] font-bold ${STATUS_LABEL[m.status].cls}`}>
                      {m.status === 'sent' ? <CheckCheck className="w-3.5 h-3.5" /> : <AlertTriangle className="w-3.5 h-3.5" />}
                      {STATUS_LABEL[m.status].text}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

const TEMPLATES: Record<string, { label: string; text: string }> = {
  custom: { label: 'Pesan bebas', text: '' },
  reminder: {
    label: 'Pengingat kontrol',
    text: 'Yth. Bpk/Ibu [NAMA_PASIEN], mengingatkan jadwal kontrol dengan [NAMA_DOKTER] pada [TANGGAL] pukul [JAM] di Poli [POLI]. Mohon membawa kartu identitas & kartu BPJS.',
  },
  antrian: { label: 'Nomor antrean', text: 'Nomor antrean Anda [NOMOR]. Perkiraan dilayani pukul [JAM]. Mohon hadir 15 menit sebelumnya.' },
  obat_selesai: {
    label: 'Obat siap diambil',
    text: 'Resep obat Anda di Farmasi sudah selesai disiapkan. Silakan ke loket pengambilan obat dengan menunjukkan bukti resep.',
  },
};

function SendMessageTab() {
  const [phone, setPhone] = useState('');
  const [template, setTemplate] = useState('custom');
  const [message, setMessage] = useState('');
  const [isSending, setIsSending] = useState(false);
  const hasPlaceholder = /\[[A-Z_]+\]/.test(message);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phone.trim() || !message.trim()) {
      toast.error('Isi nomor tujuan dan pesan.');
      return;
    }
    if (hasPlaceholder) {
      toast.error('Ganti dulu semua isian [SEPERTI_INI] di template.');
      return;
    }
    setIsSending(true);
    try {
      await sendWa({ to: phone, message, kategori: TEMPLATES[template]?.label || 'Pesan Langsung' });
      toast.success(`Pesan terkirim ke ${phone}.`);
      setPhone('');
      setMessage('');
      setTemplate('custom');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Pesan gagal dikirim.');
    } finally {
      setIsSending(false);
    }
  };

  return (
    <form onSubmit={handleSend} className="bg-white dark:bg-slate-800 p-6 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm max-w-2xl mx-auto space-y-5">
      <h3 className="text-lg font-bold text-slate-800 dark:text-white flex items-center gap-2">
        <Send className="w-5 h-5 text-emerald-600" /> Kirim Pesan WhatsApp
      </h3>
      <div>
        <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">Nomor WhatsApp tujuan</label>
        <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="081234567890" className={`${input} font-mono`} required />
      </div>
      <div>
        <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">Template</label>
        <select
          value={template}
          onChange={(e) => {
            setTemplate(e.target.value);
            setMessage(TEMPLATES[e.target.value]?.text || '');
          }}
          className={input}
        >
          {Object.entries(TEMPLATES).map(([id, t]) => (
            <option key={id} value={id}>
              {t.label}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">Isi pesan</label>
        <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={6} maxLength={4000} className={input} required />
        <div className="flex justify-between text-[11px] mt-1">
          <span className={hasPlaceholder ? 'text-amber-600' : 'text-slate-400'}>
            {hasPlaceholder ? 'Masih ada isian [..] yang belum diganti.' : 'Pesan dikirim apa adanya ke pasien.'}
          </span>
          <span className="text-slate-400">{message.length}/4000</span>
        </div>
      </div>
      <button type="submit" disabled={isSending} className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white rounded-xl text-sm font-bold flex items-center justify-center gap-2">
        <Send className="w-4 h-4" /> {isSending ? 'Mengirim…' : 'Kirim Sekarang'}
      </button>
    </form>
  );
}

function SendMediaTab({ type }: { type: 'image' | 'file' }) {
  const [phone, setPhone] = useState('');
  const [url, setUrl] = useState('');
  const [filename, setFilename] = useState('');
  const [caption, setCaption] = useState('');
  const [isSending, setIsSending] = useState(false);
  const isImage = type === 'image';

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phone.trim() || !url.trim()) {
      toast.error('Isi nomor tujuan dan link berkas.');
      return;
    }
    setIsSending(true);
    try {
      await sendWa({
        to: phone,
        message: caption,
        mediaUrl: url.trim(),
        mediaType: isImage ? 'image' : 'document',
        filename: isImage ? undefined : filename.trim() || undefined,
        kategori: isImage ? 'Kirim Gambar' : 'Kirim Dokumen',
      });
      toast.success(`${isImage ? 'Gambar' : 'Dokumen'} terkirim ke ${phone}.`);
      setPhone('');
      setUrl('');
      setFilename('');
      setCaption('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengirim berkas.');
    } finally {
      setIsSending(false);
    }
  };

  return (
    <form onSubmit={handleSend} className="bg-white dark:bg-slate-800 p-6 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm max-w-2xl mx-auto space-y-5">
      <h3 className="text-lg font-bold text-slate-800 dark:text-white flex items-center gap-2">
        {isImage ? <Image className="w-5 h-5 text-emerald-600" /> : <FileText className="w-5 h-5 text-emerald-600" />}
        Kirim {isImage ? 'Gambar' : 'Dokumen'} via WhatsApp
      </h3>
      <div>
        <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">Nomor WhatsApp tujuan</label>
        <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="081234567890" className={`${input} font-mono`} required />
      </div>
      <div>
        <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1 flex items-center gap-1">
          <Link2 className="w-3.5 h-3.5" /> Link berkas (https, bisa diakses publik)
        </label>
        <input
          type="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder={isImage ? 'https://…/hasil-rontgen.jpg' : 'https://…/surat-kontrol.pdf'}
          className={input}
          required
        />
        <p className="text-[11px] text-slate-400 mt-1">Fonnte mengambil berkas dari link ini. Pastikan link tidak butuh login.</p>
      </div>
      {!isImage && (
        <div>
          <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">Nama berkas (opsional)</label>
          <input value={filename} onChange={(e) => setFilename(e.target.value)} placeholder="surat-kontrol.pdf" className={input} />
        </div>
      )}
      <div>
        <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">Keterangan (opsional)</label>
        <textarea value={caption} onChange={(e) => setCaption(e.target.value)} rows={3} maxLength={1000} className={input} />
      </div>
      <button type="submit" disabled={isSending} className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white rounded-xl text-sm font-bold flex items-center justify-center gap-2">
        <Send className="w-4 h-4" /> {isSending ? 'Mengirim…' : `Kirim ${isImage ? 'Gambar' : 'Dokumen'}`}
      </button>
    </form>
  );
}

function SettingsTab({ status }: { status: WaStatus | null }) {
  return (
    <div className="bg-white dark:bg-slate-800 p-6 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm max-w-2xl mx-auto space-y-4 text-xs">
      <h3 className="text-lg font-bold text-slate-800 dark:text-white flex items-center gap-2">
        <Settings className="w-5 h-5 text-emerald-600" /> Pengaturan WhatsApp Gateway
      </h3>
      <dl className="grid grid-cols-3 gap-y-2">
        <dt className="text-slate-500">Provider</dt>
        <dd className="col-span-2 font-semibold">Fonnte (api.fonnte.com)</dd>
        <dt className="text-slate-500">Token</dt>
        <dd className="col-span-2 font-semibold">{status?.configured ? 'Terpasang di server' : 'Belum dipasang'}</dd>
        <dt className="text-slate-500">Nomor bot</dt>
        <dd className="col-span-2 font-mono">{prettyWaNumber(status?.device)}</dd>
        <dt className="text-slate-500">Status device</dt>
        <dd className="col-span-2">{status?.connected ? 'Tersambung' : status?.detail || '-'}</dd>
      </dl>
      <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 space-y-1">
        <p>
          Token Fonnte disimpan sebagai secret Cloudflare <code className="font-mono">FONNTE_TOKEN</code> dan tidak pernah dikirim ke browser.
        </p>
        <p>Ganti token lewat terminal admin:</p>
        <code className="block font-mono bg-slate-200/60 dark:bg-slate-800 p-2 rounded">npx wrangler secret put FONNTE_TOKEN</code>
        <p>Pesan otomatis (pendaftaran, tagihan, pengingat obat) memakai bot yang sama.</p>
      </div>
    </div>
  );
}
