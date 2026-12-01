import compression from 'compression';
import express from 'express';

// Only public application files use this policy. Pages and records stay no-store.
// Revalidate on navigation so a release never leaves an old form script in use.
export const assetFileOptions = {
  headers: { 'Cache-Control': 'public, max-age=0, must-revalidate' },
};

export function staticAssets(directory) {
  return express.static(directory, {
    setHeaders(response) {
      response.setHeader('Cache-Control', assetFileOptions.headers['Cache-Control']);
    },
  });
}

export function registerResponseCompression(app) {
  app.use(compression({ level: 4, threshold: 1024 }));
}
