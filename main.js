const { app, BrowserWindow, ipcMain, globalShortcut, screen, session, systemPreferences, Menu } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const serviceLaunch = process.argv.includes('--metis-service-launch');

// Preserve existing local settings and history after the product rename.
const migrateLegacyUserData = () => {
  const target = app.getPath('userData');
  const appData = app.getPath('appData');
  const legacyPaths = [
    path.join(appData, 'Hades Agent'),
    path.join(appData, 'hades-agent')
  ].filter(candidate => candidate !== target);

  try {
    const targetHasData = fs.existsSync(target) && fs.readdirSync(target).length > 0;
    const source = legacyPaths.find(candidate => (
      fs.existsSync(candidate) && fs.readdirSync(candidate).length > 0
    ));
    if (!targetHasData && source) {
      fs.mkdirSync(target, { recursive: true });
      fs.cpSync(source, target, { recursive: true, force: false });
    }
  } catch (error) {
    console.warn(`[METIS] Could not migrate legacy user data: ${error.message}`);
  }
};

migrateLegacyUserData();

// Modular Imports
const windowManager = require('./electron/windows/windowManager');
const { initIPC } = require('./electron/ipc');
const registerGlobalShortcuts = require('./electron/shortcuts');
const appState = require('./electron/appState');
const taskService = require('./electron/services/taskService');
const dreamService = require('./electron/services/dreamService');
const jsonStore = require('./electron/store/jsonStore');
const log = require('electron-log');

log.transports.file.level = 'info';
log.transports.console.level = false; // Disable console logging in production
app.isQuitting = false;

/**
 * Metis Application Orchestrator
 * This is the main entry point for the Electron backend.
 * It initializes core services, window management, and IPC handlers.
 */

// 1. Environment & Configuration
const loadEnv = () => {
  const envPath = path.join(__dirname, '.env');
  if (fs.existsSync(envPath)) {
    const envConfig = fs.readFileSync(envPath, 'utf8');
    envConfig.split('\n').forEach(line => {
      const [key, ...value] = line.split('=');
      if (key && value.length > 0) {
        process.env[key.trim()] = value.join('=').trim();
      }
    });
  }

  // No longer rely strictly on .env for API Key as it is managed via UI settings.
};

loadEnv();

// 2. Performance & Stability
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('disable-gpu'); // Mica/Transparency stability on Windows

// 3. Application Lifecycle
app.whenReady().then(() => {
  require('./electron/windows/macPresentation').configureMacPresentation(app, Menu);

  // Setup Media Permissions
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
    const allowed = ['media', 'audioCapture', 'videoCapture'];
    callback(allowed.includes(permission));
  });

  // Ask macOS up front while the app has a visible startup window. This also
  // covers resumed meetings whose original configuration predates mic capture.
  if (!serviceLaunch && process.platform === 'darwin' && jsonStore.getSettings()?.audio?.micEnabled !== false) {
    const microphoneStatus = systemPreferences.getMediaAccessStatus('microphone');
    log.info(`[MEDIA] Startup microphone permission check: ${microphoneStatus}`);
    if (['not-determined', 'unknown'].includes(microphoneStatus)) {
      systemPreferences.askForMediaAccess('microphone')
        .then(granted => log.info(`[MEDIA] Startup microphone permission requested: ${granted ? 'granted' : 'denied'}`))
        .catch(error => log.error('[MEDIA] Startup microphone permission request failed', error));
    }
  }

  process.env.ELECTRON_DISABLE_SECURITY_WARNINGS = 'true'; // Suppress CSP warnings in Dev (Vite requires unsafe-eval)

  // Content Security Policy
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [
          "default-src 'self' http://localhost:3000; script-src 'self' 'unsafe-inline' 'unsafe-eval' http://localhost:3000 blob:; worker-src 'self' blob:; style-src 'self' 'unsafe-inline' http://localhost:3000; img-src 'self' data: blob: http://localhost:3000; font-src 'self' data: http://localhost:3000; connect-src 'self' https: wss: http://localhost:3000 ws://localhost:3000;"
        ],
      },
    });
  });

  // Initialize Core Modules
  initIPC();
  void require('./electron/services/textServices').start();
  require('./electron/services/workSyncService').init();
  registerGlobalShortcuts();
  taskService.start();

  // Phase 5 - Dreaming: Process backlogs and schedule cycle
  if (!serviceLaunch) {
    setTimeout(() => dreamService.runDreamCycle(), 10000); // 10s after start
    setInterval(() => dreamService.runDreamCycle(), 1000 * 60 * 60 * 24); // Every 24h
  }

  // Windows are no longer pre-created hidden at startup.
  // Pre-creating hidden transparent windows breaks Windows DWM's ability to apply setContentProtection correctly when they are later shown.
  // They will be created lazily when the user first triggers their shortcuts.

  // Splash Window — shown at startup, auto-closes after 2.8s
  if (!serviceLaunch) {
    const splashWin = windowManager.createWindow('splash');
    splashWin.once('ready-to-show', () => {
      setTimeout(() => {
        if (splashWin && !splashWin.isDestroyed()) {
          splashWin.destroy();
        }
        const hasVisibleAppWindow = ['command', 'chat', 'settings', 'susurro', 'voice']
          .some(name => {
            const win = windowManager.get(name);
            return win && !win.isDestroyed() && win.isVisible();
          });
        if (!hasVisibleAppWindow) {
          windowManager.showCommandPanel('command');
        }
      }, 3000);
    });
  }
  log.info('[MAIN] Metis initialized successfully.');
});

