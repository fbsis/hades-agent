import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const source = readFileSync(new URL('../preload.js', import.meta.url), 'utf8');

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
