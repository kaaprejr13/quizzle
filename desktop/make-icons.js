// Renders the SVG app icon to PNGs (run with: npx electron desktop/make-icons.js)
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, '..', 'public', 'icons');
const MARK = 'M12 2.8a8.7 8.7 0 1 0 5.2 15.7l3.3 2.7-1-4.3A8.7 8.7 0 0 0 12 2.8zm0 4a4.7 4.7 0 1 1 0 9.4 4.7 4.7 0 0 1 0-9.4z';

function svg(size, maskable) {
  const radius = maskable ? 0 : size * 0.227;
  const markScale = (maskable ? 0.55 : 0.75) * size / 24;
  const offset = (size - 24 * markScale) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff5c8a"/><stop offset="1" stop-color="#ffb547"/></linearGradient></defs>
    <rect width="${size}" height="${size}" rx="${radius}" fill="url(#g)"/>
    <g transform="translate(${offset} ${offset}) scale(${markScale})"><path fill="#1a0d1c" fill-rule="evenodd" d="${MARK}"/></g></svg>`;
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 512, height: 512, frame: false, transparent: true, webPreferences: { offscreen: true } });
  for (const [name, size, maskable] of [['icon-512.png', 512, false], ['icon-256.png', 256, false], ['icon-192.png', 192, false], ['icon-maskable-512.png', 512, true]]) {
    win.setContentSize(size, size);
    const html = `<html><body style="margin:0;background:transparent;overflow:hidden">${svg(size, maskable)}</body></html>`;
    await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
    await new Promise(r => setTimeout(r, 300));
    const img = await win.webContents.capturePage({ x: 0, y: 0, width: size, height: size });
    fs.writeFileSync(path.join(OUT, name), img.resize({ width: size, height: size }).toPNG());
    console.log('wrote', name);
  }
  app.quit();
});
