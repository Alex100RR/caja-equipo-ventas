// Entra con Google: recibe la credencial del botón de Google, la verifica y abre la sesión.
import { okPost, verifyGoogle, startSession, send, fail } from './_lib.js';

export default async function handler(req, res) {
  if (!okPost(req)) return fail(res, 400, 'petición no válida');
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.SESSION_SECRET) return fail(res, 503, 'el inicio de sesión aún no está configurado');
  let u;
  try { u = await verifyGoogle(req.body && req.body.credential); } catch (e) { return fail(res, 401, 'Google no confirmó tu cuenta; intenta de nuevo'); }
  await startSession(res, u);
  send(res, 200, { ok: true });
}
