// Las ventas que cuentan, con las mismas reglas de la página: aprobadas, no canceladas, borradas ni declaradas negocio caído. Cada venta es del primer vendedor de su reparto.
export const DESDE = '2026-12-01';   // la publicidad cuenta desde este día, para la compañía y para todos los vendedores
export const num = (v) => Number(v) || 0;
export const esDia = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
export const centavos = (v) => Math.round(v * 100 + 1e-6) / 100;   // medio centavo siempre sube, igual que en la página

// un documento con "lote" trae muchas ventas; el documento propio de una venta manda sobre el lote
const conLotes = (docs) => {
  const out = {};
  for (const d of docs) if (d.lote && typeof d.lote === 'object') for (const [k, v] of Object.entries(d.lote)) if (v && typeof v === 'object') out[k] = { ...v, id: k };
  for (const d of docs) if (!d.lote) out[d.id] = d;
  return out;
};

// documentos agrupados por colección
export function agrupar(rows) {
  const de = {};
  for (const r of rows) { const k = r.path.lastIndexOf('/'), c = r.path.slice(0, k); (de[c] = de[c] || []).push({ ...r.data, id: r.path.slice(k + 1) }); }
  return de;
}

// [{ fecha, bruta, partes: [[vendedor, ganancia], …] }], el primero de partes es el vendedor principal
export function ventasBuenas(de) {
  const aprob = conLotes(de.aprobaciones || []), chq = conLotes(de.cheques || []), out = [];
  for (const { id: p } of de.vendedores || []) for (const s of Object.values(conLotes(de[`vendedores/${p}/ventas`] || []))) {
    const a = aprob[s.id] || {};
    if (s.borrada || s.caida || !esDia(s.fecha) || a.estado !== 'aprobada' || (chq[s.id] || {}).estado === 'rebotado') continue;
    const reparto = Array.isArray(s.reparto) ? s.reparto.filter(r => r && typeof r.vendedorId === 'string').slice(0, 20) : [{ vendedorId: p }];
    if (reparto.length) out.push({ fecha: s.fecha, bruta: num(s.gananciaBruta), partes: reparto.map(r => [r.vendedorId, num(a.reparto ? a.reparto[r.vendedorId] : a.ganancia)]) });
  }
  return out;
}
