import { join } from 'node:path';
import { app, BrowserWindow, ipcMain, shell } from 'electron';

/**
 * Main process: the Node.js side of the app. It creates the window and, in
 * later steps, reads your music folder, edits tags and talks to the phone.
 */
function createWindow(): void {
  const window = new BrowserWindow({
    width: 1100,
    height: 720,
    minWidth: 760,
    minHeight: 500,
    title: 'Offline Music',
    backgroundColor: '#0f1115',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      // Security: the UI can't use Node.js directly. It only gets the functions
      // the preload script exposes.
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  window.once('ready-to-show', () => window.show());

  // Open web links in the normal browser, not inside the app.
  window.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  // In development, load the live-reloading dev server; otherwise the built files.
  if (process.env.ELECTRON_RENDERER_URL) {
    window.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    window.loadFile(join(__dirname, '../renderer/index.html'));
  }
}

app.whenReady().then(() => {
  // Answers to requests from the UI (see src/preload/index.ts).
  ipcMain.handle('app:getVersion', () => app.getVersion());

  createWindow();
});

app.on('window-all-closed', () => {
  app.quit();
});
