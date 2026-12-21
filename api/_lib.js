// Piezas comunes del backend: conexión a Neon, sesión y permisos.
import { neon } from '@neondatabase/serverless';
import { SignJWT, jwtVerify, createRemoteJWKSet } from 'jose';

// Los valores de entorno se limpian de espacios y marcas invisibles (BOM) que a veces se cuelan al guardarlos.
const env = (k) => String(process.env[k] || '').replace(/^[\s\uFEFF]+|[\s\uFEFF]+$/g, '');

export const sql = neon(env('DATABASE_URL'));

const COOKIE = 'caja_s';
const DAYS = 30;
const secret = () => new TextEncoder().encode(env('SESSION_SECRET'));
const admins = () => env('ADMIN_EMAILS').toLowerCase().split(/[\s,;]+/).filter(Boolean);
export const googleClientId = () => env('GOOGLE_CLIENT_ID');
export const configurado = () => !!(env('GOOGLE_CLIENT_ID') && env('SESSION_SECRET'));
export const normCorreo = (t) => String(t || '').trim().toLowerCase();

export const send = (res, status, body) => { res.statusCode = status; res.setHeader('content-type', 'application/json; charset=utf-8'); res.setHeader('cache-control', 'no-store'); res.end(JSON.stringify(body)); };
export const fail = (res, status, error) => send(res, status, { error });

// Las escrituras llevan un encabezado propio: un formulario de otro sitio no puede mandarlo.
export const okPost = (req) => req.method === 'POST' && req.headers['x-caja'] === '1' && String(req.headers['content-type'] || '').includes('application/json');

// ---------- sesión ----------
const googleKeys = createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
export async function verifyGoogle(credential) {
  const { payload } = await jwtVerify(String(credential || ''), googleKeys, {
    issuer: ['https://accounts.google.com', 'accounts.google.com'], audience: env('GOOGLE_CLIENT_ID')
  });
  if (!payload.sub || !payload.email || payload.email_verified !== true) throw new Error('correo sin verificar');
  return { uid: 'g' + payload.sub, email: normCorreo(payload.email), name: String(payload.name || ''), picture: String(payload.picture || '') };
}

