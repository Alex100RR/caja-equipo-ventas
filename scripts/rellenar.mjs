// Genera ventas de prueba (con sus aprobaciones, cheques y pagos) desde dic 2025 hasta la fecha de demo-data.js.
//   node scripts/rellenar.mjs                                   (solo genera y comprueba)
//   node scripts/rellenar.mjs --demo                            (además reescribe demo-data.js)
//   node --env-file=.env.local scripts/rellenar.mjs --db=VER    (BORRA ventas, aprobaciones, cheques y pagos de la base y carga las nuevas;
//                                                                VER es la última versión respaldada: si hay cambios posteriores, no toca nada)
// No toca vendedores, planes, tarifas ni anuncios.
import fs from 'node:fs';
import vm from 'node:vm';

const DEMO = new URL('../demo-data.js', import.meta.url);
const w = {}; vm.runInNewContext(fs.readFileSync(DEMO, 'utf8'), { window: w });
const D = w.CAJA_DEMO, HOY = '2026-12-14', POR = 'u_XjzvZA2RmmRIe2b30omRBw';

let semilla = 20261214;
const rnd = () => { semilla = (semilla + 0x6D2B79F5) | 0; let t = Math.imul(semilla ^ (semilla >>> 15), 1 | semilla); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const ent = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const uno = (l) => l[Math.floor(rnd() * l.length)];
const peso = (o) => { const e = Object.entries(o); let x = rnd() * e.reduce((a, [, p]) => a + p, 0); for (const [k, p] of e) if ((x -= p) < 0) return k; return e[0][0]; };
const mas = (f, n) => new Date(Date.parse(f + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);

// carros por mes; diciembre de 2026 va hasta el día 14
const MESES = { '2025-12': 74, '2026-01': 62, '2026-02': 71, '2026-03': 85, '2026-04': 93, '2026-05': 101, '2026-06': 108, '2026-07': 104, '2026-08': 90, '2026-09': 82, '2026-10': 77, '2026-11': 88, '2026-12': 41 };
const SUELTOS = '2026-11';   // desde este mes cada venta es un documento propio; antes, un lote por mes
const PESOS = { 'v-andy2-n': 12, 'v-ania-araujo': 11, 'v-arlet-n': 6, 'v-ashelen-n': 13, 'v-dalia-n': 12, 'v-elizabeth-m': 6, 'v-ely-n': 9, 'v-ernesto-n': 12, 'v-kelo-n': 11, 'v-thiago-n': 8 };
const BAJOS = { 800: 3, 900: 4, 1000: 8, 1100: 5, 1200: 9, 1300: 6, 1400: 9, 1500: 11, 1600: 10, 1700: 18, 1800: 10, 1900: 7 };
const ALTOS = { 2100: 3, 2200: 5, 2300: 3, 2400: 3, 2500: 6, 2800: 3, 3000: 5, 3500: 3, 4000: 2, 4500: 1, 5000: 1 };
const N = 'Carlos Luis Miguel Laura Ana Paola María José Sofía Rosa Pedro Jorge Raúl Yanet Andrés Roberto Yusleidy Carmen Iván Daniel Lázaro Mayelín Osvaldo Claudia Yoel Marta Reinier Lisandra Frank Beatriz'.split(' ');
const A = 'Díaz Vega Suárez Núñez Ramos Pérez Cabrera López Martínez García Domínguez Morales Rojas Fuentes Fernández Rodríguez Hernández Castillo Méndez Torres Acosta Valdés Peña Cruz Leyva Soto'.split(' ');

const plan = (v) => D.planes[v], centavos = (x) => Math.round(x * 100) / 100;
const total = (v, b) => {   // misma regla que capFor en index.html
  const con = plan(v) === 'con_publicidad';
  if (!con && b > 1200 && b < 1700) return 600;
  if (b < 1700) return centavos(b * (con ? 0.6 : 0.5));
  if (b < 2000) return D.tarifas[plan(v)];
  return Math.max(con ? 1200 : 800, b > 2000 ? centavos(b / 2) : 0);
};

const ventas = [], aprob = [], cheq = [], pagos = [];
for (const [mes, n] of Object.entries(MESES)) {
  const fin = mes === HOY.slice(0, 7) ? Number(HOY.slice(8)) : new Date(Date.UTC(+mes.slice(0, 4), +mes.slice(5), 0)).getUTCDate();
  const dias = Array.from({ length: n }, () => { let f; do f = `${mes}-${String(ent(1, fin)).padStart(2, '0')}`; while (new Date(f + 'T12:00:00Z').getUTCDay() === 0 && rnd() < 0.8); return f; }).sort();
  dias.forEach((fecha, i) => {
    const id = `p${mes.slice(2, 4)}${mes.slice(5)}-${String(i + 1).padStart(3, '0')}`, v = peso(PESOS);
    const r = rnd(), bruta = Number(r < 0.83 ? peso(BAJOS) : r < 0.88 ? 2000 : peso(ALTOS));
    const t = total(v, bruta), reparto = [{ vendedorId: v, monto: t }];
    if (rnd() < 0.18) { let o; do o = peso(PESOS); while (o === v); const s = Math.round(t * uno([0.5, 0.5, 0.4, 0.3]) / 10) * 10; reparto[0].monto = centavos(t - s); reparto.push({ vendedorId: o, monto: s }); }
    const p = rnd(), interno = p < 0.17 ? uno([100, 150, 200, 250, 300, 400, 500]) : 0, dealer = p >= 0.17 && p < 0.28 ? uno([200, 300, 500, 800, 1000, 1500]) : 0;
    const creado = Date.parse(fecha + (fecha === HOY ? 'T13:30:00Z' : `T${ent(15, 22)}:${String(ent(0, 59)).padStart(2, '0')}:00Z`)) + i;
    ventas.push({ id, fecha, cliente: `${uno(N)} ${uno(A)}`, telefono: '+1786555' + String(ent(0, 9999)).padStart(4, '0'), deal: String(ent(10000, 99999)), gananciaBruta: bruta, reparto, metodo: 'cheque', chequeFecha: fecha, monto: t, prestamoDealer: dealer, prestamoInterno: interno, nota: 'Venta de prueba', creado, registradoPor: POR });
    const edad = (Date.parse(HOY) - Date.parse(fecha)) / 864e5;
    if (edad <= 2 && rnd() < 0.75) return;   // recién reportada: por aprobar
    const ok = rnd() >= 0.03;
    aprob.push({ id, estado: ok ? 'aprobada' : 'rechazada', reparto: Object.fromEntries(reparto.map(x => [x.vendedorId, x.monto])), por: POR, cuando: creado + 36e5 * (fecha === HOY ? 0.2 : 1) });
    if (!ok) return;
    // sin el préstamo interno saldado, el cheque no se cobra
    const saldado = interno ? rnd() < (edad > 60 ? 0.99 : edad > 30 ? 0.8 : 0.4) : null, cobro = mas(fecha, ent(3, 10));
    if (saldado === false) return;
    if (cobro > HOY) { if (saldado) cheq.push({ id, prestamoSaldado: true }); return; }
    cheq.push({ id, estado: rnd() < 0.03 ? 'rebotado' : 'cobrado', fecha: cobro, vendedorId: v, por: POR, ...(saldado ? { prestamoSaldado: true } : {}) });
  });
}

// un pago por vendedor y mes, el día 11, por todo lo cobrado hasta el fin del mes anterior
const V = new Map(ventas.map(s => [s.id, s])), MES = 'enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre'.split(' ');
const cobrado = (vid, hasta) => cheq.filter(c => c.estado === 'cobrado' && c.fecha <= hasta).reduce((a, c) => a + V.get(c.id).reparto.filter(r => r.vendedorId === vid).reduce((x, r) => x + r.monto, 0), 0);
const pagado = Object.fromEntries(Object.keys(PESOS).map(v => [v, 0]));
Object.keys(MESES).slice(0, -1).forEach((mes, i) => Object.keys(PESOS).forEach((v, j) => {
  const sig = Object.keys(MESES)[i + 1], monto = centavos(cobrado(v, mes + '-31') - pagado[v]);
  if (monto <= 0) return;
  pagado[v] += monto;
  pagos.push({ id: `pp${mes.slice(2, 4)}${mes.slice(5)}-${v.slice(2)}`, vendedorId: v, monto, fecha: sig + '-11', nota: `Pago de ventas de ${MES[+mes.slice(5) - 1]}`, creado: Date.parse(sig + '-11T17:00:00Z') + j * 6e4, por: POR });
}));

// ---------- comprobaciones ----------
const falla = (m) => { throw new Error(m); };
for (const s of ventas) {
  if (centavos(s.reparto.reduce((a, r) => a + r.monto, 0)) !== total(s.reparto[0].vendedorId, s.gananciaBruta)) falla('reparto ' + s.id);
  if (s.fecha > HOY || s.creado > Date.now() || s.reparto.some(r => !(r.monto > 0))) falla('venta ' + s.id);
}
if (new Set(ventas.map(s => s.id)).size !== ventas.length) falla('ids repetidos');
const menos = ventas.filter(s => s.gananciaBruta < 2000).length;
const cuenta = (l, f) => l.reduce((m, x) => { const k = f(x); m[k] = (m[k] || 0) + 1; return m; }, {});
console.log('ventas', ventas.length, cuenta(ventas, s => s.fecha.slice(0, 7)));
console.log('broker fee < 2000:', menos, (100 * menos / ventas.length).toFixed(1) + '%', '| = 2000:', ventas.filter(s => s.gananciaBruta === 2000).length, '| > 2000:', ventas.filter(s => s.gananciaBruta > 2000).length);
console.log('aprobaciones', cuenta(aprob, a => a.estado), 'por aprobar', ventas.length - aprob.length, '| cheques', cuenta(cheq, c => c.estado || 'solo préstamo'), '| pagos', pagos.length);
console.log('por cobrar', Object.fromEntries(Object.keys(PESOS).map(v => [v, centavos(cobrado(v, HOY) - pagado[v])])));

// ---------- documentos ----------
const docs = [], meter = (coll, id, data) => docs.push({ path: `${coll}/${id}`, coll, data });
const agrupar = (lista, coll) => {
  const lotes = {};
  for (const { id, ...d } of lista) {
    const mes = V.get(id).fecha.slice(0, 7), c = coll(id);
    if (mes >= SUELTOS) meter(c, id, d); else ((lotes[c + '/lote-' + mes] ||= { c, mes, lote: {} }).lote)[id] = d;
  }
  for (const { c, mes, lote } of Object.values(lotes)) meter(c, 'lote-' + mes, { mes, lote });
};
agrupar(ventas, (id) => `vendedores/${V.get(id).reparto[0].vendedorId}/ventas`);
agrupar(aprob, () => 'aprobaciones'); agrupar(cheq, () => 'cheques');
for (const { id, ...d } of pagos) meter('pagos', id, d);
console.log('documentos', docs.length);

if (process.argv.includes('--demo')) {
  const de = (c) => docs.filter(d => d.coll === c).map(d => ({ id: d.path.split('/').pop(), ...d.data }));
  D.fecha = HOY; D.aprobaciones = de('aprobaciones'); D.cheques = de('cheques'); D.pagos = de('pagos');
  D.ventas = Object.fromEntries(Object.keys(PESOS).map(v => [v, de(`vendedores/${v}/ventas`)]));
  fs.writeFileSync(DEMO, 'window.CAJA_DEMO=' + JSON.stringify(D) + ';\n'); console.log('demo-data.js reescrito');
}

const arg = process.argv.find(a => a.startsWith('--db='));
if (arg) {
  const { neon } = await import('@neondatabase/serverless');
  const sql = neon(process.env.DATABASE_URL.trim()), esperado = Number(arg.slice(5));
  const [{ m }] = await sql`select max(ver)::bigint as m from docs`;
  if (!esperado || Number(m) !== esperado) falla(`la base cambió desde el respaldo (versión ${m}, respaldada ${arg.slice(5)}); no se tocó nada`);
  const json = JSON.stringify(docs);
  const [fuera] = await sql.transaction([
    sql`update docs set data = '{}'::jsonb, gone = true, ver = nextval('docs_ver') where not gone and (coll in ('aprobaciones', 'cheques', 'pagos') or coll like 'vendedores/%/ventas') returning path`,
    sql`insert into docs (path, coll, data, ver) select path, coll, data, nextval('docs_ver') from jsonb_to_recordset(${json}::jsonb) as x(path text, coll text, data jsonb)
        on conflict (path) do update set coll = excluded.coll, data = excluded.data, ver = excluded.ver, gone = false`
  ]);
  console.log('base: quitados', fuera.length, '· cargados', docs.length, await sql`select split_part(coll, '/', 1) || case when coll like '%/ventas' then ' ventas' else '' end as c, count(*)::int as n from docs where not gone group by 1 order by 1`);
}
