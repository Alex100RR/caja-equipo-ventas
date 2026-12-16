# Caja del Equipo de Ventas

App de contabilidad para un equipo de ventas: ventas, reparto entre vendedores, préstamos, cheques y pagos, con vista de administrador y de vendedor.

Publicada en Vercel: https://caja-equipo-ventas.vercel.app — cada push a `main` se despliega solo.

## Archivos

- `index.html` — la app completa (una sola página).
- `api/` — backend en Vercel: sesión con Google (`login`, `logout`, `me`) y lectura/escritura de datos (`db`). Los permisos están en `api/_lib.js`.
- `scripts/seed.mjs` — crea la tabla en Neon y carga `demo-data.js`.
- `scripts/dev.mjs` — servidor local con el mismo API.
- `demo-data.js` — datos de prueba (un año de ventas). Incluye correos y teléfonos del equipo; no se publica en Vercel.

## Datos y acceso

Los datos viven en una base Postgres de Neon conectada al proyecto de Vercel (tabla `docs`: un documento JSON por ruta, como `pagos/abc` o `vendedores/x/ventas/y`). Los PDF de las ventas van aparte, en la tabla `archivos`, que `api/pdf.js` crea la primera vez.

Se entra con Google. El administrador es el correo de `ADMIN_EMAILS`. Un vendedor entra con el correo que el administrador le puso en la pestaña Equipo: la primera vez queda vinculado solo.

Cada vendedor solo recibe sus propias ventas y pagos, y no ve el correo ni el teléfono de sus compañeros.

Variables de entorno (en Vercel): `DATABASE_URL` (la pone Neon), `GOOGLE_CLIENT_ID`, `SESSION_SECRET`, `ADMIN_EMAILS`.

## Trabajar en local

```
npm install
vercel env pull .env.local
node --env-file=.env.local scripts/dev.mjs
```

Abre http://localhost:4174. Usa la misma base de datos que producción.

Para recargar los datos de prueba (borra lo que haya): `node --env-file=.env.local scripts/seed.mjs --reset`.

Abierta sin backend (por ejemplo con un servidor de archivos), la app entra en modo consulta con `demo-data.js` y no guarda cambios. Dentro de Claude usa la base de datos de Claude.
