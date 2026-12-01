/**
 * RBAC per modul di server.
 *
 * - Override izin role disimpan di D1 (`app_state` → `inti.rolePermissions`), bukan localStorage.
 *   Override menggantikan daftar modul bawaan role di `src/data/roles.ts`.
 * - Setiap API staf dipetakan ke modul (lihat `API_MODULE_RULES`); staf yang role-nya tidak
 *   punya satu pun modul pemilik API ditolak 403 `MODULE_FORBIDDEN`. API yang dipakai lintas
 *   modul (pasien, janji temu, check-in, dossier, AI klinis umum) cukup sesi staf yang valid.
 */
import { persistMap } from './persistence';
import { COMMON_MODULES, ROLES, getRoleById, hasModuleAccess, setCustomPermissions } from '../data/roles';
import { MODULE_REGISTRY } from '../data/moduleRegistry';

export interface ApiModuleRule {
  prefix: string;
  /** Lolos bila role punya salah satu modul ini. */
  modules: string[];
  /** true = hanya permintaan yang mengubah data (GET tetap untuk semua staf). */
  writeOnly?: boolean;
}

const CLINICAL = ['pelayanan', 'rawat-jalan', 'igd', 'rawat-inap', 'icu', 'operasi', 'telemedicine'];
const PHARMACY = ['farmasi', 'apotek-ralan', 'apotek-ranap', 'stok-obat'];

/** Urutan penting: prefix yang lebih spesifik dulu. */
export const API_MODULE_RULES: ApiModuleRule[] = [
  { prefix: '/api/v1/audit', modules: ['audit', 'security'] },
  { prefix: '/api/v1/backup', modules: ['backup'] },
  { prefix: '/api/v1/system', modules: ['sistem', 'monitoring', 'pengaturan-klinik'] },
  { prefix: '/api/cloudflare/status', modules: ['cloudflare', 'monitoring'] },
  { prefix: '/api/v1/billing/qris/callback', modules: ['kasir', 'keuangan', 'monitoring'] }, // tombol uji di Monitoring
  { prefix: '/api/v1/billing', modules: ['kasir', 'keuangan'] },
  { prefix: '/api/v1/bpjs', modules: ['bpjs-klaim', 'vclaim'] },
  { prefix: '/api/vclaim/', modules: ['vclaim', 'pendaftaran', 'bpjs-klaim'] },
  { prefix: '/api/v1/satusehat', modules: ['satu-sehat', 'monitoring'] },
  { prefix: '/api/satusehat/', modules: ['satu-sehat'] },
  { prefix: '/api/v1/inventory', modules: ['inventory', ...PHARMACY], writeOnly: true },
  { prefix: '/api/v1/bed-management', modules: ['rawat-inap', 'icu', 'igd', 'pendaftaran', 'hfis'], writeOnly: true },
  { prefix: '/api/v1/branches', modules: ['multi-branch', 'manajemen'], writeOnly: true },
  {
    prefix: '/api/v1/whatsapp',
    modules: ['wa-gateway', 'bridging-hub', 'api', 'anjungan', 'pendaftaran', 'rekam-medis', 'kasir', 'laboratorium', 'radiologi', ...CLINICAL, ...PHARMACY],
    writeOnly: true,
  },
  {
    prefix: '/api/v1/patient-notifications/broadcast',
    modules: ['api', 'bridging-hub', 'wa-gateway', 'patient-portal', 'crm', 'manajemen'],
  },
  { prefix: '/api/v1/scribe', modules: CLINICAL },
  { prefix: '/api/v1/safety', modules: [...CLINICAL, ...PHARMACY] },
  { prefix: '/api/ai/radiology-analyze', modules: ['radiologi', 'orthanc'] },
  { prefix: '/api/ai/bpjs-audit', modules: ['bpjs-klaim', 'vedika', 'veronisa', 'kasir', 'keuangan'] },
];

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function ruleForRequest(method: string, path: string): ApiModuleRule | null {
  const rule = API_MODULE_RULES.find((r) => path === r.prefix || path.startsWith(r.prefix.endsWith('/') ? r.prefix : r.prefix + '/') || path.startsWith(r.prefix + '?'));
  if (!rule) return null;
  if (rule.writeOnly && READ_METHODS.has(method.toUpperCase())) return null;
  return rule;
}

// --- Penyimpanan override -------------------------------------------------------------------

const overrides = new Map<string, string[]>();
let persisted = false;

function ensurePersisted() {
  if (persisted) return;
  persistMap('inti.rolePermissions', 'inti', overrides);
  persisted = true;
}

export function permissionOverrides(): Record<string, string[]> {
  ensurePersisted();
  return Object.fromEntries(overrides);
}

function syncShared() {
  // hasModuleAccess() di roles.ts memakai cache bersama ini sebagai default.
  setCustomPermissions(Object.fromEntries(overrides));
}

const KNOWN_MODULES = new Set<string>([
  ...COMMON_MODULES,
  ...MODULE_REGISTRY.flatMap((c) => c.modules.map((m) => m.id)),
  ...ROLES.flatMap((r) => r.moduleAccess),
]);

export type PermissionError = { status: number; message: string };

export function setRoleModules(roleId: string, modules: unknown): string[] | PermissionError {
  ensurePersisted();
  if (!getRoleById(roleId)) return { status: 404, message: `Role ${roleId} tidak dikenal.` };
  if (roleId === 'super_admin') return { status: 400, message: 'Super Admin selalu punya akses penuh dan tidak bisa dibatasi.' };
  if (!Array.isArray(modules) || modules.some((m) => typeof m !== 'string')) {
    return { status: 400, message: 'Field modules harus berupa array ID modul.' };
  }
  const unknown = modules.filter((m) => !KNOWN_MODULES.has(m));
  if (unknown.length) return { status: 400, message: `Modul tidak dikenal: ${unknown.slice(0, 5).join(', ')}` };
  const clean = Array.from(new Set(modules as string[])).filter((m) => !COMMON_MODULES.includes(m)).sort();
  overrides.set(roleId, clean);
  syncShared();
  return clean;
}

export function resetRoleModules(roleId: string): boolean {
  ensurePersisted();
  const had = overrides.delete(roleId);
  syncShared();
  return had;
}

/** Cek izin modul untuk satu permintaan API. null = boleh. */
export function checkApiPermission(roleId: string, method: string, path: string): ApiModuleRule | null {
  ensurePersisted();
  if (roleId === 'super_admin') return null;
  const rule = ruleForRequest(method, path);
  if (!rule) return null;
  const current = Object.fromEntries(overrides);
  return rule.modules.some((m) => hasModuleAccess(roleId, m, current)) ? null : rule;
}

/** Untuk test. */
export function _resetRolePermissionsForTests() {
  overrides.clear();
  persisted = false;
  syncShared();
}
