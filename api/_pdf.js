// Guardado de los PDF de las ventas. Van en su propia tabla para que no viajen con los datos de la página;
// la venta solo lleva la ficha: pdf = { n: nombre, t: tamaño, c: cuándo }.
import { sql } from './_lib.js';

export const MAX_PDF = 4e6;   // Vercel no acepta peticiones de más de 4.5 MB
const sinTabla = (e) => e && e.code === '42P01';

export async function guardarPdf(path, pdf, bytes) {
  const b64 = bytes.toString('base64');
  // el archivo y su ficha se guardan juntos: o quedan los dos, o ninguno
  const guardar = () => sql`with v as (update docs set data = data || ${JSON.stringify({ pdf })}::jsonb, ver = nextval('docs_ver') where path = ${path} and not gone returning path)
    insert into archivos (path, nombre, bytes) select path, ${pdf.n}, decode(${b64}, 'base64') from v
    on conflict (path) do update set nombre = excluded.nombre, bytes = excluded.bytes, creado = now() returning path`;
  try { return (await guardar()).length > 0; } catch (e) {
    if (!sinTabla(e)) throw e;
    await sql`create table if not exists archivos (path text primary key, nombre text not null, bytes bytea not null, creado timestamptz not null default now())`;
    return (await guardar()).length > 0;
  }
}

export async function leerPdf(path) {
  try {
    const r = await sql`select nombre, encode(bytes, 'base64') as b64 from archivos where path = ${path}`;
    return r.length ? { nombre: r[0].nombre, bytes: Buffer.from(r[0].b64, 'base64') } : null;
  } catch (e) { if (sinTabla(e)) return null; throw e; }
}

export async function quitarPdf(path) {
  try {
    await sql`with a as (delete from archivos where path = ${path}) update docs set data = data - 'pdf', ver = nextval('docs_ver') where path = ${path} and not gone and data ? 'pdf'`;
  } catch (e) { if (!sinTabla(e)) throw e; }
}

// al borrar una venta se borra también su archivo
export async function borrarArchivo(path) {
  try { await sql`delete from archivos where path = ${path}`; } catch (e) { if (!sinTabla(e)) console.error(e); }
}
