/**
 * main.js — the Electron main process.
 *
 * Starts the existing server in this process and opens one window on it.
 * Navigation and unload rules live in shell-rules.js; this file only
 * supplies the Electron calls. No fs access here.
 */
import { app, BrowserWindow, dialog, shell } from 'electron';
import { startServer } from '../server/index.js';
import { APP_PORT, appUrl, navigationAction } from './shell-rules.js';

let mainWindow = null;
let server = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1000,
    minHeight: 640,
    title: 'Story Studio',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    const action = navigationAction(url);
    if (action === 'allow') return;
    event.preventDefault();
    if (action === 'external') shell.openExternal(url);
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (navigationAction(url) === 'external') shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-prevent-unload', (event) => {
    const choice = dialog.showMessageBoxSync(mainWindow, {
      type: 'warning',
      message: 'You have unsaved changes.',
      buttons: ['Stay', 'Leave'],
      defaultId: 0,
      cancelId: 0,
    });
    if (choice === 1) event.preventDefault();
  });

  mainWindow.loadURL(appUrl());
  mainWindow.on('closed', () => { mainWindow = null; });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    try {
      const started = await startServer({ port: APP_PORT });
      server = started.server;
      createWindow();
    } catch (err) {
      dialog.showErrorBox(
        'Story Studio cannot start',
        `Port ${APP_PORT} could not be used: ${err.code || err.message}`,
      );
      app.quit();
    }
  });

  app.on('window-all-closed', () => {
    app.quit();
  });

  // will-quit fires only once every window has closed, so a Stay on the
  // unsaved-changes dialog cancels the quit while the server still answers.
  app.on('will-quit', () => {
    if (server) server.close();
  });
}
