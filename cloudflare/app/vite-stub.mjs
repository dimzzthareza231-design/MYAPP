// server.ts imports Vite for local dev only; production on Workers never calls it.
export async function createServer() { throw new Error('vite dev server unavailable on Workers'); }
