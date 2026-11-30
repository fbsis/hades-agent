import { describe, it, expect } from 'vitest';
import Module, { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);

function loadStore(directory) {
  const id = require.resolve('./jsonStore.js');
  const previous = require.cache[id];
  const original = Module._load;
  delete require.cache[id];
  Module._load = function (name, ...args) {
    if (name === 'electron') return { app: { getPath: () => directory } };
    return original.call(this, name, ...args);
  };
  try {
    return require('./jsonStore.js');
  } finally {
    Module._load = original;
    if (previous) require.cache[id] = previous;
    else delete require.cache[id];
  }
}

async function withStore(run) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'metis-store-'));
  try {
    return await run(loadStore(directory), directory);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

const read = (directory, file) => fs.readFileSync(path.join(directory, file), 'utf8');

describe('queued saves', () => {
  it('lands the newest snapshot after a burst of saves', async () => {
    await withStore(async (store, directory) => {
      const sessions = [];
      store.saveInterviewSessions([{ id: 'one' }]);
      store.saveInterviewSessions([{ id: 'two' }]);
      store.saveInterviewSessions([{ id: 'three' }]);

      await store.flushPendingWrites();

      expect(JSON.parse(read(directory, 'interview_sessions.json'))).toEqual([{ id: 'three' }]);
    });
  });

  it('returns before the file is written', async () => {
    await withStore(async (store, directory) => {
      const file = path.join(directory, 'interview_sessions.json');
      store.saveInterviewSessions([{ id: 'late' }]);

      expect(fs.existsSync(file)).toBe(false);
      await store.flushPendingWrites();
      expect(fs.existsSync(file)).toBe(true);
    });
  });

  it('writes meeting sessions without indentation', async () => {
    await withStore(async (store, directory) => {
      store.saveInterviewSessions([{ id: 'compact', transcript: [{ id: 'turn' }] }]);
      await store.flushPendingWrites();

      const raw = read(directory, 'interview_sessions.json');
      expect(raw).not.toContain('\n');
      expect(JSON.parse(raw)).toEqual([{ id: 'compact', transcript: [{ id: 'turn' }] }]);
    });
  });

  it('keeps the cache authoritative while the write is pending', async () => {
    await withStore(async (store, directory) => {
      store.saveInterviewSessions([{ id: 'cached' }]);
      expect(store.getInterviewSessions()).toEqual([{ id: 'cached' }]);
      await store.flushPendingWrites();
    });
  });

  it('flushes synchronously for the quit path', async () => {
    await withStore((store, directory) => {
      store.saveInterviewSessions([{ id: 'quit' }]);
      store.flushPendingWritesSync();
      expect(JSON.parse(read(directory, 'interview_sessions.json'))).toEqual([{ id: 'quit' }]);
    });
  });
});
