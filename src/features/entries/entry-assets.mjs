import express from 'express';
import { createRequire } from 'node:module';
import { basename, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assetFileOptions, staticAssets } from '../page-delivery/response-delivery.mjs';

const qrDecoder = createRequire(import.meta.url).resolve('jsqr');

// Public code and styles have no account or site data. Serve them before the
// Entry gate so loading a page does not validate with Pulse for every asset.
export function entryAssets() {
  const router = express.Router();
  router.get('/qr-decoder.js', (_request, response) => response.type('js')
    .sendFile(basename(qrDecoder), { ...assetFileOptions, root: dirname(qrDecoder) }));
  router.use(staticAssets(fileURLToPath(new URL('./assets/', import.meta.url))));
  router.use((_request, response) => response.sendStatus(404));
  return router;
}
