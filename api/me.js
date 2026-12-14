// Quién está conectado. La página lo consulta al abrir.
import { getUser, contexto, autoVincular, send, fail } from './_lib.js';

export default async function handler(req, res) {
  try {
    const base = { nube: true, googleClientId: process.env.GOOGLE_CLIENT_ID || '' };
    const user = await getUser(req);
    if (!user) return send(res, 200, { ...base, user: null });
    const ctx = await autoVincular(user, await contexto(user));
    send(res, 200, { ...base, user: { uid: user.uid, email: user.email, name: user.name, picture: user.picture, isAdmin: user.isAdmin, member: ctx.member } });
  } catch (e) { fail(res, 500, 'no se pudo leer la sesión'); }
}
