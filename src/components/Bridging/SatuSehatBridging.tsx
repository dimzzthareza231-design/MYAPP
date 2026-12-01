import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Globe, ShieldCheck, Activity, Database, Server, RefreshCw,
  Search, CheckCircle2, AlertCircle, Send, Key, Code, UserCheck,
  Building, MapPin, Pill, Stethoscope, FileCode, Check
} from 'lucide-react';
import toast from 'react-hot-toast';

interface SatuSehatStatus {
  configured: boolean;
  clientIdConfigured: boolean;
  clientSecretConfigured: boolean;
  environment: 'sandbox';
  organizationConfigured: boolean;
}

interface SatuSehatLookupResult {
  id: string;
  ihsNumber: string;
  name: string;
  gender?: string;
  birthDate?: string;
}

async function satuSehatApi<T extends { success: boolean; message?: string }>(
  path: string,
  init?: RequestInit,
): Promise<T> {
  const response = await fetch(path, init);
  const payload = await response.json() as T;
  if (!response.ok || !payload.success) {
    throw new Error(payload.message || `Permintaan gagal (HTTP ${response.status}).`);
  }
  return payload;
}

export function SatuSehatBridging() {
  const [searchParams, setSearchParams] = useSearchParams();
  const tabFromUrl = searchParams.get('tab');
  const [activeTab, setActiveTab] = useState<string>(tabFromUrl || 'Kelola');
  const [status, setStatus] = useState<SatuSehatStatus>({
    configured: false,
    clientIdConfigured: false,
    clientSecretConfigured: false,
    environment: 'sandbox',
    organizationConfigured: false,
  });
  const [statusError, setStatusError] = useState('');
  const [isCheckingConnection, setIsCheckingConnection] = useState(false);

  const refreshStatus = async () => {
    try {
      const current = await satuSehatApi<SatuSehatStatus & { success: boolean }>('/api/v1/satusehat/status');
      setStatus(current);
      setStatusError('');
    } catch (error) {
      setStatusError(error instanceof Error ? error.message : 'Status SATUSEHAT tidak dapat dimuat.');
    }
  };

  useEffect(() => {
    if (tabFromUrl) {
      setActiveTab(tabFromUrl);
    }
  }, [tabFromUrl]);

  useEffect(() => {
    void refreshStatus();
  }, []);

  const checkConnection = async () => {
    setIsCheckingConnection(true);
    try {
      await satuSehatApi<{ success: boolean; connected: boolean }>('/api/v1/satusehat/connection/check', { method: 'POST' });
      await refreshStatus();
      toast.success('Koneksi OAuth2 SATUSEHAT sandbox berhasil.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Uji koneksi SATUSEHAT gagal.');
    } finally {
      setIsCheckingConnection(false);
    }
  };

  const handleTabChange = (tab: string) => {
    setActiveTab(tab);
    setSearchParams({ tab });
  };

  const tabs = [
    'Kelola',
    'Referensi Praktisi',
    'Referensi Pasien',
    'Mapping Departemen',
    'Mapping Lokasi',
    'Mapping Praktisi',
    'Mapping Obat',
    'Mapping Lab',
    'Mapping Radiologi',
    'Data Response',
    'Verifikasi KYC',
    'Pengaturan'
  ];

  return (
    <div className="p-6 max-w-7xl mx-auto h-full flex flex-col space-y-6">
      {/* Top Header Card */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 bg-white dark:bg-slate-800 p-6 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="px-2.5 py-0.5 rounded-full text-xs font-extrabold bg-teal-100 dark:bg-teal-900/40 text-teal-700 dark:text-teal-300 border border-teal-300 dark:border-teal-700">
              KEMENKES RI FHIR R4
            </span>
            <span className={`text-xs font-mono ${status.configured ? 'text-emerald-600' : 'text-amber-600'}`}>
              Sandbox · {status.configured ? 'terkonfigurasi' : 'belum dikonfigurasi'}
            </span>
          </div>
          <h1 className="text-2xl font-black text-slate-800 dark:text-white flex items-center gap-2">
            <span>🌐</span> SatuSehat Platform Bridging
          </h1>
          <p className="text-slate-500 dark:text-slate-400 text-sm mt-0.5">
            Interoperabilitas Data Rekam Medis Elektronik (RME) Nasional sesuai Standar FHIR HL7 Kemenkes RI.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={checkConnection}
            disabled={isCheckingConnection}
            className="px-4 py-2 bg-teal-600 hover:bg-teal-500 text-white rounded-xl text-xs font-bold transition-all shadow-md shadow-teal-900/20 flex items-center gap-2"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isCheckingConnection ? 'animate-spin' : ''}`} />
            {isCheckingConnection ? 'Menguji...' : 'Uji Koneksi Sandbox'}
          </button>
        </div>
        {statusError && <p className="text-xs text-rose-600">{statusError}</p>}
      </div>

      {/* Navigation Submenus */}
      <div className="flex gap-1.5 p-1 bg-slate-100 dark:bg-slate-800/80 rounded-xl border border-slate-200 dark:border-slate-700 overflow-x-auto custom-scrollbar shrink-0">
        {tabs.map(tab => (
          <button
            key={tab}
            onClick={() => handleTabChange(tab)}
            className={`px-4 py-2 rounded-lg text-xs font-bold transition-all whitespace-nowrap ${
              activeTab === tab
                ? 'bg-teal-600 text-white shadow-md'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-slate-700'
            }`}
          >
            {tab}
          </button>
        ))}
      </div>

      {/* Submenu Views */}
      <div className="flex-1">
        {activeTab === 'Kelola' && <SatuSehatDashboard onNavigate={handleTabChange} status={status} />}
        {activeTab === 'Referensi Praktisi' && <ReferensiPraktisiTab />}
        {activeTab === 'Referensi Pasien' && <ReferensiPasienTab />}
        {activeTab === 'Mapping Departemen' && <MappingGenericTab title="Mapping Departemen / Organisasi (Organization)" type="organization" />}
        {activeTab === 'Mapping Lokasi' && <MappingGenericTab title="Mapping Ruangan & Poliklinik (Location)" type="location" />}
        {activeTab === 'Mapping Praktisi' && <MappingGenericTab title="Mapping Dokter & Tenaga Medis (Practitioner)" type="practitioner" />}
        {activeTab === 'Mapping Obat' && <MappingGenericTab title="Mapping Obat & Alkes (KFA Kemenkes)" type="kfa" />}
        {activeTab === 'Mapping Lab' && <MappingGenericTab title="Mapping Uji Laboratorium (LOINC Codes)" type="loinc" />}
        {activeTab === 'Mapping Radiologi' && <MappingGenericTab title="Mapping Modalitas Radiologi (DICOM/LOINC)" type="rad" />}
        {activeTab === 'Data Response' && <DataResponseTab status={status} />}
        {activeTab === 'Verifikasi KYC' && <VerifikasiKYCTab />}
        {activeTab === 'Pengaturan' && <PengaturanSatuSehatTab status={status} />}
      </div>
    </div>
  );
}

function SatuSehatDashboard({
  onNavigate,
  status,
}: {
  onNavigate: (tab: string) => void;
  status: SatuSehatStatus;
}) {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-slate-800 p-5 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm">
          <span className="text-xs font-semibold text-slate-400 block mb-1">Lingkungan</span>
          <strong className="text-xl font-black text-teal-600">Sandbox</strong>
        </div>
        <div className="bg-white dark:bg-slate-800 p-5 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm">
          <span className="text-xs font-semibold text-slate-400 block mb-1">Kredensial Worker</span>
          <strong className={`text-xl font-black ${status.configured ? 'text-emerald-600' : 'text-amber-600'}`}>
            {status.configured ? 'Siap diuji' : 'Belum disetel'}
          </strong>
        </div>
        <div className="bg-white dark:bg-slate-800 p-5 rounded-xl border border-slate-200 dark:border-slate-700 shadow-sm">
          <span className="text-xs font-semibold text-slate-400 block mb-1">Organization ID</span>
          <strong className={`text-xl font-black ${status.organizationConfigured ? 'text-emerald-600' : 'text-amber-600'}`}>
            {status.organizationConfigured ? 'Tersedia' : 'Belum disetel'}
          </strong>
        </div>
      </div>
      <div className="bg-white dark:bg-slate-800 p-6 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm space-y-4">
        <h3 className="font-bold text-slate-800 dark:text-white">Integrasi SATUSEHAT sandbox</h3>
        <p className="text-sm text-slate-500">
          Pencarian IHS dan pengiriman Bundle FHIR hanya berjalan melalui API server. Tidak ada antrean sinkronisasi otomatis atau data klinis contoh.
        </p>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => onNavigate('Referensi Pasien')} className="px-4 py-2 bg-teal-600 text-white rounded-lg text-xs font-bold">Cari IHS Pasien</button>
          <button onClick={() => onNavigate('Referensi Praktisi')} className="px-4 py-2 bg-teal-600 text-white rounded-lg text-xs font-bold">Cari IHS Praktisi</button>
          <button onClick={() => onNavigate('Data Response')} className="px-4 py-2 bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-bold">Kirim Bundle FHIR</button>
        </div>
      </div>
    </div>
  );
}

function ReferensiPraktisiTab() {
  const [nik, setNik] = useState('');
  const [result, setResult] = useState<SatuSehatLookupResult | null>(null);
  const [isSearching, setIsSearching] = useState(false);

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{16}$/.test(nik.trim())) {
      toast.error('NIK harus terdiri dari 16 digit.');
      return;
    }
    setIsSearching(true);
    setResult(null);
    try {
      const data = await satuSehatApi<{ success: boolean; matches: SatuSehatLookupResult[] }>(
        '/api/v1/satusehat/practitioners/lookup',
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nik: nik.trim() }) },
      );
      setResult(data.matches[0] || null);
      if (data.matches.length === 0) toast('Praktisi tidak ditemukan di SATUSEHAT sandbox.', { icon: 'ℹ️' });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Pencarian praktisi gagal.');
    } finally {
      setIsSearching(false);
    }
  };

  return (
    <div className="bg-white dark:bg-slate-800 p-6 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm space-y-5">
      <div>
        <h3 className="text-lg font-bold text-slate-800 dark:text-white">Lookup Referensi Praktisi Kemenkes (IHS Number)</h3>
        <p className="text-xs text-slate-500">Pencarian data dokter/nakes terdaftar di SatuSehat berdasarkan NIK KTP.</p>
      </div>

      <form onSubmit={handleLookup} className="flex gap-2">
        <input
          type="text"
          value={nik}
          onChange={e => setNik(e.target.value)}
          placeholder="Masukkan NIK Dokter (16 digit)..."
          className="flex-1 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 text-sm focus:ring-2 focus:ring-teal-500 outline-none font-mono"
        />
        <button
          type="submit"
          disabled={isSearching}
          className="px-5 py-2.5 bg-teal-600 hover:bg-teal-500 text-white rounded-xl text-xs font-bold flex items-center gap-2"
        >
          {isSearching ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
          Cari Praktisi
        </button>
      </form>

      {result && (
        <div className="p-5 bg-teal-50/50 dark:bg-teal-950/20 border border-teal-500/30 rounded-xl space-y-3">
          <div className="flex justify-between items-center pb-2 border-b border-teal-500/20">
            <span className="font-bold text-teal-800 dark:text-teal-300 text-base">{result.name}</span>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-extrabold bg-teal-600 text-white">
              Ditemukan di SATUSEHAT
            </span>
          </div>
          <div className="grid grid-cols-2 gap-4 text-xs">
            <div>
              <span className="text-slate-400 block">IHS Practitioner Number</span>
              <span className="font-mono font-bold text-slate-800 dark:text-white text-sm">{result.ihsNumber}</span>
            </div>
            <div>
              <span className="text-slate-400 block">Jenis Kelamin</span>
              <span className="font-bold text-slate-800 dark:text-white">{result.gender || 'Tidak tersedia'}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ReferensiPasienTab() {
  const [nik, setNik] = useState('');
  const [result, setResult] = useState<SatuSehatLookupResult | null>(null);
  const [isSearching, setIsSearching] = useState(false);

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{16}$/.test(nik.trim())) {
      toast.error('NIK harus terdiri dari 16 digit.');
      return;
    }
    setIsSearching(true);
    setResult(null);
    try {
      const data = await satuSehatApi<{ success: boolean; matches: SatuSehatLookupResult[] }>(
        '/api/v1/satusehat/patients/lookup',
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nik: nik.trim() }) },
      );
      setResult(data.matches[0] || null);
      if (data.matches.length === 0) toast('Pasien tidak ditemukan di SATUSEHAT sandbox.', { icon: 'ℹ️' });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Pencarian pasien gagal.');
    } finally {
      setIsSearching(false);
    }
  };

  return (
    <div className="bg-white dark:bg-slate-800 p-6 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm space-y-5">
      <div>
        <h3 className="text-lg font-bold text-slate-800 dark:text-white">Lookup Referensi Pasien SatuSehat (IHS Patient)</h3>
        <p className="text-xs text-slate-500">Verifikasi identitas pasien dan perolehan nomor rekam medis nasional.</p>
      </div>

      <form onSubmit={handleLookup} className="flex gap-2">
        <input
          type="text"
          value={nik}
          onChange={e => setNik(e.target.value)}
          placeholder="Masukkan NIK Pasien (16 digit)..."
          className="flex-1 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 text-sm focus:ring-2 focus:ring-teal-500 outline-none font-mono"
        />
        <button
          type="submit"
          disabled={isSearching}
          className="px-5 py-2.5 bg-teal-600 hover:bg-teal-500 text-white rounded-xl text-xs font-bold flex items-center gap-2"
        >
          {isSearching ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
          Cari Pasien
        </button>
      </form>

      {result && (
        <div className="p-5 bg-teal-50/50 dark:bg-teal-950/20 border border-teal-500/30 rounded-xl space-y-3">
          <div className="flex justify-between items-center pb-2 border-b border-teal-500/20">
            <span className="font-bold text-teal-800 dark:text-teal-300 text-base">{result.name}</span>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-extrabold bg-teal-600 text-white">
              Ditemukan di SATUSEHAT
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
            <div>
              <span className="text-slate-400 block">IHS Patient Number</span>
              <span className="font-mono font-bold text-slate-800 dark:text-white text-sm">{result.ihsNumber}</span>
            </div>
            <div>
              <span className="text-slate-400 block">Jenis Kelamin</span>
              <span className="font-bold text-slate-800 dark:text-white">{result.gender || 'Tidak tersedia'}</span>
            </div>
            <div>
              <span className="text-slate-400 block">Tanggal Lahir</span>
              <span className="font-bold text-slate-800 dark:text-white">{result.birthDate || 'Tidak tersedia'}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function MappingGenericTab({ title, type }: { title: string; type: string }) {
  const [items, setItems] = useState<Array<{ id: string; local: string; fhir: string }>>([]);

  const [localInput, setLocalInput] = useState('');
  const [fhirInput, setFhirInput] = useState('');

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!localInput || !fhirInput) return;
    const newItems = [...items, { id: String(Date.now()), local: localInput, fhir: fhirInput }];
    setItems(newItems);

    setLocalInput('');
    setFhirInput('');
    toast.success('Mapping sementara ditambahkan; belum tersinkron ke server.');
  };

  return (
    <div data-resource-type={type} className="bg-white dark:bg-slate-800 p-6 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm space-y-5">
      <div>
        <h3 className="text-lg font-bold text-slate-800 dark:text-white">{title}</h3>
        <p className="text-xs text-amber-600">Mode lokal: mapping di bawah belum disimpan ke server atau disinkronkan ke SATUSEHAT.</p>
      </div>

      <form onSubmit={handleAdd} className="flex flex-col sm:flex-row gap-3">
        <input
          type="text"
          value={localInput}
          onChange={e => setLocalInput(e.target.value)}
          placeholder="Nama / Kode Lokal SIMK..."
          className="flex-1 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 text-xs focus:ring-2 focus:ring-teal-500 outline-none"
        />
        <input
          type="text"
          value={fhirInput}
          onChange={e => setFhirInput(e.target.value)}
          placeholder="Kode Standar SatuSehat (KFA/LOINC/IHS)..."
          className="flex-1 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 text-xs focus:ring-2 focus:ring-teal-500 outline-none font-mono"
        />
        <button
          type="submit"
          className="px-4 py-2 bg-teal-600 hover:bg-teal-500 text-white rounded-lg text-xs font-bold"
        >
          Simpan Mapping
        </button>
      </form>

      <div className="border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 dark:bg-slate-900/60 text-slate-600 dark:text-slate-400 font-bold border-b border-slate-200 dark:border-slate-700">
            <tr>
              <th className="p-3">Data Internal SIMK</th>
              <th className="p-3">Standar SatuSehat Kemenkes</th>
              <th className="p-3">Status</th>
              <th className="p-3 text-right">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-700">
            {items.length === 0 && (
              <tr>
                <td colSpan={4} className="p-4 text-center text-slate-500">Belum ada mapping lokal.</td>
              </tr>
            )}
            {items.map((item) => (
              <tr key={item.id} className="hover:bg-slate-50 dark:hover:bg-slate-700/30">
                <td className="p-3 font-semibold text-slate-800 dark:text-slate-200">{item.local}</td>
                <td className="p-3 font-mono font-bold text-teal-600 dark:text-teal-400">{item.fhir}</td>
                <td className="p-3">
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300">
                    Lokal
                  </span>
                </td>
                <td className="p-3 text-right">
                  <button
                    onClick={() => {
                      const updated = items.filter((x) => x.id !== item.id);
                      setItems(updated);

                      toast.success('Mapping dihapus');
                    }}
                    className="text-rose-500 hover:underline text-xs"
                  >
                    Hapus
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function DataResponseTab({ status }: { status: SatuSehatStatus }) {
  const [bundleText, setBundleText] = useState('');
  const [response, setResponse] = useState<unknown>(null);
  const [isSending, setIsSending] = useState(false);
  const samplePayload = {
    resourceType: "Bundle",
    type: "transaction",
    entry: [
      {
        fullUrl: "urn:uuid:replace-with-uuid",
        resource: {
          resourceType: "Encounter",
          status: "finished",
          class: {
            system: "http://terminology.hl7.org/CodeSystem/v3-ActCode",
            code: "AMB",
            display: "ambulatory"
          },
          subject: {
            reference: "Patient/replace-with-IHS-number"
          }
        },
        request: {
          method: "POST",
          url: "Encounter"
        }
      }
    ]
  };

  const sendBundle = async () => {
    let bundle: unknown;
    try {
      bundle = JSON.parse(bundleText);
    } catch {
      toast.error('JSON Bundle tidak valid.');
      return;
    }

    setIsSending(true);
    setResponse(null);
    try {
      const result = await satuSehatApi<{ success: boolean; response: unknown }>(
        '/api/v1/satusehat/bundle',
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(bundle) },
      );
      setResponse(result.response);
      toast.success('Bundle diterima SATUSEHAT sandbox.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Pengiriman Bundle gagal.');
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="bg-white dark:bg-slate-800 p-6 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm space-y-4">
      <div className="flex justify-between items-center">
        <div>
          <h3 className="text-lg font-bold text-slate-800 dark:text-white">FHIR R4 Bundle Payload & Response Viewer</h3>
          <p className="text-xs text-slate-500">Kirim Bundle transaction secara eksplisit ke SATUSEHAT sandbox. Template di bawah bukan data pasien dan tidak dikirim otomatis.</p>
        </div>
        <button
          onClick={() => {
            navigator.clipboard.writeText(JSON.stringify(samplePayload, null, 2));
            toast.success('Payload JSON disalin ke clipboard!');
          }}
          className="px-3 py-1.5 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 text-slate-700 dark:text-slate-300 rounded-lg text-xs font-semibold"
        >
          Salin JSON
        </button>
      </div>

      <textarea
        value={bundleText}
        onChange={(event) => setBundleText(event.target.value)}
        rows={10}
        placeholder="Tempel FHIR Bundle bertipe transaction di sini."
        aria-label="FHIR transaction Bundle JSON"
        className="w-full p-4 bg-slate-950 text-emerald-300 font-mono text-xs rounded-xl border border-slate-800 focus:ring-2 focus:ring-teal-500 outline-none"
      />
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-slate-500">
          Environment: sandbox · {status.configured ? 'kredensial tersedia' : 'setel secrets Worker terlebih dahulu'}
        </p>
        <button
          onClick={sendBundle}
          disabled={isSending || !status.configured || !bundleText.trim()}
          className="px-4 py-2 bg-teal-600 disabled:bg-slate-400 text-white rounded-lg text-xs font-bold flex items-center gap-2"
        >
          <Send className="w-3.5 h-3.5" />
          {isSending ? 'Mengirim...' : 'Kirim Bundle'}
        </button>
      </div>

      <pre className="p-4 bg-slate-950 text-emerald-400 font-mono text-xs rounded-xl overflow-x-auto border border-slate-800 max-h-96">
        {JSON.stringify(samplePayload, null, 2)}
      </pre>
      {response !== null && (
        <pre className="p-4 bg-slate-950 text-sky-300 font-mono text-xs rounded-xl overflow-x-auto border border-slate-800 max-h-96">
          {JSON.stringify(response, null, 2)}
        </pre>
      )}
    </div>
  );
}

function VerifikasiKYCTab() {
  return (
    <div className="bg-white dark:bg-slate-800 p-6 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm text-center max-w-xl mx-auto space-y-4">
      <UserCheck className="w-12 h-12 text-teal-600 mx-auto" />
      <h3 className="text-lg font-bold text-slate-800 dark:text-white">Verifikasi KYC SatuSehat Fasyankes</h3>
      <p className="text-xs text-slate-500">
        Status KYC fasyankes belum terhubung ke API dan belum diverifikasi oleh aplikasi ini.
      </p>
      <a
        href="https://satusehat.kemkes.go.id/"
        target="_blank"
        rel="noreferrer"
        className="inline-flex px-5 py-2.5 bg-teal-600 text-white rounded-xl text-xs font-bold shadow-md hover:bg-teal-500"
      >
        Buka Portal SATUSEHAT
      </a>
    </div>
  );
}

function PengaturanSatuSehatTab({ status }: { status: SatuSehatStatus }) {
  return (
    <div className="bg-white dark:bg-slate-800 p-6 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm max-w-2xl mx-auto space-y-5">
      <h3 className="text-lg font-bold text-slate-800 dark:text-white flex items-center gap-2">
        <Key className="w-5 h-5 text-teal-600" />
        Pengaturan SATUSEHAT Sandbox
      </h3>
      <p className="text-sm text-slate-500">
        Endpoint dikunci ke SATUSEHAT staging; kredensial tidak disimpan di browser dan tidak dapat dibaca kembali dari halaman ini.
      </p>
      <div className="grid gap-3 text-sm">
        {[
          ['SATUSEHAT_CLIENT_ID', status.clientIdConfigured ? 'Tersedia' : 'Belum disetel'],
          ['SATUSEHAT_CLIENT_SECRET', status.clientSecretConfigured ? 'Tersedia' : 'Belum disetel'],
          ['SATUSEHAT_ORG_ID', status.organizationConfigured ? 'Tersedia' : 'Belum disetel'],
        ].map(([name, value]) => (
          <div key={name} className="flex items-center justify-between gap-4 p-3 rounded-lg bg-slate-50 dark:bg-slate-900">
            <code className="font-mono text-xs">{name}</code>
            <span className={value === 'Tersedia' ? 'text-emerald-600' : 'text-amber-600'}>{value}</span>
          </div>
        ))}
      </div>
      <p className="text-xs text-slate-500">
        Setiap nilai melalui prompt rahasia Wrangler, jangan tempel ke chat atau commit:
      </p>
      <pre className="p-4 bg-slate-950 text-emerald-300 font-mono text-xs rounded-xl overflow-x-auto">
{`wrangler secret put SATUSEHAT_CLIENT_ID
wrangler secret put SATUSEHAT_CLIENT_SECRET
wrangler secret put SATUSEHAT_ORG_ID`}
      </pre>
      <p className="text-xs text-slate-500">
        Setelah secrets tersetel pada Worker, gunakan tombol “Uji Koneksi Sandbox” di atas untuk memverifikasi OAuth2.
      </p>
    </div>
  );
}

