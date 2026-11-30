const logger = require('./logger');

/**
 * Chat with the workspace data, backed by Metis' own agent (`/api/v1/agent/*`).
 *
 * The agent lives on the server: it retrieves within the workspace scope, runs
 * read tools directly and turns every write into a proposal that the user has
 * to confirm. The desktop only streams it — no credential ever reaches the
 * renderer.
 */

function syncService() {
  return require('./workSyncService');
}

function workspaceConnection(workspaceId) {
  const cfg = syncService().config();
  const workspace = (cfg.workspaces || []).find(
    item => item.id === workspaceId && !item.archived && item.token
  );
  if (!workspace) {
    throw Object.assign(
      new Error('Escolha uma empresa para conversar: a memória é sempre de um workspace.'),
      { status: 400 }
    );
  }
  return {
    workspace,
    base: require('./workspaceWindowState').endpoint(cfg.baseURL)
  };
}

const AGENT_PATH = '/api/v1/agent';
const STREAM_LIMIT_BYTES = 2 * 1024 * 1024;
const STREAM_LIMIT_MS = 120_000;

function normalizeConversation(conversation) {
  if (!conversation || typeof conversation !== 'object') return null;
  return {
    id: String(conversation.id || ''),
    workspace: String(conversation.workspace || ''),
    title: String(conversation.title || 'Nova conversa'),
    created_at: conversation.created_at || null,
    messages: Array.isArray(conversation.messages)
      ? conversation.messages.map(normalizeMessage)
      : [],
    proposals: Array.isArray(conversation.proposals)
      ? conversation.proposals.map(normalizeProposal)
      : []
  };
}

function normalizeMessage(message) {
  return {
    id: Number(message.id) || 0,
    role: String(message.role || 'assistant'),
    content: String(message.content || ''),
    status: String(message.status || 'complete'),
    sources: Array.isArray(message.sources) ? message.sources : [],
    created_at: message.created_at || null
  };
}

function normalizeProposal(proposal) {
  return {
    id: String(proposal.id || ''),
    tool: String(proposal.tool || ''),
    args: proposal.args && typeof proposal.args === 'object' ? proposal.args : {},
    status: String(proposal.status || 'pending'),
    created_at: proposal.created_at || null,
    result: proposal.result ?? null
  };
}

async function status(workspaceId) {
  workspaceConnection(workspaceId);
  const data = await syncService().request(`${AGENT_PATH}/status`, {}, workspaceId);
  return {
    configured: Boolean(data?.configured),
    model: String(data?.model || ''),
    environmentManaged: Boolean(data?.environment_managed)
  };
}

async function listConversations(workspaceId) {
  workspaceConnection(workspaceId);
  const rows = await syncService().request(`${AGENT_PATH}/conversations`, {}, workspaceId);
  return (Array.isArray(rows) ? rows : [])
    .map(row => ({
      id: String(row.id || ''),
      workspace: String(row.workspace || ''),
      title: String(row.title || 'Nova conversa'),
      created_at: row.created_at || null
    }))
    .filter(item => item.id);
}

async function getConversation(workspaceId, conversationId) {
  workspaceConnection(workspaceId);
  const data = await syncService().request(
    `${AGENT_PATH}/conversations/${encodeURIComponent(conversationId)}`,
    {},
    workspaceId
  );
  return normalizeConversation(data);
}

async function createConversation(workspaceId, title = 'Nova conversa') {
  workspaceConnection(workspaceId);
  const data = await syncService().request(
    `${AGENT_PATH}/conversations`,
    {
      method: 'POST',
      body: JSON.stringify({
        workspace: workspaceId,
        title: String(title || 'Nova conversa').slice(0, 200) || 'Nova conversa'
      })
    },
    workspaceId
  );
  return normalizeConversation(data);
}

async function confirmProposal(workspaceId, proposalId, confirm) {
  workspaceConnection(workspaceId);
  const data = await syncService().request(
    `${AGENT_PATH}/proposals/${encodeURIComponent(proposalId)}/confirm`,
    { method: 'POST', body: JSON.stringify({ confirm: Boolean(confirm) }) },
    workspaceId
  );
  return data ?? true;
}

/**
 * Streams one message. `onEvent` receives the server events as they arrive:
 * sources, delta, tool, proposal, done, error.
 */
async function sendMessage({ workspaceId, conversationId, content, onEvent, signal }) {
  const { workspace, base } = workspaceConnection(workspaceId);
  const startedAt = Date.now();
  let received = 0;
  const response = await fetch(
    `${base}${AGENT_PATH}/conversations/${encodeURIComponent(conversationId)}/messages`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
        Authorization: `Bearer ${workspace.token}`
      },
      body: JSON.stringify({ content: String(content).slice(0, 20000) }),
      signal
    }
  );

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    let detail = '';
    try {
      detail = JSON.parse(text)?.detail || '';
    } catch { /* not json */ }
    throw Object.assign(
      new Error(
        typeof detail === 'string' && detail
          ? detail
          : `O agente não respondeu (${response.status}).`
      ),
      { status: response.status }
    );
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let last = null;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    received += value?.length || 0;
    if (received > STREAM_LIMIT_BYTES || Date.now() - startedAt > STREAM_LIMIT_MS) {
      throw new Error('A resposta do agente passou do limite. Tente uma pergunta mais específica.');
    }
    buffer += decoder.decode(value, { stream: true });
    let index;
    while ((index = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      if (!line.startsWith('data:')) continue;
      const raw = line.slice(5).trim();
      if (!raw || raw === '[DONE]') continue;
      let payload;
      try {
        payload = JSON.parse(raw);
      } catch {
        continue;
      }
      last = payload;
      onEvent(payload);
      if (payload.type === 'done' || payload.type === 'error') return payload;
    }
  }
  return last;
}

module.exports = {
  status,
  listConversations,
  getConversation,
  createConversation,
  confirmProposal,
  sendMessage,
  normalizeConversation
};
