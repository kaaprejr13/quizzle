// Packages the player screens from ../public into www/ for the Android app.
// In the app the player connects to whichever Quizzle server the host is running
// (typed in or scanned from the lobby QR code), instead of the page's own server.
const fs = require('fs');
const path = require('path');

const PUBLIC = path.join(__dirname, '..', 'public');
const WWW = path.join(__dirname, 'www');

fs.rmSync(WWW, { recursive: true, force: true });
const copy = (from, to) => {
  fs.mkdirSync(path.dirname(path.join(WWW, to)), { recursive: true });
  fs.copyFileSync(from, path.join(WWW, to));
};

for (const f of ['css/app.css', 'css/player.css', 'js/common.js', 'js/player.js', 'icons/icon.svg', 'icons/icon-192.png']) {
  copy(path.join(PUBLIC, f), f);
}
const pkgDir = name => path.join(__dirname, 'node_modules', name);
copy(path.join(pkgDir('socket.io-client'), 'dist', 'socket.io.min.js'), 'js/socket.io.min.js');
copy(path.join(pkgDir('jsqr'), 'dist', 'jsQR.js'), 'js/jsQR.js');

let html = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8');
const serverScript = '<script src="/socket.io/socket.io.js"></script>';
if (!html.includes(serverScript)) throw new Error('index.html changed: socket.io script tag not found');
html = html
  .replace(serverScript, '<script>window.QUIZZLE_APP = true;</script>\n  <script src="/js/socket.io.min.js"></script>\n  <script src="/js/jsQR.js"></script>')
  .replace(/\s*<link rel="manifest"[^>]*>/, '');
fs.writeFileSync(path.join(WWW, 'index.html'), html);
console.log('www ready:', fs.readdirSync(WWW, { recursive: true }).filter(f => /\.\w+$/.test(f)).join(', '));
