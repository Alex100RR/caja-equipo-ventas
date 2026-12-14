// Servidor local: sirve la página y ejecuta las funciones de /api igual que Vercel.
//   node --env-file=.env.local scripts/dev.mjs   ->  http://localhost:4174
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.PORT) || 4174;
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png' };
const publicos = new Set(['/index.html']);   // igual que en Vercel: demo-data.js no se sirve

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const api = url.pathname.match(/^\/api\/([a-z]+)$/);
  if (api) {
    const file = path.join(root, 'api', api[1] + '.js');
    if (!fs.existsSync(file)) { res.writeHead(404); return res.end('Not found'); }
    try {
      req.query = Object.fromEntries(url.searchParams);
      const chunks = []; for await (const c of req) chunks.push(c);
      const raw = Buffer.concat(chunks).toString('utf8');
      if (raw && String(req.headers['content-type'] || '').includes('application/json')) { try { req.body = JSON.parse(raw); } catch (e) { req.body = undefined; } }
      const mod = await import(pathToFileURL(file).href);
      await mod.default(req, res);
    } catch (e) { console.error(e); if (!res.headersSent) res.writeHead(500); res.end('error'); }
    return;
  }
  const rel = url.pathname === '/' ? '/index.html' : url.pathname;
  if (!publicos.has(rel)) { res.writeHead(404); return res.end('Not found'); }
  fs.readFile(path.join(root, rel), (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'content-type': types[path.extname(rel)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(data);
  });
}).listen(port, '127.0.0.1', () => console.log(`Caja con base de datos en http://localhost:${port}`));
