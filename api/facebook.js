// Trae el gasto de publicidad de Facebook y lo guarda en fbads/api-AAAA-MM; el estado de la conexión queda en fbads/estado.
//   GET  -> la tarea diaria de Vercel (vercel.json). No devuelve datos, y no repite si se leyó hace poco.
//   POST -> el administrador, al abrir la app o con «Actualizar ahora».
// La coleción fbads solo la ve el administrador (ver visible() en _lib.js).
import { sql, getUser, contexto, okPost, send, fail } from './_lib.js';
import { leerClaves, traer, mezclar } from './_facebook.js';
import { cobrar } from './_cargos.js';

const guardar = (path, data) => { const j = JSON.stringify(data); return sql`insert into docs (path, coll, data, ver) values (${path}, 'fbads', ${j}::jsonb, nextval('docs_ver'))
  on conflict (path) do update set data = excluded.data, ver = excluded.ver, gone = false`; };

export default async function handler(req, res) {
  try {
    const diaria = req.method === 'GET';
    if (!diaria) {
      if (!okPost(req)) return fail(res, 400, 'petición no válida');
      const user = await getUser(req);
      if (!user) return fail(res, 401, 'inicia sesión');
      await contexto(user);
      if (!user.isAdmin) return fail(res, 403, 'solo el administrador puede ver la publicidad');
    }
    const claves = leerClaves(process.env.FACEBOOK_TOKEN);
    if (!claves.length) return send(res, 200, { configurado: false });

    const rows = await sql`select path, data from docs where coll = 'fbads' and not gone and (path = 'fbads/estado' or path like 'fbads/api-%')`;
    const estado = (rows.find(r => r.path === 'fbads/estado') || {}).data || {};
    const hace = Date.now() - (Number(estado.intento) || 0);
    if (hace < 60e3 || (!estado.falta && diaria && hace < 3 * 3600e3)) {
      if (!estado.falta) await cobrar();   // el gasto está al día, pero el equipo pudo cambiar
      return send(res, 200, { configurado: true, reciente: true });
    }

    const ahora = new Date();
    await guardar('fbads/estado', { ...estado, intento: ahora.getTime() });
    const { cuentas, leidas, errores } = await traer(claves, estado.cuentas || [], { ahora });

    const meses = Object.fromEntries(rows.filter(r => r.path !== 'fbads/estado').map(r => [r.path.slice('fbads/api-'.length), r.data.filas || []]));
    const firma = (l) => JSON.stringify(l.map(r => [r.i, r.a, r.c, r.g, r.p, r.t]));
    for (const [m, filas] of Object.entries(mezclar(meses, leidas))) if (!meses[m] || firma(meses[m]) !== firma(filas)) await guardar('fbads/api-' + m, { filas });

    // si una clave falló, sus cuentas no vienen en la lista: se conservan las de antes para no volver a leer el año entero
    const vistas = new Set(cuentas.map(c => c.id)), lista = [...cuentas, ...(errores.length ? (estado.cuentas || []).filter(c => !vistas.has(c.id)) : [])];
    const desde = lista.map(c => c.desde).filter(Boolean).sort()[0] || '';
    const falta = cuentas.some(c => c.falta);
    await guardar('fbads/estado', { intento: ahora.getTime(), ok: leidas.length ? ahora.getTime() : Number(estado.ok) || 0, desde, cuentas: lista, errores, falta });
    if (!falta) await cobrar();
    if (diaria) return send(res, 200, { configurado: true, ok: !errores.length });
    send(res, 200, { configurado: true, cuentas: cuentas.length, leidas: leidas.length, errores, falta });
  } catch (e) {
    console.error('facebook:', e && e.name, e && e.message);
    fail(res, 500, 'no se pudo leer el gasto de Facebook');
  }
}
