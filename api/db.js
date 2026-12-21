// Lectura y escritura de documentos. La página usa rutas tipo "pagos/abc" o "vendedores/x/ventas/y".
//   GET  /api/db?since=N  -> documentos que cambiaron desde la versión N (lo que este usuario puede ver)
//   POST /api/db          -> { op: set | update | delete | add, path, data }
import { randomBytes } from 'node:crypto';
import { sql, getUser, contexto, visible, puedeEscribir, dealRepetido, esDoc, esColl, collOf, okPost, send, fail } from './_lib.js';
import { borrarArchivo } from './_pdf.js';

const newId = () => randomBytes(15).toString('base64url');

export default async function handler(req, res) {
  try {
    const user = await getUser(req);
    if (!user) return fail(res, 401, 'inicia sesión');
    const ctx = await contexto(user);

    if (req.method === 'GET') {
      if (!ctx.member) return fail(res, 403, 'tu cuenta no está en el equipo');
      const since = Math.max(0, Number(req.query.since) || 0);
      const rows = since
        ? await sql`select path, data, gone, ver from docs where ver > ${since} order by ver`
        : await sql`select path, data, gone, ver from docs where not gone order by ver`;
      const docs = [], gone = [];
      let ver = since;
      for (const r of rows) {
        ver = Math.max(ver, Number(r.ver));
        const d = r.gone ? null : visible(user, ctx, r.path, r.data);
        if (d) docs.push({ path: r.path, data: d }); else if (since) gone.push(r.path);
      }
      return send(res, 200, { ver, docs, gone });
    }

    if (!okPost(req)) return fail(res, 400, 'petición no válida');
    const { op } = req.body || {};
    let { path, data } = req.body || {};
    if (!['set', 'update', 'delete', 'add'].includes(op)) return fail(res, 400, 'operación desconocida');
    if (op === 'add') { if (!esColl(path)) return fail(res, 400, 'ruta no válida'); path = `${path}/${newId()}`; }
    else if (!esDoc(path)) return fail(res, 400, 'ruta no válida');
    if (op === 'delete') data = {};
    if (!data || typeof data !== 'object' || Array.isArray(data)) return fail(res, 400, 'datos no válidos');
    const json = JSON.stringify(data);
    if (json.length > (user.isAdmin ? 900000 : 20000)) return fail(res, 413, 'demasiados datos');

    const no = await puedeEscribir(user, ctx, op, path, data);
    if (no) return fail(res, 403, no);
    const rep = await dealRepetido(op, path, data);
    if (rep) return fail(res, 409, rep);

    let out;
    if (op === 'update') out = await sql`update docs set data = data || ${json}::jsonb, ver = nextval('docs_ver') where path = ${path} and not gone returning ver`;
    else if (op === 'delete') out = await sql`update docs set data = '{}'::jsonb, gone = true, ver = nextval('docs_ver') where path = ${path} and not gone returning ver`;
    else out = await sql`insert into docs (path, coll, data, ver) values (${path}, ${collOf(path)}, ${json}::jsonb, nextval('docs_ver'))
                         on conflict (path) do update set data = excluded.data, ver = excluded.ver, gone = false returning ver`;
    if (op === 'update' && !out.length) return fail(res, 404, 'ese registro ya no existe');
    if (/\/ventas\//.test(path) && (op === 'delete' || data.borrada)) await borrarArchivo(path);
    send(res, 200, { ok: true, id: path.slice(path.lastIndexOf('/') + 1) });
  } catch (e) {
    console.error(e);
    fail(res, 500, 'error del servidor');
  }
}
