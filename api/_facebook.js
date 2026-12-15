// Lee de la API de Meta el gasto diario de cada campaña. Solo lectura: no puede tocar los anuncios (permiso ads_read).
const API = 'https://graph.facebook.com/v26.0';
export const VENTANA = 28;   // Meta corrige el gasto de los últimos 28 días: se vuelve a pedir completo cada vez
const BORRADAS = 'Campañas eliminadas o archivadas';

// FACEBOOK_TOKEN: una clave, o varias separadas por coma o salto de línea. Cada una puede llevar nombre: «Portafolio Norte=EAAB…».
export function leerClaves(texto) {
  return String(texto || '').replace(/﻿/g, '').split(/[\r\n,;]+/).map(t => t.trim()).filter(Boolean).map(t => {
    const k = t.indexOf('=');
    return k > 0 ? { nombre: t.slice(0, k).trim(), token: t.slice(k + 1).trim() } : { nombre: '', token: t };
  }).filter(c => c.token);
}

const dia = (s, n) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const diasEntre = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
export function hoyEn(zona, ahora = new Date()) {
  const f = (tz) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(ahora);
  try { return f(zona || 'America/New_York'); } catch (e) { return f('America/New_York'); }
}

class ErrorMeta extends Error { constructor(m, code, sub) { super(m); this.code = code; this.sub = sub; } }
function explicar(e) {
  if (e.code === 190) return 'la clave de Facebook venció o fue revocada; hay que generar una nueva';
  if (e.code === 10 || (e.code >= 200 && e.code < 300)) return 'la clave no tiene permiso para leer esta cuenta';
  if ([4, 17, 32, 613, 80000, 80004].includes(e.code)) return 'Facebook pidió esperar por demasiadas consultas; se reintenta solo';
  return e instanceof ErrorMeta ? `Facebook respondió con el error ${e.code || 'desconocido'}` : 'Facebook no respondió a tiempo';
}

// La clave va en el encabezado, nunca en la dirección. Para pasar de página se usa el cursor, no el enlace «next», que la lleva dentro.
async function pedir(token, ruta, params) {
  const filas = []; let after = '';
  for (let n = 0; n < 60; n++) {
    const q = new URLSearchParams({ ...params, ...(after ? { after } : {}) });
    const r = await fetch(`${API}/${ruta}?${q}`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20000) });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j || j.error) { const e = (j && j.error) || {}; throw new ErrorMeta('meta', Number(e.code) || 0, Number(e.error_subcode) || 0); }
    filas.push(...(j.data || []));
    after = j.paging && j.paging.next && j.paging.cursors && j.paging.cursors.after;
    if (!after) return filas;
  }
  throw new ErrorMeta('demasiadas páginas', 1, 0);
}

async function cuentasDe(clave) {
  const base = 'account_id,name,currency,timezone_name';
  let l;
  // el nombre del portafolio puede exigir otro permiso: si Meta lo niega, se sigue sin él
  try { l = await pedir(clave.token, 'me/adaccounts', { fields: base + ',business{id,name}', limit: '100' }); }
  catch (e) { if (!(e instanceof ErrorMeta) || e.code === 190) throw e; l = await pedir(clave.token, 'me/adaccounts', { fields: base, limit: '100' }); }
  return l.map(a => ({ id: String(a.account_id), n: String(a.name || a.account_id).slice(0, 80), p: String((a.business && a.business.name) || clave.nombre || a.name || a.account_id).slice(0, 80), moneda: a.currency || 'USD', zona: a.timezone_name || '', token: clave.token }));
}

