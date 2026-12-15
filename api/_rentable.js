// Qué tan rentable es un vendedor para la compañía en un periodo. Solo para quien no paga su publicidad:
//   ganancia bruta que dejó a la compañía  −  su parte del gasto de publicidad (gasto total ÷ vendedores activos)
// Las reglas de las ventas son las mismas de la página: cuentan las aprobadas que no se cancelaron, y cada una es del primer vendedor.
const n = (v) => Number(v) || 0;
const dia = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const dias = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1;

// un documento con "lote" trae muchas ventas; el documento propio de una venta manda sobre el lote
const conLotes = (docs) => {
  const out = {};
  for (const d of docs) if (d.lote && typeof d.lote === 'object') for (const [k, v] of Object.entries(d.lote)) if (v && typeof v === 'object') out[k] = { ...v, id: k };
  for (const d of docs) if (!d.lote) out[d.id] = d;
  return out;
};

export function rentabilidad(rows, vid, desde, hasta) {
  const de = {};
  for (const r of rows) { const k = r.path.lastIndexOf('/'), c = r.path.slice(0, k); (de[c] = de[c] || []).push({ ...r.data, id: r.path.slice(k + 1) }); }
  const perfiles = new Map((de.vendedores || []).map(p => [p.id, p])), planes = new Map((de.planes || []).map(p => [p.id, p.plan]));
  const activos = [...perfiles.values()].filter(p => !p.baja && ['con_publicidad', 'sin_publicidad'].includes(planes.get(p.id)));
  if (planes.get(vid) !== 'sin_publicidad' || !activos.some(p => p.id === vid)) return null;

  const aprob = conLotes(de.aprobaciones || []), chq = conLotes(de.cheques || []);
  let bruta = 0;
  for (const p of perfiles.keys()) for (const s of Object.values(conLotes(de[`vendedores/${p}/ventas`] || []))) {
    if (s.borrada || !dia(s.fecha) || s.fecha < desde || s.fecha > hasta) continue;
    const a = aprob[s.id] || {};
    if (a.estado !== 'aprobada' || (chq[s.id] || {}).estado === 'rebotado') continue;
    const reparto = Array.isArray(s.reparto) ? s.reparto.filter(r => r && typeof r.vendedorId === 'string').slice(0, 20) : [{ vendedorId: p }];
    if (!reparto.length || reparto[0].vendedorId !== vid) continue;
    bruta += n(s.gananciaBruta) - reparto.reduce((t, r) => t + n(a.reparto ? a.reparto[r.vendedorId] : a.ganancia), 0);
  }

  const fb = de.fbads || [], estado = fb.find(d => d.id === 'estado') || {}, conectado = !!estado.ok;
  const filas = fb.filter(d => d.id !== 'estado').flatMap(d => (Array.isArray(d.filas) ? d.filas : []).map(f => ({ ...f, api: d.id.startsWith('api-') })))
    .filter(f => dia(f.i) && dia(f.f) && f.f >= f.i && n(f.g) > 0 && (conectado ? f.api || f.f < estado.desde : !f.api));
  if (!filas.length) return null;   // sin gasto cargado no hay nada que restar
  let gasto = 0;
  for (const f of filas) { const x = f.i > desde ? f.i : desde, y = f.f < hasta ? f.f : hasta; if (x <= y) gasto += n(f.g) * dias(x, y) / dias(f.i, f.f); }

  const c = (v) => Math.round(v * 100 + 1e-6) / 100;   // medio centavo siempre sube, igual que en la página
  return { neto: c(bruta - gasto / activos.length), bruta: c(bruta), gasto: c(gasto), parte: c(gasto / activos.length), vendedores: activos.length, leido: n(estado.ok) };
}
