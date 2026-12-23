// Qué tan rentable es un vendedor para la compañía en un periodo. Solo para quien no paga su publicidad:
//   ganancia bruta que dejó a la compañía  −  su parte del gasto de publicidad (gasto total ÷ vendedores activos)
// Las reglas de las ventas son las mismas de la página: cuentan las aprobadas que no se cancelaron, y cada una es del primer vendedor.
import { agrupar, ventasBuenas, num as n, esDia as dia, centavos as c, DESDE } from './_ventas.js';
const dias = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1;

export function rentabilidad(rows, vid, desde, hasta) {
  const de = agrupar(rows);
  const perfiles = new Map((de.vendedores || []).map(p => [p.id, p])), planes = new Map((de.planes || []).map(p => [p.id, p.plan]));
  const activos = [...perfiles.values()].filter(p => !p.baja && !p.fuera && ['con_publicidad', 'sin_publicidad'].includes(planes.get(p.id)));
  if (planes.get(vid) !== 'sin_publicidad' || !activos.some(p => p.id === vid)) return null;

  let bruta = 0;
  for (const v of ventasBuenas(de)) if (v.partes[0][0] === vid && v.fecha >= desde && v.fecha <= hasta) bruta += v.bruta - v.partes.reduce((t, p) => t + p[1], 0);

  const fb = de.fbads || [], estado = fb.find(d => d.id === 'estado') || {}, conectado = !!estado.ok;
  const filas = fb.filter(d => d.id !== 'estado').flatMap(d => (Array.isArray(d.filas) ? d.filas : []).map(f => ({ ...f, api: d.id.startsWith('api-') })))
    .filter(f => dia(f.i) && dia(f.f) && f.f >= f.i && n(f.g) > 0 && (conectado ? f.api || f.f < estado.desde : !f.api));
  if (!filas.length) return null;   // sin gasto cargado no hay nada que restar
  let gasto = 0;
  for (const f of filas) { const x = [f.i, desde, DESDE].sort().pop(), y = f.f < hasta ? f.f : hasta; if (x <= y) gasto += n(f.g) * dias(x, y) / dias(f.i, f.f); }

  return { neto: c(c(bruta) - c(gasto / activos.length)), bruta: c(bruta), gasto: c(gasto), parte: c(gasto / activos.length), vendedores: activos.length, leido: n(estado.ok) };
}
