const { BrowserWindow, ipcMain } = require('electron');
const { randomUUID } = require('node:crypto');
const notes = require('../services/notesService');
const agent = require('../services/agentService');
const logger = require('../services/logger');

/**
 * Only the local notes renderer can call this. Remote workspace content never
 * gets these channels: it runs with its own preload and a different origin.
 */
function trustedLocalNotes(event) {
  if (event.senderFrame !== event.sender.mainFrame) throw new Error('Frame não autorizado.');
  let url;
  try {
    url = new URL(event.senderFrame.url);
  } catch {
    throw new Error('Origem inválida.');
  }
  const localFile = url.protocol === 'file:' && /\/notes\.html$/.test(url.pathname);
  const devServer = url.origin === 'http://localhost:3000' && /\/notes\.html$/.test(url.pathname);
  if (!localFile && !devServer) throw new Error('Janela de notas não autorizada.');
}

const failure = error => ({
  ok: false,
  error: error instanceof Error ? error.message : String(error),
  status: error?.status,
  conflict: error?.status === 409
});

function registerNotesHandlers() {
  ipcMain.handle('notes:list', async (event, options = {}) => {
    try {
      trustedLocalNotes(event);
      return { ok: true, data: await notes.list(options || {}) };
    } catch (error) {
      if (!(error instanceof Error && /não autorizada/.test(error.message))) {
        logger.warn('NOTES', `list failed: ${error?.message || error}`);
      }
      return failure(error);
    }
  });

  ipcMain.handle('notes:get', async (event, id, workspace) => {
    try {
      trustedLocalNotes(event);
      return { ok: true, data: await notes.get(id, workspace) };
    } catch (error) {
      logger.warn('NOTES', `get failed: ${error?.message || error}`);
      return failure(error);
    }
  });

  ipcMain.handle('notes:create', async (event, input = {}) => {
    try {
      trustedLocalNotes(event);
      return { ok: true, data: await notes.create(input || {}) };
    } catch (error) {
      logger.warn('NOTES', `create failed: ${error?.message || error}`);
      return failure(error);
    }
  });

  ipcMain.handle('notes:update', async (event, id, input = {}) => {
    try {
      trustedLocalNotes(event);
      return { ok: true, data: await notes.update(id, input || {}) };
    } catch (error) {
      logger.warn('NOTES', `update failed: ${error?.message || error}`);
      return failure(error);
    }
  });

  ipcMain.handle('notes:remove', async (event, id, workspace) => {
    try {
      trustedLocalNotes(event);
      return { ok: true, data: await notes.remove(id, workspace) };
    } catch (error) {
      logger.warn('NOTES', `remove failed: ${error?.message || error}`);
      return failure(error);
    }
  });

  ipcMain.handle('notes:workspaces', event => {
    try {
      trustedLocalNotes(event);
      const cfg = require('../services/workSyncService').config();
      return {
        ok: true,
        data: (cfg.workspaces || [])
          .filter(workspace => !workspace.archived && workspace.token)
          .map(({ id, name, color }) => ({ id, name, color }))
      };
    } catch (error) {
      return failure(error);
    }
  });

  ipcMain.handle('notes:window', (event, action) => {
    try {
      trustedLocalNotes(event);
      const win = BrowserWindow.fromWebContents(event.sender);
      if (!win || win.isDestroyed()) return { ok: false, error: 'Janela não encontrada.' };
      if (action === 'minimize') win.minimize();
      else if (action === 'toggle-maximize') {
        if (win.isMaximized()) win.unmaximize();
        else win.maximize();
      } else if (action === 'close') win.close();
      else return { ok: false, error: 'Ação de janela desconhecida.' };
      return { ok: true, data: true };
    } catch (error) {
      return failure(error);
    }
  });

  ipcMain.handle('notes:pin', (event, action) => {
    try {
      trustedLocalNotes(event);
      const service = require('../services/workSyncService');
      const win = BrowserWindow.fromWebContents(event.sender);
      if (!win || win.isDestroyed()) return { ok: false, error: 'Janela não encontrada.' };
      const pinned = action === 'toggle'
        ? service.toggleNativeNotesPinned(win)
        : service.nativeNotesPinned(win);
      return { ok: true, data: { pinned } };
    } catch (error) {
      return failure(error);
    }
  });

  // --- chat (agente do workspace) -----------------------------------------
  // Streams are per window and cancellable; events go to the window that asked.
  const streams = new Map();

  ipcMain.handle('notes:chat-status', async (event, workspace) => {
    try {
      trustedLocalNotes(event);
      return { ok: true, data: await agent.status(workspace) };
    } catch (error) {
      return failure(error);
    }
  });

  ipcMain.handle('notes:chat-list', async (event, workspace) => {
    try {
      trustedLocalNotes(event);
      return { ok: true, data: await agent.listConversations(workspace) };
    } catch (error) {
      return failure(error);
    }
  });

  ipcMain.handle('notes:chat-get', async (event, workspace, conversationId) => {
    try {
      trustedLocalNotes(event);
      return { ok: true, data: await agent.getConversation(workspace, conversationId) };
    } catch (error) {
      return failure(error);
    }
  });

  ipcMain.handle('notes:chat-create', async (event, workspace, title) => {
    try {
      trustedLocalNotes(event);
      return { ok: true, data: await agent.createConversation(workspace, title) };
    } catch (error) {
      return failure(error);
    }
  });

  ipcMain.handle('notes:chat-confirm', async (event, workspace, proposalId, confirm) => {
    try {
      trustedLocalNotes(event);
      return { ok: true, data: await agent.confirmProposal(workspace, proposalId, confirm) };
    } catch (error) {
      return failure(error);
    }
  });

  ipcMain.handle('notes:chat-send', async (event, workspace, conversationId, content) => {
    try {
      trustedLocalNotes(event);
      const streamId = randomUUID();
      const controller = new AbortController();
      streams.set(streamId, { controller, sender: event.sender });
      const push = payload => {
        if (event.sender.isDestroyed()) return;
        event.sender.send('notes:chat-event', streamId, payload);
      };
      void agent.sendMessage({
        workspaceId: workspace,
        conversationId,
        content,
        signal: controller.signal,
        onEvent: push
      }).catch(error => {
        if (controller.signal.aborted) return;
        logger.warn('NOTES', `chat stream failed: ${error?.message || error}`);
        push({ type: 'error', message: error?.message || 'Falha ao falar com o agente.' });
      }).finally(() => {
        streams.delete(streamId);
      });
      return { ok: true, data: { streamId } };
    } catch (error) {
      return failure(error);
    }
  });

  ipcMain.handle('notes:chat-stop', (event, streamId) => {
    try {
      trustedLocalNotes(event);
      const stream = streams.get(streamId);
      if (!stream) return { ok: true, data: false };
      stream.controller.abort();
      streams.delete(streamId);
      return { ok: true, data: true };
    } catch (error) {
      return failure(error);
    }
  });

  ipcMain.handle('notes:open-in-web', (event, workspace) => {
    try {
      trustedLocalNotes(event);
      require('../services/workSyncService').open(String(workspace || ''), 'notes');
      return { ok: true, data: true };
    } catch (error) {
      return failure(error);
    }
  });
}

module.exports = registerNotesHandlers;