const cookieLine = (value, maxAge) => `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
export async function startSession(res, u) {
  const token = await new SignJWT({ email: u.email, name: u.name, picture: u.picture })
    .setProtectedHeader({ alg: 'HS256' }).setSubject(u.uid).setIssuedAt().setExpirationTime(`${DAYS}d`).sign(secret());
  res.setHeader('set-cookie', cookieLine(token, DAYS * 86400));
}
export const endSession = (res) => res.setHeader('set-cookie', cookieLine('', 0));

export async function getUser(req) {
  if (!env('SESSION_SECRET')) return null;
  const m = String(req.headers.cookie || '').match(new RegExp('(?:^|;\\s*)' + COOKIE + '=([^;]+)'));
  if (!m) return null;
  try {
    const { payload } = await jwtVerify(m[1], secret(), { algorithms: ['HS256'] });
    const email = normCorreo(payload.email);
    return { uid: String(payload.sub), email, name: String(payload.name || ''), picture: String(payload.picture || ''), isAdmin: admins().includes(email) };
  } catch (e) { return null; }
}

// ---------- quién es quién ----------
// Igual que en la app: un usuario creado por el administrador (manual) queda vinculado a una cuenta por su campo "cuenta".
export async function contexto(user) {
  const rows = await sql`select path, data from docs where coll = 'vendedores' and not gone`;
  const profiles = rows.map(r => ({ id: r.path.slice('vendedores/'.length), ...r.data }));
  // Además del dueño (ADMIN_EMAILS), es administrador quien tenga un usuario de tipo "admin" con su correo de Google.
  if (profiles.some(p => p.rol === 'admin' && !p.baja && (p.cuenta === user.uid || (p.manual && normCorreo(p.correo) === user.email)))) user.isAdmin = true;
  const linked = profiles.find(p => p.cuenta === user.uid && !p.baja);
  const own = profiles.find(p => p.id === user.uid);
  let member = user.isAdmin || !!linked;
  if (!member && own && !own.baja) member = (await sql`select 1 from docs where path = ${'planes/' + user.uid} and not gone`).length > 0;
  const meId = linked ? linked.id : user.uid;
  return { profiles, linked, own, member, meId, mine: new Set([user.uid, meId]), bdc: !user.isAdmin && ['bdc', 'asistente'].includes((linked || own || {}).rol), espectador: !user.isAdmin && ['espectador', 'manager'].includes((linked || own || {}).rol),   // el Manager Assistant ve lo mismo que el espectador; la página le quita el Resumen
    manager: !user.isAdmin && (linked || own || {}).rol === 'manager' };
}

// La primera vez que entra alguien cuyo correo de Google coincide con el de un usuario del equipo, queda vinculado solo.
export async function autoVincular(user, ctx) {
  if (user.isAdmin || ctx.member) return ctx;
  const p = ctx.profiles.find(x => x.manual && !x.baja && !x.cuenta && normCorreo(x.correo) === user.email);
  if (!p) return ctx;
  const cuenta = JSON.stringify({ nombre: p.nombre || user.name || '', correo: user.email, telefono: '', creado: Date.now() });
  await sql.transaction([
    sql`insert into docs (path, coll, data, ver) values (${'vendedores/' + user.uid}, 'vendedores', ${cuenta}::jsonb, nextval('docs_ver'))
        on conflict (path) do update set data = docs.data || ${JSON.stringify({ correo: user.email })}::jsonb, ver = nextval('docs_ver'), gone = false`,
    sql`update docs set data = data || ${JSON.stringify({ cuenta: user.uid })}::jsonb, ver = nextval('docs_ver') where path = ${'vendedores/' + p.id} and not gone`
  ]);
  return contexto(user);
}

// ---------- permisos ----------
const ID = '[A-Za-z0-9_.-]{1,80}';
const RE_DOC = new RegExp(`^(?:(config|planes|aprobaciones|cheques|pagos|fbads|vendedores)/${ID}|vendedores/${ID}/ventas/${ID})$`);
const RE_COLL = new RegExp(`^(?:pagos|vendedores|vendedores/${ID}/ventas)$`);
export const esDoc = (p) => typeof p === 'string' && RE_DOC.test(p);
export const esColl = (p) => typeof p === 'string' && RE_COLL.test(p);
export const collOf = (p) => p.slice(0, p.lastIndexOf('/'));

const participa = (s, owner, mine) => Array.isArray(s.reparto) ? s.reparto.some(r => r && mine.has(r.vendedorId)) : mine.has(owner);

// Un BDC o un asistente (ctx.bdc) solo ve su propio monto. De sus ventas no salen el Broker Fee, lo que ganan los demás, los montos de los préstamos ni el PDF, que puede traerlos.
const cadaUna = (data, f) => data.lote && typeof data.lote === 'object' ? { ...data, lote: Object.fromEntries(Object.entries(data.lote).map(([k, v]) => [k, f(v)])) } : f(data);
const ventaBdc = (mine) => (s) => {
  if (!s || typeof s !== 'object') return s;
  const { gananciaBruta, ganancia, antesCheque, chequeMonto, prestamoDealer, prestamoInterno, pdf, reparto, ...resto } = s;
  const partes = (Array.isArray(reparto) ? reparto : []).filter(r => r && r.vendedorId).map(r => mine.has(r.vendedorId) ? r : { vendedorId: r.vendedorId, ...(r.bdc ? { bdc: true } : {}), ...(r.asis ? { asis: true } : {}) });
  return { ...resto, reparto: partes, monto: partes.reduce((t, r) => t + (Number(r.monto) || 0), 0), ...(Number(prestamoInterno) > 0 ? { prestamoInterno: true } : {}) };   // que hay un préstamo sí: de eso depende cuándo cobra
};
const aprobBdc = (mine) => (a) => {
  if (!a || typeof a !== 'object') return a;
  const { reparto, ganancia, ...resto } = a;
  return { ...resto, reparto: Object.fromEntries(Object.entries(reparto || {}).filter(([id]) => mine.has(id))) };
};

// A un vendedor le llegan los montos aprobados de las ventas en las que participa; de las demás, solo el estado.
// (Las aprobaciones muy antiguas, sin reparto, no dicen de quién son: tampoco llevan el monto.)
const aprobVend = (mine) => (a) => {
  if (!a || typeof a !== 'object' || Object.keys(a.reparto || {}).some(id => mine.has(id))) return a;
  const { reparto, ganancia, ...resto } = a;
  return { ...resto, reparto: {} };
};

// Lo que un usuario puede leer de un documento: el documento, una versión recortada, o null.
export function visible(user, ctx, path, data) {
  if (user.isAdmin) return data;
  if (!ctx.member) return null;
  const seg = path.split('/');
  if (seg[0] === 'fbads') return null;
  // el espectador mira todo el equipo, menos la publicidad: ni el gasto ni lo que se cobra por ella, de donde se deduce
  if (ctx.espectador && seg[0] === 'cargos') return null;
  if (ctx.espectador && !(seg[0] === 'vendedores' && seg.length === 2)) return data;
  if (ctx.bdc) {
    if (seg[0] === 'config') return null;
    if (seg[0] === 'aprobaciones') return cadaUna(data, aprobBdc(ctx.mine));
    if (seg[2] === 'ventas' && !data.borrada) {
      if (!data.lote) return participa(data, seg[1], ctx.mine) ? ventaBdc(ctx.mine)(data) : null;
      return cadaUna({ ...data, lote: Object.fromEntries(Object.entries(data.lote).filter(([, v]) => v && typeof v === 'object' && participa(v, seg[1], ctx.mine))) }, ventaBdc(ctx.mine));
    }
  }
  if (seg[0] === 'aprobaciones') return cadaUna(data, aprobVend(ctx.mine));
  if (seg[0] === 'cargos') return ctx.mine.has(seg[1]) ? data : null;   // cada quien ve solo la publicidad que le cobran a él
  if (seg[0] === 'pagos') return ctx.mine.has(data.vendedorId) ? data : null;
  if (seg[0] === 'vendedores' && seg.length === 2) {
    if (ctx.mine.has(seg[1])) return data;
    const { correo, telefono, ...resto } = data;   // los datos de contacto de los compañeros no salen
    return resto;
  }
  if (seg[0] === 'vendedores' && seg[2] === 'ventas') {
    if (data.borrada) return data;
    if (data.lote && typeof data.lote === 'object') return { ...data, lote: Object.fromEntries(Object.entries(data.lote).filter(([, v]) => v && typeof v === 'object' && participa(v, seg[1], ctx.mine))) };
    return participa(data, seg[1], ctx.mine) ? data : null;
  }
  return data;
}

// Un número de deal no puede estar en dos ventas (vale para todos, también el administrador). Devuelve el aviso, o '' si se puede guardar.
// Corregir una venta sin tocarle el deal siempre se puede; una venta rechazada o un negocio caído no bloquean que se vuelva a reportar.
const dealK = (v) => String(v ?? '').trim().toLowerCase();
export async function dealRepetido(op, path, data) {
  if (!/^vendedores\/[^/]+\/ventas\/[^/]+$/.test(path) || op === 'delete' || data.deal === undefined || data.borrada) return '';
  const k = dealK(data.deal);
  if (!k) return '';
  if (op !== 'add') { const a = await sql`select data from docs where path = ${path} and not gone`; if (a.length && dealK(a[0].data.deal) === k) return ''; }
  const otras = (await sql`select path, data from docs where not gone and path like 'vendedores/%/ventas/%'`).filter(r => r.path !== path && !r.data.borrada && !r.data.caida && dealK(r.data.deal) === k);
  for (const o of otras) {
    const ap = await sql`select data from docs where path = ${'aprobaciones/' + o.path.split('/')[3]} and not gone`;
    if (!(ap.length && ap[0].data.estado === 'rechazada')) return 'ese número de deal ya está registrado en otra venta';
  }
  return '';
}

// ¿Puede escribir? Devuelve un mensaje de error, o '' si puede.
export async function puedeEscribir(user, ctx, op, path, data) {
  if (user.isAdmin) return '';
  if (!ctx.member) return 'tu cuenta no está en el equipo';
  if (ctx.manager) {
    // el Manager Assistant trabaja las ventas, las aprobaciones, los cheques y los pagos como el administrador; nada más
    const s = path.split('/');
    if (['aprobaciones', 'cheques', 'pagos'].includes(s[0]) && s.length === 2) return '';
    if (s[0] === 'vendedores' && s[2] === 'ventas' && s.length === 4) return '';
    return 'tu tipo de usuario solo trabaja ventas, cheques y pagos';
  }
  if (ctx.espectador) return 'un espectador solo puede mirar';
  const seg = path.split('/');
  if (seg[0] === 'vendedores' && seg.length === 2 && seg[1] === user.uid && (op === 'set' || op === 'update')) {
    const extra = Object.keys(data).filter(k => !['nombre', 'telefono', 'correo', 'creado'].includes(k));
    return extra.length ? 'no puedes cambiar ese dato de tu perfil' : '';
  }
  if (seg[0] === 'vendedores' && seg[2] === 'ventas' && seg[1] === user.uid) {
    if (ctx.bdc) return 'tu tipo de usuario no reporta ventas';
    if (op !== 'add') {
      const ap = await sql`select data from docs where path = ${'aprobaciones/' + seg[3]} and not gone`;
      if (ap.length && ap[0].data.estado === 'aprobada') return 'la venta ya está aprobada; solo el administrador puede cambiarla';
    }
    if (op === 'delete') return '';
    if (op !== 'update' || data.reparto !== undefined) {
      if (!Array.isArray(data.reparto) || !data.reparto.some(r => r && r.vendedorId === ctx.meId)) return 'debes participar en la venta que reportas';
    }
    for (const [k, t] of [['fecha', 'la fecha'], ['cliente', 'el nombre del cliente'], ['telefono', 'el teléfono del cliente'], ['deal', 'el número de deal'], ['gananciaBruta', 'el Broker Fee']]) {
      if ((op !== 'update' || data[k] !== undefined) && !String(data[k] ?? '').trim()) return 'falta ' + t;
    }
    // solo al reportar: las ventas anteriores a este dato se pueden corregir sin él
    if (op === 'add' && !String(data.stock ?? '').trim()) return 'falta el número de stock';
    // venta sin Broker Fee: va en cero y nadie cobra nada por ella
    if (data.metodo === 'sin_fee') {
      if (Number(data.gananciaBruta) !== 0 || !Array.isArray(data.reparto) || data.reparto.some(r => Number(r && r.monto) > 0)) return 'una venta sin Broker Fee no reparte ganancia';
      return '';
    }
    if (op === 'update' && data.gananciaBruta === undefined && data.metodo === undefined) return '';
    if (data.metodo !== undefined && data.metodo !== 'cheque') return 'ese dato de la venta no es válido';
    if (data.gananciaBruta !== undefined && !(Number(data.gananciaBruta) > 0 && Number(data.gananciaBruta) <= 5000)) return 'el Broker Fee debe estar entre $0 y $5,000';
    return '';
  }
  return 'solo el administrador puede hacer ese cambio';
}
