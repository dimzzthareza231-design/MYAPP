import React, { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { Camera, CameraOff, QrCode, ShieldCheck, ShieldAlert, RefreshCw, CheckCircle2, Globe2 } from 'lucide-react';

interface CheckinAppointment {
  id: string;
  no_rm: string;
  pasien_nama: string;
  poli: string;
  dokter: string;
  tanggal: string;
  jam_praktek: string;
  nomor_antrian: string;
  status: string;
  sumber: string;
  keluhan: string;
  checked_in_at: string | null;
  checked_in_by: string | null;
  pre_visit?: {
    brief: { keluhan_utama: string; durasi: string; gejala_penyerta: string[]; obat_dikonsumsi: string[]; alergi_dilaporkan: string; pertanyaan_pasien: string } | null;
    red_flags: Array<{ label: string }>;
    ai_generated: boolean;
    edited_by_patient: boolean;
    reviewed_by: string | null;
  } | null;
}

interface VerifyResult {
  valid: true;
  qr_expires_at: string;
  signed: boolean;
  patient: {
    no_rm: string;
    nama: string;
    nik_masked: string;
    tanggal_lahir: string;
    jenis_kelamin: string;
    golongan_darah: string;
    penjamin: string;
    no_bpjs: string;
    no_hp: string;
    alamat: string;
    alergi: string[];
  };
  today: CheckinAppointment[];
  upcoming: CheckinAppointment[];
}

async function api<T = any>(path: string, body?: unknown): Promise<{ ok: boolean; data: T & { message?: string } }> {
  try {
    const res = await fetch(path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok && data?.success !== false, data };
  } catch {
    return { ok: false, data: { message: 'Tidak bisa terhubung ke server.' } as any };
  }
}

const fmtTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) : '';

