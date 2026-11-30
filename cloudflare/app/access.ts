// Aturan akses per domain: web publik tidak bisa membuka halaman/API aplikasi inti & karyawan.

export type Site = 'publik' | 'inti' | 'karyawan';

export function siteOf(hostname: string): Site {
  if (hostname.startsWith('app.') || hostname.startsWith('db-inti.')) return 'inti';
  if (hostname.startsWith('karyawan.') || hostname.startsWith('db-karyawan.')) return 'karyawan';
  return 'publik';
}

/** Halaman (rute SPA) yang boleh dibuka di tiap domain. */
const PAGES: Record<Site, string[]> = {
  publik: ['/', '/portal', '/mobile', '/verify'],
  inti: ['/staff', '/dashboard', '/modul', '/verify'],
  karyawan: ['/portal-karyawan', '/app-karyawan', '/app', '/karyawan', '/verify'],
};

/** Prefix API yang boleh dipanggil dari tiap domain. */
const APIS: Record<Site, string[]> = {
  publik: ['/api/public/', '/api/patient/'],
  inti: ['/api/v1/', '/api/ai/', '/api/cloudflare/', '/api/satusehat/', '/api/vclaim/', '/api/staff/', '/api/public/', '/api/patient/'],
  karyawan: ['/api/gateway/', '/api/public/'],
};

/** Chunk JS berisi kode aplikasi inti & karyawan (tidak dilayani di web publik). */
const PRIVATE_ASSET = /^\/assets\/PrivateRoutes-[\w-]+\.js(\.map)?$/;

function matchesPage(pathname: string, prefix: string): boolean {
  if (prefix === '/') return pathname === '/';
  return pathname === prefix || pathname.startsWith(prefix + '/');
}

export function isAllowed(site: Site, pathname: string): boolean {
  if (pathname.startsWith('/api/')) return APIS[site].some((p) => pathname.startsWith(p));
  // File statis (punya ekstensi): boleh, kecuali chunk privat di web publik
  if (/\.[a-z0-9]+$/i.test(pathname)) return !(site === 'publik' && PRIVATE_ASSET.test(pathname));
  return PAGES[site].some((p) => matchesPage(pathname, p));
}
