/** Helper fetch API aplikasi pasien (token sesi dikirim sebagai Bearer). */
export async function patientApi<T = any>(
  path: string,
  token: string | null,
  init: { method?: string; body?: unknown } = {}
): Promise<{ ok: boolean; status: number; data: T & { success?: boolean; message?: string } }> {
  try {
    const res = await fetch(path, {
      method: init.method || 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok && data?.success !== false, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: { success: false, message: 'Tidak bisa terhubung ke server.' } as any };
  }
}

export const formatRupiah = (n: number) => 'Rp ' + Math.round(n || 0).toLocaleString('id-ID');

export const todayJakarta = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);

export const cardClass =
  'bg-white rounded-2xl border border-slate-200/90 p-5 space-y-3.5 shadow-[0_6px_20px_-6px_rgba(15,23,42,0.08)]';
export const inputClass =
  'w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0B3D91]/30 focus:border-[#0B3D91]';
export const labelClass = 'block text-xs font-bold text-slate-600 mb-1.5';
export const primaryBtn =
  'inline-flex items-center justify-center gap-2 rounded-xl bg-[#0B3D91] hover:bg-[#082D6E] disabled:opacity-60 text-white text-sm font-bold px-4 py-2.5 min-h-[44px] transition-colors cursor-pointer';
export const ghostBtn =
  'inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 hover:border-[#0B3D91] hover:text-[#0B3D91] disabled:opacity-50 text-xs font-bold text-slate-700 px-3 py-2 min-h-[36px] transition-colors cursor-pointer';
