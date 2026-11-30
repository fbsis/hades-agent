const {
  app,
  BrowserWindow,
  Menu,
  Tray,
  nativeImage,
  session,
  screen,
  shell,
  globalShortcut,
  ipcMain,
  dialog,
} = require("electron");
const path = require("node:path");
const { fileURLToPath } = require("node:url");
const state = require("./workspaceWindowState");
const store = require("../store/jsonStore");
const { createProvisioner } = require("./workspaceProvisioning");
const { protectWindow, bindContentProtection } = require("../windows/contentProtection");
const { createQuickMeeting, workspaceForEvent, agendaWorkspaceForEvent } = require("./quickMeeting");
const { randomUUID } = require("node:crypto");
const windows = new Map();
const localAgendaWindows = new Map();
let tray;
let panel;
let initialized = false;
let lastKey;
const shortcuts = new Set();
const panelPath = path.resolve(__dirname, "../work/work-panel.html");
function config() {
  const raw = store.getSettings().workSync || {};
  return {
    baseURL: "https://work.home.fbsis.com",
    workspaces: [],
    windows: {},
    ...raw,
  };
}
const AGENDA_WINDOW_KEY = "local-agenda";
function persist(change) {
  store.saveSettings({
    ...store.getSettings(),
    workSync: { ...config(), ...change },
  });
}
function publicConfig() {
  const cfg = config();
  return {
    ...cfg,
    workspaces: cfg.workspaces.map(({ token, ...w }) => w),
    connection: provisioner.snapshot(),
  };
}
async function request(apiPath, options = {}, workspace) {
  const cfg = config(),
    base = state.endpoint(cfg.baseURL);
  const connection = cfg.workspaces.find((w) => w.id === workspace);
  // /api/schedule is the same event list, but served from the server's file
  // cache with stale-while-revalidate: ~100ms instead of re-fetching every
  // calendar source (~4-10s). /api/v1/calendar/events stays for older servers.
  const agendaRequest = /^\/api\/schedule(?:\?|$)/.test(apiPath)
    || /\/api\/v1\/calendar\/events(?:\?|$)/.test(apiPath);
  const agendaTimeout = agendaRequest ? 30000 : 15000;
  const agendaPayload = body => (
    /^\/api\/schedule(?:\?|$)/.test(apiPath) ? (Array.isArray(body.events) ? body.events : []) : body.data
  );
  if (workspace !== undefined && workspace !== null && !connection?.token)
    throw new Error('O acesso desta empresa ainda não está preparado. Atualize a integração.');
  if (workspace === undefined && agendaRequest) {
    const tokens = (cfg.workspaces || []).filter(item => !item.archived && item.token);
    if (!tokens.length) throw new Error("Nenhum workspace Metis está sincronizado neste computador.");
    // One slow or unreachable workspace must not blank the whole calendar: keep
    // every workspace that answered and only fail when none did.
    const settled = await Promise.allSettled(tokens.map(async item => {
      const url = new URL(base + apiPath);
      url.searchParams.set("workspace", item.id);
      const response = await fetch(url.toString(), {
        ...options,
        headers: { ...(options.headers || {}), Authorization: "Bearer " + item.token },
        signal: AbortSignal.timeout(agendaTimeout),
      });
      const text = await response.text();
      if (text.length > 2_000_000) throw new Error("Resposta acima do limite");
      const body = JSON.parse(text);
      if (!response.ok) throw new Error(typeof body.detail === "string" ? body.detail : "Falha ao consultar agenda");
      const rows = agendaPayload(body);
      return Array.isArray(rows) ? rows : [];
    }));
    const events = [];
    let failure;
    for (const result of settled) {
      if (result.status === "fulfilled") events.push(...result.value);
      else failure = failure || result.reason;
    }
    if (!settled.some(result => result.status === "fulfilled")) {
      const detail = failure?.name === "TimeoutError"
        ? "A agenda demorou demais para responder."
        : failure?.message || "Falha ao consultar a agenda.";
      throw new Error(detail);
    }
    if (failure) require("./logger").warn("WORK_SYNC", `Agenda parcial: ${failure?.message || failure}`);
    return events;
  }
  const response = await fetch(base + apiPath, {
    ...options,
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(connection ? { Authorization: "Bearer " + connection.token } : {}),
      ...options.headers,
    },
    signal: AbortSignal.timeout(agendaTimeout),
  });
  const text = await response.text();
  if (text.length > 2_000_000) throw new Error("Resposta acima do limite");
  if (!text.trim()) {
    // 204 from DELETE/PATCH-without-body: nothing to parse.
    if (response.ok) return null;
    const emptyError = new Error(`Falha ao consultar o Metis (${response.status})`);
    emptyError.status = response.status;
    throw emptyError;
  }
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw new Error("O servidor não retornou JSON. Confira a URL.");
  }
  if (!response.ok) {
    const error = new Error(
      typeof body.detail === "string"
        ? body.detail
        : "Falha ao consultar o Metis",
    );
    // Callers need the status: 409 means "someone else edited this note".
    error.status = response.status;
    throw error;
  }
  return agendaRequest ? agendaPayload(body) : body.data;
}
const provisioner = createProvisioner({ getConfig: config, persist, request });
const quickMeeting = createQuickMeeting({
  getSettings: () => store.getSettings(), getSessions: () => store.getInterviewSessions(),
  show: () => require("../windows/windowManager").showCommandPanel("transcription"),
  notify: pending => require("../windows/windowManager").get("command")?.webContents.send("quick-meeting-request", pending),
});
async function refreshWorkspaces() {
  try {
    await provisioner.refresh();
  } finally {
    const ids = new Set(config().workspaces.map((w) => w.id));
    for (const [k, w] of windows)
      if (!ids.has(k.split(":")[0])) {
        rememberWindow(k, w);
        w.destroy();
      }
    rebuildTray();
  }
  return publicConfig();
}
function rememberWindow(k, win) {
  if (win.isDestroyed()) return;
  const cfg = config();
  persist({
    windows: {
      ...cfg.windows,
      [k]: {
        ...cfg.windows[k],
        bounds: win.getBounds(),
        url: win.webContents.getURL(),
        visible: win.isVisible(),
      },
    },
  });
}
function applyPreferences(k, win) {
  const p = config().windows[k] || {};
  win.setAlwaysOnTop(!!p.pinned, "floating");
  if (process.platform === "darwin")
    win.setVisibleOnAllWorkspaces(!!p.allSpaces, {
      visibleOnFullScreen: !!p.allSpaces,
    });
  protectWindow(win);
}
function contextMenu(k, win, params = {}) {
  const p = config().windows[k] || {};
  const text = require('./textContextMenu').textItems(params, win);
  return Menu.buildFromTemplate([
    ...text,
    ...(text.length ? [{ type: 'separator' }] : []),
    { role: 'copy' }, { role: 'paste', enabled: !!params.isEditable },
    {
      label: "Sempre por cima",
      type: "checkbox",
      checked: !!p.pinned,
      click: (item) => preferences(k, { pinned: item.checked }),
    },
    {
      label: "Mostrar em todas as Mesas",
      type: "checkbox",
      checked: !!p.allSpaces,
      enabled: process.platform === "darwin",
      click: (item) => preferences(k, { allSpaces: item.checked }),
    },
    {
      label: "Ocultar ao perder foco",
      type: "checkbox",
      checked: !!p.autoHide,
      click: (item) => preferences(k, { autoHide: item.checked }),
    },
    { type: "separator" },
    { label: "Ocultar esta janela", click: () => win.hide() },
    { label: "Ocultar todas as centrais", click: hideAll },
    { label: "Preferências / conexões", click: openPanel },
  ]);
}
const nativeNotesWindows = new Map();
/**
 * Native notes window. Local content only (no remote app, no token injection),
 * with the same content protection as every other Metis surface so it stays
 * invisible while sharing the screen.
 */
