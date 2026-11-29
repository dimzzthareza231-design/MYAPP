// Worker selalu NODE_ENV=production, jadi server dev Vite tidak pernah dipanggil.
export function createServer(): never {
  throw new Error('Vite dev server tidak tersedia di Cloudflare Worker');
}
