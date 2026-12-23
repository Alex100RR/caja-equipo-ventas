// Publicidad que se le cobra a cada vendedor con plan «paga su publicidad»: cada día, gasto total ÷ vendedores activos ese día.
// Se guarda en cargos/{vendedor} y la página lo resta de lo disponible para cobrar. Solo lo escribe el servidor.
// cargos/equipo recuerda quién estaba en el equipo cada día: un alta, una baja o un cambio de plan no altera lo ya cobrado.
// Un usuario marcado «no cuenta como vendedor» (fuera) no paga publicidad ni entra en la división, tampoco en los días ya guardados.
import { sql } from './_lib.js';
import { hoyEn } from './_facebook.js';

import { DESDE } from './_ventas.js';   // lo anterior se dio por saldado

export function calcular(filas, dias) {
  const fechas = Object.keys(dias).sort(), out = {};
  if (!fechas.length) return out;
  for (const f of fechas) for (const v of dias[f].paga) out[v] = out[v] || {};
  const gasto = {};
  for (const r of filas) if (r.f >= DESDE && Number(r.g) > 0) gasto[r.f] = (gasto[r.f] || 0) + Number(r.g);
  for (const d of Object.keys(gasto).sort()) {
    const e = dias[fechas.filter(f => f <= d).pop() || fechas[0]];   // el equipo de ese día o el último conocido
    if (e.n > 0) for (const v of e.paga) out[v][d] = Math.round(gasto[d] / e.n * 1e6) / 1e6;
  }
  return out;
}

const guardar = (path, data) => { const j = JSON.stringify(data); return sql`insert into docs (path, coll, data, ver) values (${path}, 'cargos', ${j}::jsonb, nextval('docs_ver'))
  on conflict (path) do update set data = excluded.data, ver = excluded.ver, gone = false`; };
const orden = (o) => JSON.stringify(Object.entries(o || {}).sort(([a], [b]) => a < b ? -1 : 1));

export async function cobrar(hoy = hoyEn()) {
  const rows = await sql`select path, data from docs where not gone and (coll in ('vendedores', 'planes', 'cargos') or path like 'fbads/api-%')`;
  const de = (c) => rows.filter(r => r.path.startsWith(c)).map(r => [r.path.slice(c.length), r.data]);
  const planes = new Map(de('planes/').map(([id, p]) => [id, p.plan])), cargos = new Map(de('cargos/'));
  const fuera = new Set(de('vendedores/').filter(([id, p]) => !id.includes('/') && p.fuera).map(([id]) => id));
  const activos = de('vendedores/').filter(([id, p]) => !id.includes('/') && !p.baja && !p.fuera && ['con_publicidad', 'sin_publicidad'].includes(planes.get(id))).map(([id]) => id);
  const guardado = (cargos.get('equipo') || {}).dias || {};
  const antes = Object.fromEntries(Object.entries(guardado).map(([f, d]) => { const q = (d.paga || []).filter(id => fuera.has(id)).length; return [f, q ? { n: d.n - q, paga: d.paga.filter(id => !fuera.has(id)) } : d]; }));
  const e = { n: activos.length, paga: activos.filter(id => planes.get(id) === 'con_publicidad').sort() };
  const dias = { ...antes, [hoy]: e };
  if (JSON.stringify(dias) !== JSON.stringify(guardado)) await guardar('cargos/equipo', { dias });
  const filas = de('fbads/api-').flatMap(([, d]) => Array.isArray(d.filas) ? d.filas : []);
  for (const [v, porDia] of Object.entries(calcular(filas, dias))) {
    const c = cargos.get(v);
    if (!c || orden(c.dias) !== orden(porDia)) await guardar('cargos/' + v, { desde: DESDE, dias: porDia });
  }
  // a quien ya no cuenta como vendedor se le quita lo que se le había cobrado
  for (const v of fuera) { const c = cargos.get(v); if (c && Object.keys(c.dias || {}).length) await guardar('cargos/' + v, { desde: DESDE, dias: {} }); }
}