// Gasto por campaña y día de una cuenta. Si el rango pesa demasiado, se parte por la mitad.
async function gastoDe(c, a, b) {
  const q = { time_increment: '1', time_range: JSON.stringify({ since: a, until: b }), limit: '500' };
  let camp, tot;
  try {
    [camp, tot] = await Promise.all([
      pedir(c.token, `act_${c.id}/insights`, { ...q, level: 'campaign', fields: 'campaign_id,campaign_name,spend' }),
      pedir(c.token, `act_${c.id}/insights`, { ...q, level: 'account', fields: 'spend' })
    ]);
  } catch (e) {
    const pesado = !(e instanceof ErrorMeta) || e.sub === 1487534 || e.code === 1 || e.code === 2;
    const n = diasEntre(a, b);
    if (!pesado || n < 1) throw e;
    const m = dia(a, Math.floor(n / 2));
    return [...await gastoDe(c, a, m), ...await gastoDe(c, dia(m, 1), b)];
  }
  const acc = new Map(), porDia = {};
  const suma = (d, id, nombre, g) => { const k = d + '|' + id, x = acc.get(k) || { c: nombre, i: d, f: d, g: 0, p: c.p, t: c.n, a: c.id }; x.g += g; acc.set(k, x); };
  for (const r of camp) { const g = Number(r.spend) || 0; if (g > 0) { suma(r.date_start, r.campaign_id, String(r.campaign_name || r.campaign_id).slice(0, 120), g); porDia[r.date_start] = (porDia[r.date_start] || 0) + g; } }
  // el total de la cuenta incluye campañas borradas que no salen en la lista: la diferencia se anota aparte
  for (const r of tot) { const resto = (Number(r.spend) || 0) - (porDia[r.date_start] || 0); if (resto > 0.01) suma(r.date_start, 'x', BORRADAS, resto); }
  return [...acc.values()].map(r => ({ ...r, g: Math.round(r.g * 100) / 100 }));
}

// Trae lo que falta. «previas»: cuentas de la última vez ({ id, desde, ok }). Devuelve las cuentas, y por cada una leída su rango y sus filas.
export async function traer(claves, previas = [], { limite = 45000, ahora = new Date() } = {}) {
  const fin = Date.now() + limite, errores = [], cuentas = new Map();
  for (const k of claves) {
    try { for (const c of await cuentasDe(k)) if (!cuentas.has(c.id)) cuentas.set(c.id, c); }
    catch (e) { errores.push((k.nombre ? k.nombre + ': ' : '') + explicar(e)); }
  }
  const antes = new Map(previas.map(p => [p.id, p])), leidas = [], salida = [];
  const cola = [...cuentas.values()].sort((x, y) => ((antes.get(x.id) || {}).ok || 0) - ((antes.get(y.id) || {}).ok || 0));
  const trabajar = async () => {
    for (let c; (c = cola.shift());) {
      const p = antes.get(c.id) || {}, info = { id: c.id, n: c.n, p: c.p, desde: p.desde || '', ok: p.ok || 0, error: '' };
      salida.push(info);
      if (c.moneda !== 'USD') { info.error = `está en ${c.moneda}, no en dólares: su gasto no se suma`; continue; }
      if (Date.now() > fin) { info.falta = true; continue; }
      const hoy = hoyEn(c.zona, ahora), enero = hoy.slice(0, 4) + '-01-01';
      // la primera vez, desde enero; después, la ventana que Meta corrige (y más atrás si estuvo días sin leerse)
      let a = enero;
      if (p.desde && p.ok) { a = dia(hoyEn(c.zona, new Date(p.ok)), -VENTANA); if (a < p.desde) a = p.desde; }
      const desde = a, filas = [];
      try {
        while (a <= hoy) { const finMes = dia(dia(a.slice(0, 7) + '-01', 32).slice(0, 7) + '-01', -1), b = finMes < hoy ? finMes : hoy; filas.push(...await gastoDe(c, a, b)); a = dia(b, 1); }
        leidas.push({ id: c.id, a: desde, b: hoy, filas });
        info.ok = ahora.getTime(); info.desde = p.desde || desde;
      } catch (e) { info.error = explicar(e); }
    }
  };
  await Promise.all([trabajar(), trabajar(), trabajar(), trabajar()]);
  return { cuentas: salida.sort((x, y) => x.p.localeCompare(y.p) || x.n.localeCompare(y.n)), leidas, errores };
}

// Mezcla lo leído con los meses guardados: de cada cuenta se reemplaza solo el rango que se volvió a leer.
export function mezclar(meses, leidas) {
  const out = {};
  for (const [m, filas] of Object.entries(meses)) out[m] = filas.filter(r => !leidas.some(l => l.id === r.a && r.i >= l.a && r.i <= l.b));
  for (const l of leidas) for (const r of l.filas) (out[r.i.slice(0, 7)] = out[r.i.slice(0, 7)] || []).push(r);
  for (const l of Object.values(out)) l.sort((x, y) => x.i.localeCompare(y.i) || x.a.localeCompare(y.a) || x.c.localeCompare(y.c));
  return out;
}