function openNativeNotes(workspace = "all") {
  const owner = String(workspace || "all");
  const cfg = config();
  const connection = cfg.workspaces.find((w) => w.id === owner);
  if (connection?.archived)
    throw new Error("Notas indisponíveis para este workspace arquivado.");
  const k = `${owner}:native-notes`;
  const existing = nativeNotesWindows.get(k);
  if (existing && !existing.isDestroyed()) {
    protectWindow(existing);
    existing.show();
    existing.focus();
    return existing;
  }
  const prefs = cfg.windows[k] || {};
  const area = screen.getPrimaryDisplay().workArea;
  // Compact by default and remembered afterwards: the window content, not the
  // frame, is what the size refers to.
  const width = Math.min(area.width, Math.max(560, Number(prefs.bounds?.width) || 820));
  const height = Math.min(area.height, Math.max(420, Number(prefs.bounds?.height) || 560));
  const win = new BrowserWindow({
    width,
    height,
    ...(Number.isFinite(prefs.bounds?.x) && Number.isFinite(prefs.bounds?.y)
      ? { x: prefs.bounds.x, y: prefs.bounds.y }
      : (() => {
          // Cascade new windows so several workspaces do not stack exactly.
          const open = [...nativeNotesWindows.values()].filter((item) => !item.isDestroyed()).length;
          const offset = Math.min(open, 6) * 26;
          return {
            x: Math.max(area.x, area.x + area.width - width - 30 - offset),
            y: Math.min(area.y + 40 + offset, area.y + area.height - height - 20),
          };
        })()),
    useContentSize: true,
    minWidth: 560,
    minHeight: 420,
    // Frameless: the window draws its own controls, so no title bar eats space.
    frame: false,
    roundedCorners: true,
    backgroundColor: "#11151c",
    title: `Metis — Notas${connection ? " — " + connection.name : ""}`,
    show: false,
    autoHideMenuBar: true,
    skipTaskbar: process.platform === "darwin",
    webPreferences: {
      preload: path.join(__dirname, "../work/native-notes-preload.js"),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
    },
  });
  bindContentProtection(win);
  // The renderer asks for its own key: pin state and bounds live in settings.
  win.metisNotesKey = k;
  if (prefs.pinned) win.setAlwaysOnTop(true, "floating");
  nativeNotesWindows.set(k, win);
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  let boundsTimer;
  const rememberBounds = () => {
    if (win.isDestroyed()) return;
    clearTimeout(boundsTimer);
    boundsTimer = setTimeout(() => {
      if (win.isDestroyed()) return;
      persist({
        windows: { ...config().windows, [k]: { ...config().windows[k], bounds: win.getBounds() } },
      });
    }, 400);
    boundsTimer.unref?.();
  };
  win.on("resize", rememberBounds);
  win.on("move", rememberBounds);
  win.on("close", (event) => {
    if (!app.isQuitting) {
      rememberBounds();
      event.preventDefault();
      win.hide();
    }
  });
  win.on("closed", () => {
    clearTimeout(boundsTimer);
    nativeNotesWindows.delete(k);
  });
  win.once("ready-to-show", () => {
    win.show();
    win.focus();
  });
  const notesURL = app.isPackaged
    ? require("node:url").pathToFileURL(path.resolve(__dirname, "../../dist/notes.html")).toString()
    : "http://localhost:3000/notes.html";
  void win.loadURL(`${notesURL}?workspace=${encodeURIComponent(owner)}`);
  return win;
}
function openNativeNotesWindow() {
  return openNativeNotes("all");
}
function nativeNotesPinned(win) {
  const key = win?.metisNotesKey;
  return Boolean(key && config().windows[key]?.pinned);
}
function toggleNativeNotesPinned(win) {
  const key = win?.metisNotesKey;
  if (!key) return false;
  const pinned = !config().windows[key]?.pinned;
  preferences(key, { pinned });
  // Apply on the reporting window as well: preferences resolves the window by
  // key, and this is the one the user actually clicked.
  if (win && !win.isDestroyed()) win.setAlwaysOnTop(pinned, "floating");
  return pinned;
}
/** Asks which workspace to open, like the web notes window used to. */
function openNativeNotesMenu(parent) {
  const companies = config().workspaces.filter((w) => !w.archived && w.token);
  if (companies.length === 1) {
    openNativeNotes(companies[0].id);
    return;
  }
  const items = companies.length
    ? [
        { label: "Todos os workspaces", click: () => openNativeNotes("all") },
        { type: "separator" },
        ...companies.map((company) => ({
          label: company.name,
          click: () => openNativeNotes(company.id),
        })),
      ]
    : [{ label: "Configurar integração web", click: openPanel }];
  Menu.buildFromTemplate(items).popup({ window: parent });
}
function open(workspace, mode = "notes", toggle = false, instance = "") {
  if (mode === "native-notes") return openNativeNotes(workspace || "all");
  const cfg = config(),
    connection = cfg.workspaces.find((w) => w.id === workspace);
  if (mode === "agenda" && connection?.archived)
    throw new Error("Agenda indisponível para este workspace arquivado.");
  if (mode !== "agenda" && !connection?.token)
    throw new Error(
      "O acesso desta empresa ainda não está pronto. Atualize a integração na central.",
    );
  const k = mode === "agenda"
    ? AGENDA_WINDOW_KEY
    : state.key(workspace, mode) + (instance ? ":" + instance : "");
  const ownerWorkspace = workspace || AGENDA_WINDOW_KEY;
  if (mode !== "agenda") {
    lastKey = k;
    persist({ lastWorkspace: workspace });
  }
  const existing = (mode === "agenda" ? localAgendaWindows : windows).get(k);
  if (existing && !existing.isDestroyed()) {
    protectWindow(existing);
    if (toggle && existing.isVisible()) existing.hide();
    else {
      existing.show();
      existing.focus();
    }
    return;
  }
  const prefs = mode === "agenda" ? {} : cfg.windows[k] || {};
  const area = screen.getDisplayMatching(
    prefs.bounds || screen.getPrimaryDisplay().workArea,
  ).workArea;
  // Compare against a normalised origin: a baseURL with a trailing slash used to
  // look like a foreign origin and sent every navigation to the browser.
  const workspaceOrigin = (() => {
    try {
      return new URL(cfg.baseURL).origin;
    } catch {
      return "";
    }
  })();
  const isolated = session.fromPartition(state.partition(ownerWorkspace));
  isolated.setPermissionRequestHandler((_webContents, _permission, callback) =>
    callback(false),
  );
  if (mode !== "agenda") {
    // Remote content has no Node/core IPC. Its dedicated preload exposes only two
    // owner-scoped actions; recording requires native confirmation. Capabilities
    // are injected only for this exact origin and never appear in the URL.
    isolated.webRequest.onBeforeSendHeaders((details, callback) => {
      const headers = { ...details.requestHeaders };
      if (new URL(details.url).origin === workspaceOrigin)
        headers.Authorization =
          "Bearer " +
          (config().workspaces.find((w) => w.id === workspace)?.token || "");
      else {
        delete headers.Authorization;
        delete headers.authorization;
      }
      callback({ requestHeaders: headers });
    });
  }
  const agendaBounds = mode === "agenda"
    ? state.bounds({ width: 1100, height: 760 }, area, "full")
    : state.bounds(prefs.bounds, area, mode);
  const win = new BrowserWindow({
    ...agendaBounds,
    title: `Metis — ${connection?.name || "Agenda"} — ${mode === "notes" ? "Notas" : mode === "agenda" ? "Agenda" : "Completo"}`,
    show: false,
    autoHideMenuBar: true,
    skipTaskbar: process.platform === "darwin",
    webPreferences: {
      preload: path.join(__dirname, mode === "agenda" ? "../work/agenda-preload.js" : "../work/notes-preload.js"),
      partition: state.partition(ownerWorkspace),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
    },
  });
  bindContentProtection(win);
  (mode === "agenda" ? localAgendaWindows : windows).set(k, win);
  if (mode !== "agenda") applyPreferences(k, win);
  win.webContents.setWindowOpenHandler(({ url }) => {
    // A popup from the workspace itself belongs to the workspace. Handing it to
    // the default browser moved focus out of the note being written.
    let sameOrigin = false;
    try {
      sameOrigin = new URL(url).origin === workspaceOrigin;
    } catch {
      sameOrigin = false;
    }
    if (!sameOrigin && /^https?:\/\//.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (event, url) => {
    const devServer = !!process.env?.VITE_DEV_SERVER_URL || process.env?.NODE_ENV === "development";
    const allowedOrigin = mode === "agenda"
      ? (devServer ? new URL("http://localhost:3000").origin : "null")
      : workspaceOrigin;
    const targetOrigin = new URL(url).origin;
    if (mode === "agenda" && !devServer && url.startsWith("file://")) return;
    if (targetOrigin !== allowedOrigin) {
      event.preventDefault();
      if (/^https?:\/\//.test(url)) void shell.openExternal(url);
    }
  });
  if (mode !== "agenda") {
    win.webContents.on("context-menu", (_event, params) =>
      contextMenu(k, win, params).popup({ window: win }),
    );
  }
  let timer;
  const remember = () => {
    if (mode === "agenda") return;
    clearTimeout(timer);
    timer = setTimeout(() => rememberWindow(k, win), 300);
    timer.unref?.();
  };
  win.on("move", remember);
  win.on("resize", remember);
  if (mode !== "agenda") win.webContents.on("did-navigate-in-page", remember);
  win.on("focus", () => {
    if (mode !== "agenda") {
      lastKey = k;
      persist({ lastWorkspace: workspace });
      // Focus changes are cheap to log and are the only way to tell why a note
      // window stops receiving input.
      require("./logger").info("WORK_SYNC", `window focused: ${k}`);
    }
  });
  win.on("show", remember);
  win.on("hide", remember);
  win.on("blur", () => {
    if (mode !== "agenda") require("./logger").info("WORK_SYNC", `window blurred: ${k}`);
    if (mode !== "agenda" && config().windows[k]?.autoHide)
      setTimeout(() => {
        if (!win.isDestroyed() && !win.isFocused() && !panel?.isFocused())
          win.hide();
      }, 200);
  });
  win.on("close", (event) => {
    if (mode !== "agenda") rememberWindow(k, win);
    if (!app.isQuitting) {
      event.preventDefault();
      win.hide();
    }
  });
  win.on("closed", () => {
    clearTimeout(timer);
    (mode === "agenda" ? localAgendaWindows : windows).delete(k);
  });
  win.once("ready-to-show", () => {
    win.show();
    win.focus();
  });
  const isDevServer = !!process.env?.VITE_DEV_SERVER_URL || process.env?.NODE_ENV === "development";
  const agendaURL = isDevServer
    ? "http://localhost:3000/agenda.html"
    : require("node:url").pathToFileURL(path.resolve(__dirname, "../../dist/agenda.html")).toString();
  void win.loadURL(mode === "agenda"
    ? agendaURL
    : state.windowURL(cfg.baseURL, workspace, mode, prefs.url));
  rebuildTray();
}
function hideAll() {
  for (const win of windows.values()) if (!win.isDestroyed()) win.hide();
  for (const win of localAgendaWindows.values()) if (!win.isDestroyed()) win.hide();
}
function preferences(k, change) {
  const [workspace, mode] = k.split(":");
  state.key(workspace, mode);
  const cfg = config();
  const allowed = {};
  for (const key of ["pinned", "allSpaces", "autoHide"])
    if (key in change) allowed[key] = !!change[key];
  if ("spaceLabel" in change)
    allowed.spaceLabel = String(change.spaceLabel).slice(0, 100);
  if ("hotkey" in change) allowed.hotkey = String(change.hotkey).slice(0, 100);
  persist({
    windows: { ...cfg.windows, [k]: { ...cfg.windows[k], ...allowed } },
  });
  // Native notes windows live in their own map: looking only at `windows`
  // persisted the preference but never applied it to the live window.
  const win = windows.get(k) || nativeNotesWindows.get(k);
  if (win) applyPreferences(k, win);
  registerShortcuts();
  rebuildTray();
  return publicConfig();
}
function registerShortcuts() {
  for (const shortcut of shortcuts) globalShortcut.unregister(shortcut);
  shortcuts.clear();
  const register = (shortcut, callback) => {
    if (!shortcut) return;
    if (globalShortcut.isRegistered(shortcut))
      throw new Error("Atalho já registrado: " + shortcut);
    if (!globalShortcut.register(shortcut, callback))
      throw new Error("Não foi possível registrar o atalho");
    shortcuts.add(shortcut);
  };
  for (const [k, p] of Object.entries(config().windows)) {
    if (p.hotkey) {
      const [workspace, mode, instance] = k.split(":");
      register(p.hotkey, () => open(workspace, mode, true, instance));
    }
  }
  // Preserve existing Metis shortcuts; defaults are opt-in to avoid conflicts.
}
function rebuildTray() {
  if (!tray) return;
  const cfg = config();
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Abrir Metis desktop", click: () => require("../windows/windowManager").showCommandPanel("command") },
      { label: "Configurações da integração web", click: openPanel },
      ...cfg.workspaces.map((w) => ({
        label: w.name,
        submenu: [
          { label: "Notas flutuantes", click: () => open(w.id, "notes", true) },
          { label: "Aplicação web", click: () => open(w.id, "full", true) },
        ],
      })),
      { type: "separator" },
      {
        label: "Mostrar última central",
        enabled: !!lastKey,
        click: () => {
          if (lastKey) {
            const [w, m, instance] = lastKey.split(":");
            open(w, m, false, instance);
          }
        },
      },
      { label: "Ocultar centrais", click: hideAll },
    ]),
  );
}
function openAgendaWindow() {
  return open(undefined, "agenda");
}
function openPanel() {
  if (panel && !panel.isDestroyed()) {
    protectWindow(panel);
    panel.show();
    panel.focus();
    return;
  }
  panel = new BrowserWindow({
    width: 780,
    height: 800,
    title: "Metis — Configurações da integração web",
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "../work/work-preload.js"),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });
  bindContentProtection(panel);
  panel.once("ready-to-show", () => {
    panel.show();
    panel.focus();
  });
  panel.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  panel.webContents.on("will-navigate", (event) => event.preventDefault());
  void panel.loadFile(panelPath);
}
function openNotesMenu(parent) {
  const companies = config().workspaces.filter(w => !w.archived && w.token);
  if (companies.length === 1) { open(companies[0].id, "notes", false, randomUUID()); return; }
  Menu.buildFromTemplate(companies.length ? companies.map(w => ({ label: w.name, click: () => open(w.id, "notes", false, randomUUID()) })) : [{ label: "Configurar integração web", click: openPanel }]).popup({ window: parent });
}
/**
 * The agenda is also rendered inside the copilot, which lives in an application
 * window rather than in the dedicated agenda window. Those windows are ours and
 * load only the local renderer, so they get the same all-workspaces view.
 */
