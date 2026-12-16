// GET /api/rentable?desde=AAAA-MM-DD&hasta=AAAA-MM-DD -> qué tan rentable es el vendedor para la compañía.
// Al vendedor solo se le dice cuánto le falta si está en negativo; si está en positivo recibe neto null («al día»), sin la cifra.
// Recibe solo su resultado: el gasto de publicidad y las cuentas de los demás no salen del servidor.
// El administrador puede pedir el de cualquiera con &v=ID, y recibe también el desglose.
import { sql, getUser, contexto, send, fail } from './_lib.js';
import { rentabilidad } from './_rentable.js';

const dia = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !Number.isNaN(Date.parse(s));

export default async function handler(req, res) {
  try {
    if (req.method !== 'GET') return fail(res, 400, 'petición no válida');
    const user = await getUser(req);
    if (!user) return fail(res, 401, 'inicia sesión');
    const ctx = await contexto(user);
    if (!ctx.member) return fail(res, 403, 'tu cuenta no está en el equipo');
    const { desde, hasta, v } = req.query;
    if (!dia(desde) || !dia(hasta) || desde > hasta) return fail(res, 400, 'fechas no válidas');
    const vid = user.isAdmin && v ? String(v) : ctx.meId;
    const r = rentabilidad(await sql`select path, data from docs where not gone and coll <> 'pagos'`, vid, desde, hasta);
    if (!r) return send(res, 200, { aplica: false });
    const viejo = r.leido > 0 && Date.now() - r.leido > 3 * 3600e3;
    send(res, 200, { aplica: true, neto: user.isAdmin || r.neto < 0 ? r.neto : null, viejo, ...(user.isAdmin ? { detalle: { bruta: r.bruta, gasto: r.gasto, parte: r.parte, vendedores: r.vendedores } } : {}) });
  } catch (e) {
    console.error('rentable:', e && e.name, e && e.message);
    fail(res, 500, 'no se pudo calcular');
  }
}