/** Check-in pasien online: scan QR bertanda tangan dari aplikasi pasien, validasi, lalu check-in. */
export function OnlineCheckIn({ petugas = 'Petugas Pendaftaran' }: { petugas?: string }) {
  const [list, setList] = useState<{ tanggal: string; total: number; sudah_checkin: number; appointments: CheckinAppointment[] } | null>(null);
  const [scanning, setScanning] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [manual, setManual] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [result, setResult] = useState<VerifyResult | null>(null);
  const [rejection, setRejection] = useState('');
  const [lastQr, setLastQr] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);

  const loadToday = useCallback(async () => {
    const { ok, data } = await api('/api/v1/checkin/today');
    if (ok) setList(data as any);
  }, []);

  useEffect(() => {
    loadToday();
    const t = window.setInterval(loadToday, 15000);
    return () => window.clearInterval(t);
  }, [loadToday]);

  const stopCamera = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setScanning(false);
  }, []);

  useEffect(() => stopCamera, [stopCamera]);

  const verifyQr = useCallback(async (qr: string) => {
    setVerifying(true);
    setRejection('');
    setResult(null);
    setNotice('');
    setLastQr(qr);
    const { ok, data } = await api<VerifyResult>('/api/v1/checkin/verify', { qr });
    setVerifying(false);
    if (ok) setResult(data);
    else setRejection(data.message || 'QR tidak valid.');
  }, []);

  const startCamera = async () => {
    setCameraError('');
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setCameraError('Kamera hanya tersedia lewat HTTPS. Gunakan scanner gun / tempel isi QR di bawah.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
      streamRef.current = stream;
      setScanning(true);
      const video = videoRef.current!;
      video.srcObject = stream;
      await video.play();
      const Detector = (window as any).BarcodeDetector;
      const detector = Detector ? new Detector({ formats: ['qr_code'] }) : null;
      let last = 0;
      let busy = false;
      const tick = async (ts: number) => {
        rafRef.current = requestAnimationFrame(tick);
        if (busy || ts - last < 150 || video.readyState < video.HAVE_ENOUGH_DATA) return;
        last = ts;
        busy = true;
        try {
          let data: string | null = null;
          if (detector) {
            data = (await detector.detect(video))?.[0]?.rawValue || null;
          } else {
            const canvas = canvasRef.current!;
            const scale = Math.min(1, 640 / (video.videoWidth || 640));
            canvas.width = Math.round(video.videoWidth * scale);
            canvas.height = Math.round(video.videoHeight * scale);
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
              const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
              data = jsQR(img.data, img.width, img.height)?.data || null;
            }
          }
          if (data) {
            stopCamera();
            verifyQr(data);
          }
        } finally {
          busy = false;
        }
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch (err: any) {
      stopCamera();
      setCameraError(err?.name === 'NotAllowedError' ? 'Izin kamera ditolak browser.' : 'Kamera tidak bisa dibuka.');
    }
  };

  const confirm = async (apt: CheckinAppointment) => {
    setBusyId(apt.id);
    const { ok, data } = await api<{ appointment: CheckinAppointment; whatsapp?: { sent: boolean } }>('/api/v1/checkin/confirm', {
      qr: lastQr,
      appointment_id: apt.id,
      petugas
    });
    setBusyId(null);
    if (!ok) {
      setNotice(data.message || 'Check-in gagal.');
      return;
    }
    setNotice(`${data.message}${data.whatsapp?.sent ? ' Konfirmasi dikirim ke WhatsApp pasien.' : ''}`);
    setResult((r) => (r ? { ...r, today: r.today.map((a) => (a.id === apt.id ? data.appointment : a)) } : r));
    loadToday();
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
      {/* Scanner + hasil validasi */}
      <div className="xl:col-span-7 space-y-4">
        <div className="bg-slate-800/90 border border-slate-700 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2 text-white">
              <QrCode className="w-5 h-5 text-cyan-300" />
              <h3 className="font-bold">Scan QR Check-in Pasien</h3>
            </div>
            {scanning ? (
              <button type="button" onClick={stopCamera} className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-slate-700 text-slate-100 text-sm font-semibold hover:bg-slate-600">
                <CameraOff className="w-4 h-4" /> Matikan Kamera
              </button>
            ) : (
              <button type="button" onClick={startCamera} className="inline-flex items-center gap-2 px-3 py-2 rounded-lg bg-cyan-600 text-white text-sm font-bold hover:bg-cyan-500">
                <Camera className="w-4 h-4" /> Buka Kamera
              </button>
            )}
          </div>
          <div className={`relative rounded-xl overflow-hidden bg-black/60 aspect-video max-w-full ${scanning ? '' : 'hidden'}`}>
            <video ref={videoRef} className="w-full h-full object-cover" muted playsInline />
            <div className="absolute inset-0 m-auto w-48 h-48 border-2 border-cyan-300/80 rounded-xl pointer-events-none" />
          </div>
          <canvas ref={canvasRef} className="hidden" />
          {cameraError && <p className="text-sm text-amber-300">{cameraError}</p>}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (manual.trim()) verifyQr(manual.trim());
            }}
            className="flex gap-2"
          >
            <input
              value={manual}
              onChange={(e) => setManual(e.target.value)}
              placeholder="Scanner gun / tempel isi QR (MYITARU:CHECKIN:…)"
              className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-slate-900 border border-slate-600 text-slate-100 text-sm font-mono placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
            />
            <button type="submit" disabled={verifying || !manual.trim()} className="px-4 py-2 rounded-lg bg-slate-200 text-slate-900 text-sm font-bold disabled:opacity-50">
              Validasi
            </button>
          </form>
        </div>

        {verifying && <div className="bg-slate-800/90 border border-slate-700 rounded-2xl p-5 text-slate-300 text-sm">Memvalidasi QR…</div>}

        {rejection && (
          <div className="bg-rose-950/60 border border-rose-700 rounded-2xl p-5 flex gap-3">
            <ShieldAlert className="w-6 h-6 text-rose-300 shrink-0" />
            <div>
              <p className="font-bold text-rose-100">QR ditolak</p>
              <p className="text-sm text-rose-200 mt-1">{rejection}</p>
            </div>
          </div>
        )}

        {result && (
          <div className="bg-slate-800/90 border border-emerald-600/60 rounded-2xl p-5 space-y-4">
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-7 h-7 text-emerald-300 shrink-0" />
              <div className="min-w-0">
                <p className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                  QR tervalidasi{result.signed ? ' · ditandatangani sistem' : ' · mode pengembangan'}
                </p>
                <h3 className="text-xl font-extrabold text-white truncate">{result.patient.nama}</h3>
                <p className="text-sm text-slate-300 font-mono">{result.patient.no_rm}</p>
              </div>
            </div>
            <dl className="grid grid-cols-2 md:grid-cols-3 gap-x-4 gap-y-2 text-sm">
              {[
                ['Tgl lahir', result.patient.tanggal_lahir],
                ['Jenis kelamin', result.patient.jenis_kelamin === 'P' ? 'Perempuan' : 'Laki-laki'],
                ['NIK', result.patient.nik_masked || '-'],
                ['Penjamin', result.patient.penjamin],
                ['No. BPJS', result.patient.no_bpjs || '-'],
                ['No. HP', result.patient.no_hp]
              ].map(([k, v]) => (
                <div key={k} className="min-w-0">
                  <dt className="text-slate-400 text-xs">{k}</dt>
                  <dd className="text-slate-100 font-semibold truncate">{v}</dd>
                </div>
              ))}
            </dl>
            {result.patient.alergi.length > 0 && (
              <p className="text-sm font-bold text-amber-300">⚠ Alergi: {result.patient.alergi.join(', ')}</p>
            )}

            <div className="space-y-2">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Janji temu hari ini</p>
              {result.today.length === 0 ? (
                <p className="text-sm text-slate-300">Tidak ada janji temu hari ini. Daftarkan kunjungan lewat Modul 2 bila pasien datang langsung.</p>
              ) : (
                result.today.map((a) => (
                  <div key={a.id} className="flex items-center justify-between gap-3 rounded-xl bg-slate-900/70 border border-slate-700 p-3">
                    <div className="min-w-0">
                      <p className="text-white font-bold">
                        <span className="font-mono text-cyan-300">{a.nomor_antrian}</span> · {a.poli}
                      </p>
                      <p className="text-xs text-slate-400 truncate">
                        {a.dokter} · {a.jam_praktek} {a.sumber === 'online' && '· booking online'}
                      </p>
                      {a.keluhan && <p className="text-xs text-slate-400 truncate">Keluhan: {a.keluhan}</p>}
                      {a.pre_visit?.brief && (
                        <div className="mt-2 rounded-lg bg-slate-800 border border-cyan-700/50 p-2.5 text-xs text-slate-200 space-y-0.5">
                          <p className="font-bold text-cyan-300">
                            Pre-visit brief{a.pre_visit.ai_generated ? ' · draf AI' : ''}{a.pre_visit.edited_by_patient ? ' · dikoreksi pasien' : ''}
                            {a.pre_visit.reviewed_by ? ` · ditinjau ${a.pre_visit.reviewed_by}` : ''}
                          </p>
                          {a.pre_visit.red_flags.length > 0 && (
                            <p className="text-rose-300 font-bold">⚠ Tanda bahaya: {a.pre_visit.red_flags.map((r) => r.label).join(', ')}</p>
                          )}
                          <p>Keluhan: {a.pre_visit.brief.keluhan_utama}{a.pre_visit.brief.durasi && a.pre_visit.brief.durasi !== '-' ? ` (${a.pre_visit.brief.durasi})` : ''}</p>
                          {a.pre_visit.brief.obat_dikonsumsi.length > 0 && <p>Obat: {a.pre_visit.brief.obat_dikonsumsi.join(', ')}</p>}
                          {a.pre_visit.brief.alergi_dilaporkan && a.pre_visit.brief.alergi_dilaporkan !== '-' && <p>Alergi: {a.pre_visit.brief.alergi_dilaporkan}</p>}
                        </div>
                      )}
                    </div>
                    {a.checked_in_at ? (
                      <span className="shrink-0 inline-flex items-center gap-1 text-emerald-300 text-sm font-bold">
                        <CheckCircle2 className="w-4 h-4" /> {fmtTime(a.checked_in_at)}
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={busyId === a.id}
                        onClick={() => confirm(a)}
                        className="shrink-0 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-bold disabled:opacity-60"
                      >
                        {busyId === a.id ? 'Memproses…' : 'Check-in'}
                      </button>
                    )}
                  </div>
                ))
              )}
              {result.upcoming.length > 0 && (
                <p className="text-xs text-slate-400">
                  Jadwal berikutnya: {result.upcoming.map((a) => `${a.tanggal} ${a.poli} (${a.nomor_antrian})`).join(' · ')}
                </p>
              )}
            </div>
            {notice && <p className="text-sm text-cyan-200">{notice}</p>}
          </div>
        )}
      </div>

      {/* Daftar booking online hari ini */}
      <div className="xl:col-span-5">
        <div className="bg-slate-800/90 border border-slate-700 rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-white">
              <Globe2 className="w-5 h-5 text-cyan-300" />
              <h3 className="font-bold">Pasien Daftar Online Hari Ini</h3>
            </div>
            <button type="button" onClick={loadToday} className="p-2 rounded-lg text-slate-300 hover:bg-slate-700" aria-label="Muat ulang">
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>
          {list && (
            <p className="text-sm text-slate-300">
              {list.tanggal} · <strong className="text-white">{list.total}</strong> booking ·{' '}
              <strong className="text-emerald-300">{list.sudah_checkin}</strong> sudah check-in ·{' '}
              <strong className="text-amber-300">{list.total - list.sudah_checkin}</strong> belum datang
            </p>
          )}
          {!list && <p className="text-sm text-slate-400">Memuat…</p>}
          {list?.appointments.length === 0 && <p className="text-sm text-slate-400">Belum ada booking online untuk hari ini.</p>}
          <ul className="divide-y divide-slate-700">
            {list?.appointments.map((a) => (
              <li key={a.id} className="py-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm text-white font-semibold truncate">
                    <span className="font-mono text-cyan-300">{a.nomor_antrian}</span> · {a.pasien_nama}
                  </p>
                  <p className="text-xs text-slate-400 truncate">
                    {a.no_rm} · {a.poli}
                  </p>
                </div>
                {a.checked_in_at ? (
                  <span className="shrink-0 text-xs font-bold text-emerald-300">✓ {fmtTime(a.checked_in_at)}</span>
                ) : (
                  <span className="shrink-0 text-xs font-bold text-amber-300">Belum check-in</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
