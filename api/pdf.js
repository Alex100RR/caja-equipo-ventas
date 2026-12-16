// El PDF de una venta (uno por venta). Se guarda en Neon, en la tabla "archivos", y solo lo abre quien puede ver esa venta.
//   GET    /api/pdf?v=vendedores/x/ventas/y  -> el archivo
//   POST   /api/pdf?v=...  (cuerpo: los bytes; nombre en x-nombre)  -> lo guarda o reemplaza
//   DELETE /api/pdf?v=...  -> lo quita
import { getUser, contexto, visible, puedeEscribir, esDoc, sql, send, fail } from './_lib.js';
import { guardarPdf, quitarPdf, leerPdf, MAX_PDF } from './_pdf.js';

async function cuerpo(req) {
  if (Buffer.isBuffer(req.body)) return req.body;
  const partes = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > MAX_PDF) return null; partes.push(c); }
  return Buffer.concat(partes);
}
const limpio = (h) => {
  let n = ''; try { n = decodeURIComponent(String(h || '')); } catch (e) { /* nombre ilegible */ }
  n = n.replace(/[\u0000-\u001f\u007f"\\/<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
  return n || 'documento.pdf';
};

export default async function handler(req, res) {
  try {
    const user = await getUser(req);
    if (!user) return fail(res, 401, 'inicia sesión');
    const ctx = await contexto(user);
    if (!ctx.member) return fail(res, 403, 'tu cuenta no está en el equipo');
    const path = String(req.query.v || '');
    if (!esDoc(path) || !/^vendedores\/[^/]+\/ventas\//.test(path)) return fail(res, 400, 'ruta no válida');
    const r = await sql`select data from docs where path = ${path} and not gone`;
    const venta = r.length && !r[0].data.borrada && !r[0].data.lote ? visible(user, ctx, path, r[0].data) : null;
    if (!venta) return fail(res, 404, 'esa venta no existe');

    if (req.method === 'GET') {
      const a = venta.pdf ? await leerPdf(path) : null;
      if (!a) return fail(res, 404, 'esta venta no tiene PDF');
      res.statusCode = 200;
      res.setHeader('content-type', 'application/pdf');
      res.setHeader('content-disposition', `inline; filename="documento.pdf"; filename*=UTF-8''${encodeURIComponent(a.nombre).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16))}`);
      res.setHeader('cache-control', 'private, no-store');
      res.setHeader('x-content-type-options', 'nosniff');
      return res.end(a.bytes);
    }

    // como en las demás escrituras, un encabezado propio que un formulario de otro sitio no puede mandar
    if (!['POST', 'DELETE'].includes(req.method) || req.headers['x-caja'] !== '1') return fail(res, 400, 'petición no válida');
    const no = await puedeEscribir(user, ctx, 'update', path, {});
    if (no) return fail(res, 403, no);
    if (req.method === 'DELETE') { await quitarPdf(path); return send(res, 200, { ok: true }); }

    if (Number(req.headers['content-length']) > MAX_PDF) return fail(res, 413, 'el PDF pesa más de 4 MB');
    const b = await cuerpo(req);
    if (!b || b.length > MAX_PDF) return fail(res, 413, 'el PDF pesa más de 4 MB');
    if (!b.subarray(0, 1024).includes('%PDF-')) return fail(res, 400, 'el archivo no es un PDF');
    const pdf = { n: limpio(req.headers['x-nombre']), t: b.length, c: Date.now() };
    if (!await guardarPdf(path, pdf, b)) return fail(res, 404, 'esa venta ya no existe');
    send(res, 200, { ok: true, pdf });
  } catch (e) {
    console.error(e);
    fail(res, 500, 'error del servidor');
  }
}