let shutdownPromise = null;
let shutdownComplete = false;

const markAppAsQuitting = () => {
  appState.isQuitting = true;
  app.isQuitting = true;
  if (!shutdownPromise) {
    taskService.stop();
    require('./electron/services/interviewTranscriptionService').shutdown();
    const mcpShutdown = require('./electron/services/mcpClientService').shutdown();
    shutdownPromise = Promise.race([
      mcpShutdown,
      new Promise(resolve => setTimeout(resolve, 1200))
    ]);
  }
  return shutdownPromise;
};

const quitFromSignal = (signal) => {
  log.info(`[MAIN] Received ${signal}, quitting gracefully.`);
  app.quit();
  setTimeout(() => app.exit(0), 1500).unref();
};

// 4. Global Event Handlers
app.on('before-quit', (event) => {
  if (shutdownComplete) return;
  event.preventDefault();
  markAppAsQuitting().finally(() => {
    shutdownComplete = true;
    app.quit();
  });
});

app.on('window-all-closed', () => {
  // Keep the process alive so global shortcuts can restore the hidden interface.
});

app.on('will-quit', () => {
  // The store writes off the main thread; this is the last chance to land the
  // newest snapshot before the process disappears.
  jsonStore.flushPendingWritesSync();
  void require('./electron/services/textServices').stop();
  globalShortcut.unregisterAll();
});

process.once('SIGINT', () => quitFromSignal('SIGINT'));
process.once('SIGTERM', () => quitFromSignal('SIGTERM'));

// 5. Cross-Window Communication (Orchestration)
ipcMain.on('send-message', (event, message, image) => {
  log.info('');
  log.info('=== [MAIN] ============ SEND-MESSAGE START ============');
  appState.chatHasMessages = true;
  const cmdWin = windowManager.showCommandPanel('chat');

  const sendToUnifiedChat = (fromPending = false) => {
    if (fromPending && !appState.pendingMessage) return;

    if (cmdWin && !cmdWin.isDestroyed()) {
      cmdWin.webContents.send('open-command-panel', 'chat');
      cmdWin.webContents.send('new-message', message, image);
      appState.pendingMessage = null;
    }
  };

  if (cmdWin.webContents.isLoading()) {
    log.info('[MAIN] Command window loading, storing pending message');
    appState.pendingMessage = { message, image };
    cmdWin.webContents.once('did-finish-load', () => setTimeout(() => sendToUnifiedChat(true), 75));
  } else {
    setTimeout(() => sendToUnifiedChat(false), 25);
  }

  log.info('=== [MAIN] ============ SEND-MESSAGE END ==============');
  log.info('');
});

// Listener para quando o Chat e React estão totalmente carregados e montados
ipcMain.on('chat-window-ready', () => {
  log.info('');
  log.info('=== [MAIN] ============ CHAT-WINDOW-READY START ============');
  const chatWin = windowManager.get('chat');
  if (chatWin && appState.pendingMessage) {
    log.info('[MAIN] Sending pending message to chat');
    chatWin.webContents.send('new-message', appState.pendingMessage.message, appState.pendingMessage.image);
    appState.pendingMessage = null;

    // Show the newly loaded chat window above everything
    log.info('[MAIN] Showing newly loaded chat window');
    windowManager.applyAlwaysOnTop(chatWin, true, 'pop-up-menu');
    chatWin.show();
    chatWin.moveTop();
    log.info(`[MAIN] Chat after show: visible=${chatWin.isVisible()} alwaysOnTop=${chatWin.isAlwaysOnTop()}`);
  }

  // Re-raise command bar on top
  const cmdWin = windowManager.get('command');
  if (cmdWin?.isVisible()) {
    log.info('[MAIN] Re-raising command bar on top of chat');
    windowManager.applyAlwaysOnTop(cmdWin, true, 'pop-up-menu');
    cmdWin.show();
    cmdWin.moveTop();
    cmdWin.focus();
    cmdWin.webContents.send('focus-input');
  }
  console.log('=== [MAIN] ============ CHAT-WINDOW-READY END ==============');
  console.log('');
});

ipcMain.on('command-window-ready', (event) => {
  log.info('[MAIN] Command window ready.');
  if (appState.pendingMessage) {
    event.sender.send('open-command-panel', 'chat');
    event.sender.send('new-message', appState.pendingMessage.message, appState.pendingMessage.image);
    appState.pendingMessage = null;
  }
});
