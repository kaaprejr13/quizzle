// Renders Quizzle launcher icons and splash screens for the Android app.
// Run from the project root:  npx electron mobile/make-android-assets.js
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const RES = path.join(__dirname, 'android', 'app', 'src', 'main', 'res');
const MARK = 'M12 2.8a8.7 8.7 0 1 0 5.2 15.7l3.3 2.7-1-4.3A8.7 8.7 0 0 0 12 2.8zm0 4a4.7 4.7 0 1 1 0 9.4 4.7 4.7 0 0 1 0-9.4z';
const GRAD = '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff5c8a"/><stop offset="1" stop-color="#ffb547"/></linearGradient></defs>';

function mark(cx, cy, size) {
  const s = size / 24;
  return `<g transform="translate(${cx - size / 2} ${cy - size / 2}) scale(${s})"><path fill="#1a0d1c" fill-rule="evenodd" d="${MARK}"/></g>`;
}
// shape: 'square' (rounded square), 'round' (circle), 'full' (edge to edge, for adaptive icons)
function iconSvg(size, shape) {
  const bg = shape === 'round' ? `<circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="url(#g)"/>`
    : `<rect width="${size}" height="${size}" rx="${shape === 'full' ? 0 : size * 0.22}" fill="url(#g)"/>`;
  const markSize = size * (shape === 'full' ? 0.42 : shape === 'round' ? 0.6 : 0.66);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">${GRAD}${bg}${mark(size / 2, size / 2, markSize)}</svg>`;
}
function splashSvg(w, h) {
  const box = Math.round(Math.min(w, h) * 0.26);
  const x = (w - box) / 2, y = (h - box) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${GRAD}<rect width="${w}" height="${h}" fill="#0d1130"/>
    <rect x="${x}" y="${y}" width="${box}" height="${box}" rx="${box * 0.24}" fill="url(#g)"/>${mark(w / 2, h / 2, box * 0.68)}</svg>`;
}
function pngSize(file) {
  const b = fs.readFileSync(file);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}

process.on('unhandledRejection', err => { console.error(err); app.exit(1); });

app.whenReady().then(async () => {
  // one hidden page draws each SVG onto a canvas of the exact size and hands back the PNG
  const win = new BrowserWindow({ show: false, width: 200, height: 200 });
  await win.loadURL('data:text/html,<html><body></body></html>');
  const render = async (svg, w, h, out) => {
    const dataUrl = await win.webContents.executeJavaScript(`new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas');
        c.width = ${w}; c.height = ${h};
        c.getContext('2d').drawImage(img, 0, 0, ${w}, ${h});
        resolve(c.toDataURL('image/png'));
      };
      img.onerror = () => reject(new Error('svg failed'));
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(${JSON.stringify(svg)});
    })`);
    fs.writeFileSync(out, Buffer.from(dataUrl.split(',')[1], 'base64'));
  };
  for (const dir of fs.readdirSync(RES)) {
    const full = path.join(RES, dir);
    for (const f of fs.existsSync(full) && fs.statSync(full).isDirectory() ? fs.readdirSync(full) : []) {
      const file = path.join(full, f);
      if (!f.endsWith('.png')) continue;
      const { w, h } = pngSize(file);
      if (f === 'splash.png') await render(splashSvg(w, h), w, h, file);
      else if (f === 'ic_launcher.png') await render(iconSvg(w, 'square'), w, h, file);
      else if (f === 'ic_launcher_round.png') await render(iconSvg(w, 'round'), w, h, file);
      else if (f === 'ic_launcher_foreground.png') await render(iconSvg(w, 'full'), w, h, file);
      else continue;
      console.log('rendered', dir + '/' + f, `${w}x${h}`);
    }
  }
  app.quit();
});
