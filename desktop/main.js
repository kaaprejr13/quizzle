// Quizzle desktop app (Electron): runs the game server on this computer and opens the host app.
const { app, BrowserWindow, Menu, shell, dialog, clipboard, powerSaveBlocker } = require('electron');
const path = require('path');

// Keep quizzes and reports in the user's app-data folder (survives app updates).
process.env.QUIZZLE_DATA = process.env.QUIZZLE_DATA || path.join(app.getPath('userData'), 'data');

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  let win = null;
  let server = null;
  let port = null;

  app.on('second-instance', () => {
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });

  app.whenReady().then(async () => {
    server = require('../server');
    try {
      ({ port } = await server.start(Number(process.env.PORT) || 3000));
    } catch (err) {
      dialog.showErrorBox('Quizzle could not start', String(err && err.message || err));
      app.quit();
      return;
    }
    const base = `http://localhost:${port}`;
    // This computer is the game server: don't let Windows put it to sleep while Quizzle is open.
    powerSaveBlocker.start('prevent-app-suspension');

    win = new BrowserWindow({
      width: 1400,
      height: 900,
      minWidth: 900,
      minHeight: 600,
      backgroundColor: '#0d1130',
      title: 'Quizzle',
      icon: path.join(__dirname, '..', 'public', 'icons', 'icon-512.png'),
      autoHideMenuBar: true,
      webPreferences: {
        autoplayPolicy: 'no-user-gesture-required',
        contextIsolation: true,
        sandbox: true,
        spellcheck: true
      }
    });
    win.loadURL(base + '/host');

    // Links to other sites open in the normal browser
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:/i.test(url)) shell.openExternal(url);
      return { action: 'deny' };
    });
    win.webContents.on('will-navigate', (e, url) => {
      if (!url.startsWith(base)) { e.preventDefault(); if (/^https?:/i.test(url)) shell.openExternal(url); }
    });

    const os = require('os');
    const lan = () => {
      for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) if (a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')) return a.address;
      return 'localhost';
    };

    Menu.setApplicationMenu(Menu.buildFromTemplate([
      {
        label: 'Quizzle',
        submenu: [
          { label: 'Library', accelerator: 'CmdOrCtrl+L', click: () => win.loadURL(base + '/host#/') },
          { label: 'Open player page in browser', click: () => shell.openExternal(base + '/') },
          { label: 'Copy join address', click: () => clipboard.writeText(`http://${lan()}:${port}`) },
          { type: 'separator' },
          { label: 'Open data folder', click: () => shell.openPath(process.env.QUIZZLE_DATA) },
          { type: 'separator' },
          { role: 'quit' }
        ]
      },
      { role: 'editMenu' },
      {
        label: 'View',
        submenu: [
          { role: 'reload' },
          { role: 'togglefullscreen' },
          { type: 'separator' },
          { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' },
          { type: 'separator' },
          { role: 'toggleDevTools' }
        ]
      },
      {
        label: 'Help',
        submenu: [{
          label: 'About Quizzle',
          click: () => dialog.showMessageBox(win, {
            type: 'info', title: 'Quizzle', message: `Quizzle ${app.getVersion()}`,
            detail: `Friends on your Wi-Fi join at http://${lan()}:${port}\nData folder: ${process.env.QUIZZLE_DATA}`
          })
        }]
      }
    ]));
  });

  app.on('window-all-closed', () => {
    if (server) server.stop();
    app.quit();
  });
}
