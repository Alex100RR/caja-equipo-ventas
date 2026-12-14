// Crea la tabla en Neon y carga los datos de demo-data.js.
//   node --env-file=.env.local scripts/seed.mjs            (no toca nada si la base ya tiene datos)
//   node --env-file=.env.local scripts/seed.mjs --reset    (borra todo y vuelve a cargar)
import fs from 'node:fs';
import vm from 'node:vm';
import { neon } from '@neondatabase/serverless';

const sql = neon(process.env.DATABASE_URL);

await sql`create sequence if not exists docs_ver`;
await sql`create table if not exists docs (
  path text primary key,
  coll text not null,
  data jsonb not null default '{}'::jsonb,
  ver  bigint not null,
  gone boolean not null default false
)`;
await sql`create index if not exists docs_ver_idx on docs (ver)`;
await sql`create index if not exists docs_coll_idx on docs (coll)`;

const [{ n }] = await sql`select count(*)::int as n from docs`;
if (n && !process.argv.includes('--reset')) { console.log(`La base ya tiene ${n} documentos; no se cargó nada (usa --reset para recargar).`); process.exit(0); }
if (n) await sql`truncate docs`;

const w = {};
vm.runInNewContext(fs.readFileSync(new URL('../demo-data.js', import.meta.url), 'utf8'), { window: w });
const D = w.CAJA_DEMO;
const docs = [];
const put = (path, { id, ...data }) => docs.push([path, data]);
for (const v of D.vendedores || []) put('vendedores/' + v.id, v);
for (const [id, plan] of Object.entries(D.planes || {})) put('planes/' + id, { plan });
if (D.tarifas) put('config/tarifas', D.tarifas);
for (const k of ['aprobaciones', 'cheques', 'pagos']) for (const d of D[k] || []) put(`${k}/${d.id}`, d);
for (const [vid, list] of Object.entries(D.ventas || {})) for (const d of list) put(`vendedores/${vid}/ventas/${d.id}`, d);

for (let i = 0; i < docs.length; i += 25) {
  await sql.transaction(docs.slice(i, i + 25).map(([path, data]) =>
    sql`insert into docs (path, coll, data, ver) values (${path}, ${path.slice(0, path.lastIndexOf('/'))}, ${JSON.stringify(data)}::jsonb, nextval('docs_ver'))`));
}
const porColl = await sql`select coll, count(*)::int as n from docs group by coll order by coll`;
console.log(`Cargados ${docs.length} documentos.`);
for (const r of porColl) console.log(`  ${r.coll}: ${r.n}`);
