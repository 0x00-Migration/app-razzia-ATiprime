/**
 * Razzia on Dopame OS — one backend, one port.
 *
 * Upstream ships two processes (`packages/web` on 3000, `packages/socket` on 3001,
 * joined by an nginx `/ws` + `/api` proxy). Dopame allows one `listen()` per app
 * and no TCP ports at all, so this file is that single server:
 *
 *   /api/*       → the upstream Hono app (`app.fetch`)
 *   /ws          → Socket.IO, on the same HTTP server (upgrade + polling)
 *   /media/*     → uploaded question media, from the app data folder
 *   /branding/*  → optional theme/branding files, from the app data folder
 *   everything else → the built front end in `public/`, else `index.html`
 */
import './src/boot.ts'

import { createReadStream } from 'node:fs'
import { existsSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { extname, join, normalize, sep } from 'node:path'
import { Readable } from 'node:stream'

import { CONFIG_DIR, WEB_ROOT, DATA_DIR } from './src/boot.ts'
import { app, createSocketServer, initConfig, Registry } from './vendor/razzia/server.mjs'

const PORT = Number(process.env.PORT) || 3000

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.txt': 'text/plain; charset=utf-8',
}

initConfig()

/* ------------------------------------------------------------------ static */

function isInside(root: string, file: string): boolean {
  const a = root.toLowerCase().replace(/[\\/]+$/u, '')
  const b = file.toLowerCase()
  return b === a || b.startsWith(a + sep) || b.startsWith(a + '/')
}

async function fileAt(pathname: string, root: string): Promise<string | null> {
  let rel = pathname
  try {
    rel = decodeURIComponent(pathname)
  } catch {
    /* keep the raw path */
  }
  const file = normalize(join(root, rel))
  if (!isInside(root, file)) return null
  try {
    const info = await stat(file)
    return info.isFile() ? file : null
  } catch {
    return null
  }
}

function sendFile(req: IncomingMessage, res: ServerResponse, file: string, cache: string): void {
  const type = MIME[extname(file).toLowerCase()] ?? 'application/octet-stream'
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': cache, 'X-Content-Type-Options': 'nosniff' })
  if (req.method === 'HEAD') {
    res.end()
    return
  }
  const stream = createReadStream(file)
  stream.on('error', () => res.destroy())
  stream.pipe(res)
}

function sendText(res: ServerResponse, status: number, body: string): void {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(body)
}

/* ------------------------------------------------------------------- /api */

function toRequest(req: IncomingMessage, url: URL): Request {
  const method = req.method ?? 'GET'
  const headers = new Headers()
  for (const [name, value] of Object.entries(req.headers)) {
    if (Array.isArray(value)) value.forEach((item) => headers.append(name, item))
    else if (typeof value === 'string') headers.set(name, value)
  }
  const init: RequestInit & { duplex?: 'half' } = { method, headers }
  if (method !== 'GET' && method !== 'HEAD') {
    init.body = Readable.toWeb(req) as unknown as ReadableStream
    init.duplex = 'half'
  }
  return new Request(url, init)
}

async function answerApi(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
  try {
    const response = await app.fetch(toRequest(req, url))
    const headers: Record<string, string> = { 'Cache-Control': 'no-store' }
    response.headers.forEach((value, name) => {
      if (name.toLowerCase() !== 'cache-control') headers[name] = value
    })
    res.writeHead(response.status, headers)
    if (!response.body) {
      res.end()
      return
    }
    Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]).pipe(res)
  } catch (error) {
    console.error('[razzia] api error', error)
    if (!res.headersSent) sendText(res, 500, 'internal error')
    else res.destroy()
  }
}

/* --------------------------------------------------------------- requests */

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? '/', 'http://acde.local')
  const path = url.pathname

  if (path === '/api' || path.startsWith('/api/')) {
    await answerApi(req, res, url)
    return
  }

  // Uploaded media, served by nginx upstream.
  if (path.startsWith('/media/')) {
    const file = await fileAt(path.slice('/media'.length), join(CONFIG_DIR, 'media'))
    if (file) return sendFile(req, res, file, 'public, max-age=3600')
    return sendText(res, 404, 'not found')
  }

  // Optional branding overrides (`/branding/theme.json`), absent by default.
  if (path.startsWith('/branding/')) {
    const file = await fileAt(path.slice('/branding'.length), join(CONFIG_DIR, 'branding'))
    if (file) return sendFile(req, res, file, 'public, max-age=3600')
    return sendText(res, 404, 'not found')
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return sendText(res, 405, 'method not allowed')
  }

  const file = await fileAt(path === '/' ? '/index.html' : path, WEB_ROOT)
  if (file) {
    // Vite hashes the asset names, so they never change in place.
    return sendFile(req, res, file, path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-store')
  }

  // Client-side routes (/party/<id>, /manager/...) fall back to the SPA shell.
  const shell = join(WEB_ROOT, 'index.html')
  if (extname(path) === '' && existsSync(shell)) return sendFile(req, res, shell, 'no-store')

  return sendText(res, 404, 'not found')
}

/* ------------------------------------------------------------------ start */

const server = createServer((req, res) => {
  handle(req, res).catch((error: unknown) => {
    console.error('[razzia] request failed', error)
    if (!res.headersSent) sendText(res, 500, 'internal error')
    else res.destroy()
  })
})

// Socket.IO hooks the same server: it takes over `upgrade` and the requests to
// `/ws`, and leaves every other request to the handler above.
const io = createSocketServer(server)

server.on('error', (error: NodeJS.ErrnoException) => console.error('[razzia] server error', error.message))

server.listen(PORT, () => {
  console.log(`[razzia] listening on ${PORT} — pages from ${WEB_ROOT}, data in ${DATA_DIR}, socket path /ws`)
})

process.on('uncaughtException', (error) => console.error('[razzia] uncaught exception', error))
process.on('unhandledRejection', (reason) => console.error('[razzia] unhandled rejection', reason))

const shutdown = (signal: string) => {
  console.log(`[razzia] ${signal}: shutting down`)
  try {
    Registry.getInstance().cleanup()
    io.close()
  } catch {
    /* already gone */
  }
  server.close(() => process.exit(0))
  setTimeout(() => process.exit(0), 3000).unref()
}
process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))
