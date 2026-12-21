// POST /api/culpable { q: texto } ->   (por POST para que lo buscado, que puede ser un nombre o un teléfono, no quede en la dirección)
// { ventas: [{ id, fecha, cliente, deal, stock, estado, quien: [nombres], llega }] }
// «Buscar culpable»: cualquier persona del equipo busca una venta por sus datos y ve de quién es.
// Solo sale lo necesario para reconocer la venta y a quien la hizo: ni dinero, ni teléfono del cliente, ni notas.
import { sql, getUser, contexto, okPost, send, fail } from './_lib.js';
import { agrupar, esDia } from './_ventas.js';

const TOPE = 40;
const fold = (t) => String(t == null ? '' : t).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const lote = (docs) => {
  const out = {};
  for (const d of docs) if (d.lote && typeof d.lote === 'object') for (const [k, v] of Object.entries(d.lote)) if (v && typeof v === 'object') out[k] = { ...v, id: k };
  for (const d of docs) if (!d.lote) out[d.id] = d;
  return out;
};

// las mismas reglas del buscador de Ventas: cada palabra debe aparecer en el cliente, el deal, el stock, la nota, el cheque o el teléfono
export function buscar(rows, q) {
  const words = fold(q).split(/\s+/).filter(Boolean).slice(0, 8);
  if (!words.length) return [];
  const de = agrupar(rows), aprob = lote(de.aprobaciones || []), chq = lote(de.cheques || []);
  const nombre = Object.fromEntries((de.vendedores || []).map(v => [v.id, String(v.nombre || 'Sin nombre').slice(0, 80)]));
  const out = [], vistas = new Set();
  for (const { id: p } of de.vendedores || []) for (const s of Object.values(lote(de[`vendedores/${p}/ventas`] || []))) {
    if (s.borrada || !esDia(s.fecha) || vistas.has(s.id)) continue;
    const c = (chq[s.id] || {}).estado, cheque = s.chequeNum && c === 'cobrado' ? String(s.chequeNum) : '';
    const text = fold([s.cliente, s.deal, s.stock, s.nota, s.telefono, cheque].filter(Boolean).join(' '));
    const digits = [s.telefono, s.deal, s.stock, cheque].map(v => String(v || '').replace(/\D/g, ''));
    const ok = words.every(w => {
      if (text.includes(w)) return true;
      const d = w.replace(/\D/g, '');
      return d.length >= 3 && d.length === w.replace(/[\s().+-]/g, '').length && digits.some(x => x.includes(d));
    });
    if (!ok) continue;
    vistas.add(s.id);
    const reparto = Array.isArray(s.reparto) ? s.reparto.filter(r => r && typeof r.vendedorId === 'string').slice(0, 20) : [{ vendedorId: p }];
    const a = (aprob[s.id] || {}).estado || 'pendiente';
    out.push({ id: s.id, fecha: s.fecha, cliente: String(s.cliente || ''), deal: String(s.deal || ''), stock: String(s.stock || ''),
      estado: s.caida ? 'caida' : c === 'rebotado' ? 'cancelada' : a, quien: reparto.map(r => nombre[r.vendedorId] || 'Sin nombre'), llega: esDia(s.carroLlega) ? s.carroLlega : '' });
  }
  out.sort((x, y) => y.fecha.localeCompare(x.fecha) || x.cliente.localeCompare(y.cliente));
  return out;
}

export default async function handler(req, res) {
  try {
    if (req.method !== 'POST' || !okPost(req)) return fail(res, 400, 'petición no válida');
    const user = await getUser(req);
    if (!user) return fail(res, 401, 'inicia sesión');
    const ctx = await contexto(user);
    if (!ctx.member) return fail(res, 403, 'tu cuenta no está en el equipo');
    const q = String((req.body && typeof req.body === 'object' && req.body.q) || '').trim().slice(0, 80);
    if (fold(q).replace(/\s/g, '').length < 2) return fail(res, 400, 'escribe al menos dos letras o números');
    const l = buscar(await sql`select path, data from docs where not gone and coll not in ('pagos', 'fbads', 'cargos', 'config', 'planes', 'tarifas')`, q);
    res.setHeader('Cache-Control', 'no-store');
    send(res, 200, { total: l.length, ventas: l.slice(0, TOPE) });
  } catch (e) {
    console.error('culpable:', e && e.name, e && e.message);
    fail(res, 500, 'no se pudo buscar');
  }
}
