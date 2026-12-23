import { join } from 'node:path'

export function serveLocal(port: number, dir = join(import.meta.dir, 'dist')) {
  return Bun.serve({ hostname: '127.0.0.1', port, async fetch(req) {
    const path = new URL(req.url).pathname
    const file = Bun.file(join(dir, path === '/approve' ? 'approve/index.html' : path.endsWith('/') ? path + 'index.html' : path))
    if (!await file.exists()) return new Response('Not found', { status: 404 })
    return new Response(file, { headers: { 'X-Frame-Options': path === '/explorer.html' ? 'SAMEORIGIN' : 'DENY', 'Cache-Control': 'no-store' } })
  } })
}
if (import.meta.main) console.log('Local at ' + serveLocal(5200).url)
