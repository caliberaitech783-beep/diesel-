import { fileURLToPath } from 'node:url';
import { staticAssets } from '../page-delivery/response-delivery.mjs';

// Inside Caliber One a Diesel page that is not the open tab counts as a hidden page, so its
// refreshes (which already stop for a hidden page) stop until the tab is opened (assets/one-tab.js).
// Right after the sign-in guard in every page head, before any script that reads the page's visibility.
export const oneTabHead = '<script src="/caliber-one/assets/one-tab.js"></script>';

export function registerOneTab(app) {
  app.use('/caliber-one/assets', staticAssets(fileURLToPath(new URL('./assets/', import.meta.url))));
}
