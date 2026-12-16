// Caliber Diesel as an app: starts the app worker (theme/app-install.mjs) and offers "Install Diesel app" where the
// browser allows it. Signing out forgets the pages kept on this device.
(() => {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
  // The entries' own offline worker, where it is switched on, looks after /entries/ instead.
  navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
  document.addEventListener('submit', event => {
    if (event.target instanceof HTMLFormElement && /\/api\/sign-out$/.test(event.target.action)) {
      navigator.serviceWorker.controller?.postMessage('signed-out');
      if (window.caches) caches.delete('diesel-pages');
    }
  }, true);

  const installed = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone;
  let dismissed = false;
  try { dismissed = localStorage.getItem('diesel-install-dismissed') === '1'; } catch { /* not kept */ }
  if (installed() || dismissed) return;
  let prompt = null, box = null;
  const show = () => {
    if (box || !document.body) return;
    box = document.createElement('div');
    box.className = 'app-install';
    box.setAttribute('role', 'region'); box.setAttribute('aria-label', 'Install Diesel app');
    const icon = document.createElement('img'); icon.src = '/app-install/assets/icon-192.png'; icon.alt = ''; icon.width = 32; icon.height = 32;
    const text = document.createElement('span'); text.textContent = 'Install the Diesel app on this device';
    const go = document.createElement('button'); go.type = 'button'; go.className = 'app-install-go'; go.textContent = 'Install';
    const close = document.createElement('button'); close.type = 'button'; close.className = 'app-install-close'; close.setAttribute('aria-label', 'Not now'); close.textContent = '×';
    go.addEventListener('click', async () => { if (!prompt) return; prompt.prompt(); await prompt.userChoice.catch(() => null); prompt = null; box.remove(); });
    close.addEventListener('click', () => { box.remove(); try { localStorage.setItem('diesel-install-dismissed', '1'); } catch { /* not kept */ } });
    box.append(icon, text, go, close);
    document.body.append(box);
  };
  window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); prompt = event; show(); });
  window.addEventListener('appinstalled', () => box?.remove());
})();
