import { okPost, endSession, send, fail } from './_lib.js';

export default async function handler(req, res) {
  if (!okPost(req)) return fail(res, 400, 'petición no válida');
  endSession(res);
  send(res, 200, { ok: true });
}
