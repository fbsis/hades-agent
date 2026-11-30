const logger = require('./logger');

const NOTE_PATH = '/api/v1/notes';
const MAX_TITLE = 300;
const MAX_CONTENT = 200_000;

function syncService() {
  return require('./workSyncService');
}

function activeWorkspaces() {
  const cfg = syncService().config();
  return (cfg.workspaces || []).filter(workspace => !workspace.archived && workspace.token);
}

function normalizeTitle(title) {
  const value = String(title || '').trim().slice(0, MAX_TITLE);
  return value || 'Sem título';
}

function normalizeContent(content) {
  return String(content ?? '').slice(0, MAX_CONTENT);
}

function normalizeNote(note) {
  if (!note || typeof note !== 'object') return null;
  const id = Number(note.id);
  if (!Number.isFinite(id)) return null;
  return {
    id,
    workspace: String(note.workspace || ''),
    title: String(note.title || ''),
    content: String(note.content || ''),
    revision: Number(note.revision) || 1,
    archived: Boolean(note.archived),
    reminder_at: note.reminder_at ?? null,
    expires_at: note.expires_at ?? null,
    reminder_status: note.reminder_status || 'pending',
    repeat: note.repeat || 'none'
  };
}

function byNewest(a, b) {
  return b.id - a.id;
}

/**
 * Lists notes from one workspace or from every synchronized workspace.
 *
 * Each Metis token is bound to a single workspace and the server rewrites the
 * `workspace` filter from the token, so "all" can only be built by asking each
 * one and merging. A workspace that fails does not hide the others.
 */
async function list(options = {}) {
  const workspace = String(options.workspace || 'all');
  const targets = workspace === 'all'
    ? activeWorkspaces()
    : activeWorkspaces().filter(item => item.id === workspace);
  if (!targets.length) {
    throw Object.assign(
      new Error('Nenhum workspace Metis está sincronizado neste computador.'),
      { status: 401 }
    );
  }
  const params = new URLSearchParams();
  const query = String(options.query || '').trim();
  if (query) params.set('q', query);
  if (options.includeArchived) params.set('include_archived', 'true');
  const suffix = params.toString() ? `?${params.toString()}` : '';

  const settled = await Promise.allSettled(targets.map(async target => {
    const rows = await syncService().request(`${NOTE_PATH}${suffix}`, {}, target.id);
    return (Array.isArray(rows) ? rows : []).map(normalizeNote).filter(Boolean);
  }));

  const notes = [];
  let failure;
  let answered = 0;
  for (const result of settled) {
    if (result.status === 'fulfilled') {
      answered += 1;
      notes.push(...result.value);
    } else {
      failure = failure || result.reason;
    }
  }
  if (!answered) {
    throw Object.assign(
      new Error(failure?.message || 'Falha ao carregar as notas.'),
      { status: failure?.status }
    );
  }
  if (failure) {
    logger.warn('NOTES', `Notas parciais: ${failure?.message || failure}`);
  }
  return notes.sort(byNewest);
}

async function get(id, workspace) {
  const noteId = Number(id);
  const owner = String(workspace || '');
  if (!Number.isFinite(noteId) || !owner) {
    throw Object.assign(new Error('Nota inválida.'), { status: 400 });
  }
  return normalizeNote(await syncService().request(`${NOTE_PATH}/${noteId}`, {}, owner));
}

async function create(input = {}) {
  const workspace = String(input.workspace || '');
  if (!workspace) throw Object.assign(new Error('Workspace obrigatório.'), { status: 400 });
  const note = await syncService().request(
    NOTE_PATH,
    {
      method: 'POST',
      body: JSON.stringify({
        workspace,
        title: normalizeTitle(input.title),
        content: normalizeContent(input.content)
      })
    },
    workspace
  );
  return normalizeNote(note);
}

async function update(id, input = {}) {
  const noteId = Number(id);
  if (!Number.isFinite(noteId)) throw Object.assign(new Error('Nota inválida.'), { status: 400 });
  const workspace = String(input.workspace || '');
  if (!workspace) throw Object.assign(new Error('Workspace obrigatório.'), { status: 400 });
  const body = {
    title: normalizeTitle(input.title),
    content: normalizeContent(input.content)
  };
  // Optimistic concurrency: the server rejects the write when someone else
  // saved a newer revision, instead of silently overwriting their text.
  if (Number.isFinite(Number(input.revision))) body.expected_revision = Number(input.revision);
  const note = await syncService().request(
    `${NOTE_PATH}/${noteId}`,
    { method: 'PATCH', body: JSON.stringify(body) },
    workspace
  );
  return normalizeNote(note);
}

async function remove(id, workspace) {
  const noteId = Number(id);
  const owner = String(workspace || '');
  if (!Number.isFinite(noteId) || !owner) {
    throw Object.assign(new Error('Nota inválida.'), { status: 400 });
  }
  await syncService().request(`${NOTE_PATH}/${noteId}`, { method: 'DELETE' }, owner);
  return true;
}

module.exports = { list, get, create, update, remove, activeWorkspaces };
