import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const source = readFileSync(new URL('./preload.js', import.meta.url), 'utf8');

function loadPreload() {
  const world = {};
  const invoke = vi.fn(async () => ({ success: true, data: [] }));
  const electron = {
    contextBridge: {
      exposeInMainWorld: (key, api) => { world[key] = api; }
    },
    ipcRenderer: {
      invoke,
      send: vi.fn(),
      on: vi.fn(),
      removeListener: vi.fn()
    }
  };
  vm.runInNewContext(source, {
    require: name => (name === 'electron' ? electron : require(name)),
    module: { exports: {} },
    console,
    URL,
    process: { platform: 'darwin', env: {} },
    setTimeout,
    clearTimeout
  }, { filename: 'preload.js' });
  return { world, invoke };
}

function loadNotesPreload() {
  const world = {};
  const invoke = vi.fn(async () => ({ ok: true, data: [] }));
  const electron = {
    contextBridge: {
      exposeInMainWorld: (key, api) => { world[key] = api; }
    },
    ipcRenderer: {
      invoke,
      send: vi.fn(),
      on: (channel, handler) => { listeners.push([channel, handler]); },
      removeListener: vi.fn()
    }
  };
  const listeners = [];
  const source = readFileSync(new URL('./electron/work/native-notes-preload.js', import.meta.url), 'utf8');
  vm.runInNewContext(source, {
    require: name => (name === 'electron' ? electron : require(name)),
    module: { exports: {} },
    console,
    URL,
    process: { platform: 'darwin', env: {} },
    setTimeout,
    clearTimeout
  }, { filename: 'native-notes-preload.js' });
  return { world, invoke, listeners };
}

describe('native notes preload', () => {
  it('exposes only the notes surface', () => {
    const { world } = loadNotesPreload();
    expect(Object.keys(world)).toEqual(['metisNativeNotes']);
    expect(Object.keys(world.metisNativeNotes).sort()).toEqual([
      'chat', 'close', 'create', 'get', 'list', 'minimize', 'openInWeb',
      'pinStatus', 'remove', 'toggleMaximize', 'togglePin', 'update', 'workspaces'
    ]);
  });

  it('routes every call to its own channel', async () => {
    const { world, invoke } = loadNotesPreload();
    await world.metisNativeNotes.list({ workspace: 'all' });
    await world.metisNativeNotes.update(7, { workspace: 'globo', title: 't', content: 'c', revision: 2 });

    expect(invoke.mock.calls[0]).toEqual(['notes:list', { workspace: 'all' }]);
    expect(invoke.mock.calls[1]).toEqual(['notes:update', 7, { workspace: 'globo', title: 't', content: 'c', revision: 2 }]);
  });

  it('exposes the chat surface with an event stream per stream id', () => {
    const { world } = loadNotesPreload();
    expect(Object.keys(world.metisNativeNotes.chat).sort()).toEqual([
      'confirm', 'create', 'get', 'list', 'onEvent', 'send', 'status', 'stop'
    ]);
  });

  it('routes chat calls to their own channels', async () => {
    const { world, invoke } = loadNotesPreload();
    await world.metisNativeNotes.chat.status('globo');
    await world.metisNativeNotes.chat.send('globo', 'conv-1', 'oi');
    await world.metisNativeNotes.chat.confirm('globo', 'p1', true);
    await world.metisNativeNotes.chat.stop('stream-1');
    await world.metisNativeNotes.get(42, 'globo');

    expect(invoke.mock.calls).toEqual([
      ['notes:chat-status', 'globo'],
      ['notes:chat-send', 'globo', 'conv-1', 'oi'],
      ['notes:chat-confirm', 'globo', 'p1', true],
      ['notes:chat-stop', 'stream-1'],
      ['notes:get', 42, 'globo']
    ]);
  });

  it('delivers only the events of its own stream', () => {
    const { world, listeners } = loadNotesPreload();
    const received = [];
    const off = world.metisNativeNotes.chat.onEvent('stream-a', event => received.push(event));
    for (const [channel, handler] of listeners) {
      if (channel === 'notes:chat-event') {
        handler({}, 'stream-b', { type: 'delta', text: 'outro' });
        handler({}, 'stream-a', { type: 'delta', text: 'meu' });
      }
    }
    off();
    expect(received).toEqual([{ type: 'delta', text: 'meu' }]);
  });

  it('drives the frameless window chrome', async () => {
    const { world, invoke } = loadNotesPreload();
    await world.metisNativeNotes.minimize();
    await world.metisNativeNotes.toggleMaximize();
    await world.metisNativeNotes.close();
    await world.metisNativeNotes.pinStatus();
    await world.metisNativeNotes.togglePin();

    expect(invoke.mock.calls).toEqual([
      ['notes:window', 'minimize'],
      ['notes:window', 'toggle-maximize'],
      ['notes:window', 'close'],
      ['notes:pin', 'status'],
      ['notes:pin', 'toggle']
    ]);
  });
});

describe('preload surface', () => {
  it('exposes the agenda bridge at the top level, where the view reads it', () => {
    const { world } = loadPreload();
    expect(world.metisAgenda).toBeTypeOf('object');
    expect(Object.keys(world.metisAgenda).sort()).toEqual(['getSchedule', 'getWorkspaces', 'quickMeeting']);
  });

  it('does not nest the agenda bridge under the electron object', () => {
    const { world } = loadPreload();
    expect(world.electron).toBeTypeOf('object');
    expect(world.electron.metisAgenda).toBeUndefined();
  });

  it('routes agenda calls to the owner-scoped IPC channels', async () => {
    const { world, invoke } = loadPreload();
    const range = { start: '2026-11-30T00:00:00.000Z', end: '2026-12-01T00:00:00.000Z', workspace: 'all' };

    await world.metisAgenda.getWorkspaces();
    await world.metisAgenda.getSchedule(range);
    await world.metisAgenda.quickMeeting({ workspace: 'alpha' });

    expect(invoke.mock.calls).toEqual([
      ['metis-notes:agenda-workspaces'],
      ['metis-notes:agenda-schedule', range],
      ['metis-notes:quick-meeting', { workspace: 'alpha' }]
    ]);
  });

  it('keeps the screen permission helpers reachable from the app renderer', () => {
    const { world } = loadPreload();
    expect(world.electron.getScreenAccess).toBeTypeOf('function');
    expect(world.electron.requestScreenAccess).toBeTypeOf('function');
    expect(world.electron.openScreenCaptureSettings).toBeTypeOf('function');
  });
});