function isAppWindow(event) {
  if (event.senderFrame !== event.sender.mainFrame) return false;
  const appWindows = require("../windows/windowManager").windows || {};
  return Object.values(appWindows).some(
    (win) => win && !win.isDestroyed() && win.webContents === event.sender,
  );
}
function agendaOwner(event) {
  if (isAppWindow(event)) return AGENDA_WINDOW_KEY;
  return agendaWorkspaceForEvent(event, [...windows, ...localAgendaWindows], config().baseURL);
}
function trustedCore(event) {
  const command = require("../windows/windowManager").get("command");
  if (!command || event.sender !== command.webContents || event.senderFrame !== event.sender.mainFrame) throw new Error("Janela principal necessária.");
}
function trusted(event) {
  if (event.senderFrame !== event.sender.mainFrame)
    throw new Error("Frame não permitido");
  let url;
  try {
    url = new URL(event.senderFrame.url);
  } catch {
    throw new Error("Origem inválida");
  }
  if (
    url.protocol !== "file:" ||
    path.resolve(fileURLToPath(url)) !== panelPath
  )
    throw new Error("Origem não autorizada");
}
function init() {
  if (initialized) return;
  initialized = true;
  ipcMain.handle("metis-quick:pending", event => { trustedCore(event); return quickMeeting.peek(); });
  ipcMain.handle("metis-quick:ack", (event, identifier) => { trustedCore(event); quickMeeting.acknowledge(identifier); });
  ipcMain.handle("metis-notes:agenda-workspaces", async event => {
    const owner = agendaOwner(event);
    if (owner !== AGENDA_WINDOW_KEY) {
      const workspace = config().workspaces.find(item => item.id === owner && !item.archived);
      return workspace ? [{ id: workspace.id, name: workspace.name, color: workspace.color }] : [];
    }
    return config().workspaces
      .filter(workspace => !workspace.archived)
      .map(({ id, name, color }) => ({ id, name, color }));
  });
  ipcMain.handle("metis-notes:agenda-schedule", async (event, range = {}) => {
    const workspace = agendaOwner(event);
    const start = new Date(range.start);
    const end = new Date(range.end);
    if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start || end - start > 31 * 86400000) {
      throw new Error("Intervalo da agenda inválido.");
    }
    const requested = workspace === AGENDA_WINDOW_KEY
      ? String(range.workspace || "all")
      : workspace;
    // The server always scopes the call to the token's workspace, so "all" is a
    // fan-out here and a single workspace goes straight to that token.
    const query = `start=${encodeURIComponent(start.toISOString())}&end=${encodeURIComponent(end.toISOString())}`;
    const schedule = () => (!requested || requested === "all"
      ? request(`/api/schedule?${query}`)
      : request(`/api/schedule?${query}`, {}, requested));
    try {
      return await schedule();
    } catch (error) {
      // Older server without the cached schedule endpoint: use the plain list.
      if (error?.status !== 404) throw error;
      const legacy = `/api/v1/calendar/events?${query}&workspace=${encodeURIComponent(requested || "all")}`;
      return !requested || requested === "all" ? request(legacy) : request(legacy, {}, requested);
    }
  });
  ipcMain.handle("metis-notes:quick-meeting", async (event, args = {}) => {
    const owner = agendaOwner(event);
    const workspace = owner === AGENDA_WINDOW_KEY ? String(args.workspace || "") : owner;
    return quickMeeting.request(workspace, args, {
      agendaEvent: {
        id: String(args.agendaEvent?.id || ""),
        start: String(args.agendaEvent?.start || ""),
        end: String(args.agendaEvent?.end || ""),
      },
    });
  });
  ipcMain.handle("metis-notes:action", async (event, action, args = {}) => {
    const workspace = workspaceForEvent(event, windows, config().baseURL);
    const ownerEntry = [...windows.entries()].find(([, win]) => win.webContents === event.sender);
    if (!ownerEntry) throw new Error("Janela de notas não encontrada.");
    const [ownerKey] = ownerEntry;
    if (action === "pin-status") return { pinned: !!config().windows[ownerKey]?.pinned };
    if (action === "toggle-pinned") {
      const pinned = !config().windows[ownerKey]?.pinned;
      preferences(ownerKey, { pinned });
      return { pinned };
    }
    if (action === "new-window") { open(workspace, "notes", false, randomUUID()); return { opened: true }; }
    if (action !== "quick-meeting") throw new Error("Ação não permitida.");
    // The workspace is fixed by the authenticated notes window. Start the quick
    // meeting immediately; the title is collected by the meeting setup panel.
    workspaceForEvent(event, windows, config().baseURL);
    return quickMeeting.request(workspace, args);
  });
  ipcMain.handle("metis-work:command", async (event, command, args = {}) => {
    trusted(event);
    if (command === "config") return publicConfig();
    if (command === "desktop") {
      const target = args.panel || "command";
      if (!["command", "chat", "settings"].includes(target)) throw new Error("Tela não permitida");
      require("../windows/windowManager").showCommandPanel(target);
      panel?.hide();
      return { opened: target };
    }
    if (command === "endpoint") {
      const baseURL = state.endpoint(args.url),
        cfg = config();
      if (baseURL !== cfg.baseURL) {
        if (cfg.workspaces.length && args.confirmSwitch !== true)
          throw new Error(
            "Confirme a troca de servidor para não misturar empresas.",
          );
        for (const win of windows.values()) win.destroy();
        persist({
          baseURL,
          workspaces: [],
          windows: {},
          lastWorkspace: undefined,
        });
        provisioner.reset();
        lastKey = undefined;
      }
      return refreshWorkspaces();
    }
    if (command === "list") return request("/api/v1/workspaces");
    if (command === "refresh" || command === "connect")
      return refreshWorkspaces();
    if (command === "reconnect") {
      await provisioner.reconnect(String(args.workspace));
      rebuildTray();
      return publicConfig();
    }
    if (command === "disconnect") {
      const cfg = config();
      for (const [k, w] of windows) {
        if (k.startsWith(args.workspace + ":")) {
          rememberWindow(k, w);
          w.destroy();
        }
      }
      persist({
        workspaces: cfg.workspaces.filter((w) => w.id !== args.workspace),
      });
      rebuildTray();
      return publicConfig();
    }
    if (command === "open") {
      open(String(args.workspace), String(args.mode));
      return publicConfig();
    }
    if (command === "agenda") {
      openAgendaWindow();
      return { opened: "agenda" };
    }
    if (command === "native-notes") {
      openNativeNotes(String(args.workspace || "all"));
      return { opened: "native-notes" };
    }
    if (command === "preferences")
      return preferences(String(args.key), args.change || {});
    if (command === "hide") {
      hideAll();
      return publicConfig();
    }
    if (command === "sync") {
      return require("./workMeetingSync").syncPending();
    }
    if (command === "sessions") {
      return store
        .getInterviewSessions()
        .filter((s) => s.config?.workspaceId)
        .map((s) => ({
          id: s.id,
          title: s.title,
          workspace: s.config.workspaceId,
          status: s.workSync?.status || "pending",
          error: s.workSync?.error,
        }));
    }
    throw new Error("Comando não permitido");
  });
  // macOS stays discreet: no status/menu-bar icon. Entry points live in the app.
  if (process.platform !== "darwin") {
    const image = nativeImage
      .createFromPath(path.join(__dirname, "../../public/icon/metis-symbol.png"))
      .resize({ width: 20, height: 20 });
    tray = new Tray(image);
    tray.setToolTip("Metis — Central de trabalho");
    rebuildTray();
  }
  try {
    registerShortcuts();
  } catch (error) {
    require("./logger").warn("WORK_SYNC", error.message);
  }
  const update = () =>
    refreshWorkspaces().catch((error) =>
      require("./logger").warn("WORK_SYNC", error.message),
    );
  void update();
  const syncTimer = setInterval(() => {
    void update();
    require("./workMeetingSync")
      .syncPending(false)
      .catch(() => {});
  }, 60000);
  syncTimer.unref?.();
  const initial = setTimeout(
    () =>
      require("./workMeetingSync")
        .syncPending(false)
        .catch(() => {}),
    5000,
  );
  initial.unref?.();
  app.on("before-quit", () => {
    for (const [k, w] of windows) rememberWindow(k, w);
    for (const win of localAgendaWindows.values()) if (!win.isDestroyed()) win.destroy();
  });
}
module.exports = {
  init,
  open,
  openPanel,
  openNotesMenu,
  openAgendaWindow,
  openNativeNotes,
  openNativeNotesWindow,
  openNativeNotesMenu,
  nativeNotesPinned,
  toggleNativeNotesPinned,
  hideAll,
  preferences,
  config,
  publicConfig,
  request,
  refreshWorkspaces,
};
