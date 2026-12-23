// GET /api/ranking?desde=AAAA-MM-DD&hasta=AAAA-MM-DD -> { totales: { vendedor: [carros, dinero ganado] } }
// Para que cada vendedor vea su puesto real. Solo salen los dos totales de cada quien: ni clientes, ni ventas, ni lo que gana la compañía.
import { sql, getUser, contexto, send, fail } from './_lib.js';
import { agrupar, ventasBuenas, esDia, centavos } from './_ventas.js';

export function ranking(rows, desde, hasta) {
  const t = {};
  for (const v of ventasBuenas(agrupar(rows))) {
    const cuenta = v.fecha >= desde && v.fecha <= hasta;
    v.partes.forEach(([id, g], i) => { const x = t[id] = t[id] || [0, 0]; if (cuenta) { if (!i) x[0]++; x[1] += g; } });
  }
  for (const { id, plan } of agrupar(rows).planes || []) if (['bdc', 'asistente', 'independiente'].includes(plan)) delete t[id];   // ni el BDC ni el asistente venden, y el independiente no compite: no entran en el ranking
  for (const p of agrupar(rows).vendedores || []) if (p.fuera) delete t[p.id];   // marcado «no cuenta como vendedor»
  for (const x of Object.values(t)) x[1] = centavos(x[1]);
  return t;
}

export default async function handler(req, res) {
  try {
    if (req.method !== 'GET') return fail(res, 400, 'petición no válida');
    const user = await getUser(req);
    if (!user) return fail(res, 401, 'inicia sesión');
    const ctx = await contexto(user);
    if (!ctx.member) return fail(res, 403, 'tu cuenta no está en el equipo');
    if (ctx.bdc) return fail(res, 403, 'tu tipo de usuario no ve los rankings');
    const { desde, hasta } = req.query;
    if (!esDia(desde) || !esDia(hasta) || desde > hasta) return fail(res, 400, 'fechas no válidas');
    send(res, 200, { totales: ranking(await sql`select path, data from docs where not gone and coll not in ('pagos', 'fbads', 'cargos', 'config')`, desde, hasta) });
  } catch (e) {
    console.error('ranking:', e && e.name, e && e.message);
    fail(res, 500, 'no se pudo calcular');
  }
}
