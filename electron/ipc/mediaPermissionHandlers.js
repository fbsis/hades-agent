const { ipcMain, systemPreferences, desktopCapturer, shell } = require('electron');
const logger = require('../services/logger');

// macOS only lists "Screen & System Audio Recording" under this pane.
const SCREEN_SETTINGS_PANEL =
  'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture';

const getMicrophoneAccess = () => {
  if (process.platform !== 'darwin') {
    return { granted: true, status: 'granted' };
  }

  const status = systemPreferences.getMediaAccessStatus('microphone');
  return { granted: status === 'granted', status };
};

const getScreenAccess = () => {
  if (process.platform !== 'darwin') {
    return { granted: true, status: 'granted' };
  }

  const status = systemPreferences.getMediaAccessStatus('screen');
  return { granted: status === 'granted', status };
};

/**
 * macOS has no askForMediaAccess('screen'). The authorization dialog is raised
 * by the first attempt to enumerate capture sources, so requesting means
 * touching desktopCapturer once and reporting the resulting status.
 */
const requestScreenAccess = async () => {
  if (process.platform !== 'darwin') {
    return { granted: true, status: 'granted' };
  }

  const current = getScreenAccess();
  if (current.granted) return current;

  try {
    await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } });
  } catch (error) {
    logger.error('MEDIA', 'Could not raise the screen capture prompt', error);
  }

  const updated = getScreenAccess();
  logger.info('MEDIA', `Screen capture permission: ${current.status} -> ${updated.status}`);
  return updated;
};

function registerMediaPermissionHandlers() {
  ipcMain.handle('media-request-microphone-access', async () => {
    try {
      const current = getMicrophoneAccess();
      logger.info('MEDIA', `Microphone permission check: ${current.status}`);
      if (
        process.platform !== 'darwin'
        || !['not-determined', 'unknown'].includes(current.status)
      ) {
        return { success: true, data: current };
      }

      const granted = await systemPreferences.askForMediaAccess('microphone');
      const updated = getMicrophoneAccess();
      logger.info('MEDIA', `Microphone permission requested: ${updated.status}`);
      const effectiveStatus = updated.status === 'unknown'
        ? (granted ? 'granted' : 'denied')
        : updated.status;
      return {
        success: true,
        data: { granted: granted || updated.status === 'granted', status: effectiveStatus }
      };
    } catch (error) {
      logger.error('MEDIA', 'Could not request microphone permission', error);
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('media-get-screen-access', () => {
    try {
      return { success: true, data: getScreenAccess() };
    } catch (error) {
      logger.error('MEDIA', 'Could not read screen capture permission', error);
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('media-request-screen-access', async () => {
    try {
      return { success: true, data: await requestScreenAccess() };
    } catch (error) {
      logger.error('MEDIA', 'Could not request screen capture permission', error);
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('media-open-screen-settings', async () => {
    try {
      await shell.openExternal(SCREEN_SETTINGS_PANEL);
      return { success: true, data: true };
    } catch (error) {
      logger.error('MEDIA', 'Could not open the screen capture settings pane', error);
      return { success: false, error: error.message };
    }
  });
}

module.exports = registerMediaPermissionHandlers;
