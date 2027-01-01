// Self-check for main.js monitoring behaviour, run with: node tests/monitoring.test.js
// Runs the plugin against a mocked iina API. The preference store is shared between
// "sessions" to simulate an IINA restart.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const SRC = fs.readFileSync(path.join(__dirname, "..", "main.js"), "utf8");

function startSession(persisted, { execStdout = '{"ok":true,"matched":false}', askAnswer = false } = {}) {
  const asks = [];
  const handlers = {};
  const menuItems = [];
  const intervals = new Map();
  const execCalls = [];
  let nextId = 1;
  const state = { synced: 0, forceUpdates: 0, osd: [] };

  const iina = {
    core: { window: { loaded: true }, osd: (m) => state.osd.push(m) },
    event: { on: (name, cb) => { handlers[name] = cb; } },
    file: { exists: () => true },
    mpv: {
      getString: (k) => (k === "path" ? "https://radio.example/stream" : ""),
      getNumber: () => 0,
      getFlag: (k) => (k === "demuxer-via-network" ? true : false),
    },
    overlay: {
      loadFile() {}, setClickable() {}, onMessage() {}, postMessage() {}, show() {}, hide() {},
    },
    menu: {
      item: (title, action, options = {}) => {
        const item = { title, action, selected: Boolean(options.selected) };
        menuItems.push(item);
        return item;
      },
      addItem() {},
      separator: () => ({}),
      forceUpdate: () => { state.forceUpdates++; },
    },
    preferences: {
      get: (k) => persisted[k],
      set: (k, v) => { persisted[k] = v; },
      sync: () => { state.synced++; },
    },
    utils: {
      resolvePath: (p) => `/plugin${p.includes("@data") ? "" : ""}`,
      ask: (title) => { asks.push(title); return askAnswer; },
      exec: async (file, args) => {
        execCalls.push({ file, args });
        return { status: 0, stdout: execStdout, stderr: "" };
      },
      open() {},
    },
    console: { log() {} },
  };

  const sandbox = {
    iina,
    console: { log() {} },
    setTimeout: (fn, ms) => { const id = nextId++; intervals.set(id, { fn, ms, once: true }); return id; },
    clearTimeout: (id) => intervals.delete(id),
    setInterval: (fn, ms) => { const id = nextId++; intervals.set(id, { fn, ms, once: false }); return id; },
    clearInterval: (id) => intervals.delete(id),
    Promise, Math, Number, String, Boolean, JSON, Error, Date,
  };
  vm.createContext(sandbox);
  vm.runInContext(SRC, sandbox);

  const activeIntervals = () => [...intervals.values()].filter((t) => !t.once);
  return {
    fire: (name) => handlers[name] && handlers[name](),
    monitorItem: () => menuItems.find((m) => m.title === "Keep Shazam Monitoring On"),
    state,
    execCalls,
    asks,
    activeIntervals,
    flush: () => new Promise((r) => setImmediate(r)),
    runOnceTimers: async () => {
      for (const [id, t] of [...intervals.entries()]) {
        if (t.once) { intervals.delete(id); t.fn(); }
      }
      await new Promise((r) => setImmediate(r));
    },
  };
}

async function run() {
  // 1. Fresh install: monitoring is off, nothing polls.
  const store = {};
  let s = startSession(store);
  s.fire("iina.window-loaded");
  await s.flush();
  assert.equal(s.monitorItem().selected, false, "monitoring starts off");
  assert.equal(s.activeIntervals().length, 0, "no polling while off");

  // 2. User turns it on from the menu: persisted, synced, polling at 30 s.
  s.monitorItem().action();
  assert.equal(store.keepMonitoring, true, "toggle persists the preference");
  assert.ok(s.state.synced >= 1, "preferences are synced to disk");
  assert.equal(s.monitorItem().selected, true, "menu checkmark reflects state");
  assert.equal(s.activeIntervals().length, 1, "polling started");
  assert.equal(s.activeIntervals()[0].ms, 30000, "default 30 s interval");

  // 3. Changing files does not turn monitoring off, and recognition runs on load.
  s.fire("iina.file-loaded");
  await s.runOnceTimers();
  assert.equal(store.keepMonitoring, true, "file change keeps monitoring on");
  assert.equal(s.activeIntervals().length, 1, "polling survives file change");
  assert.ok(s.execCalls.some((c) => c.args[0].endsWith("scripts/recognize.py")), "auto-recognize ran on load");

  // 4. IINA restart: a new session reads the saved preference and resumes polling.
  s = startSession(store);
  s.fire("iina.window-loaded");
  await s.flush();
  assert.equal(s.monitorItem().selected, true, "restart shows monitoring still on");
  assert.equal(s.activeIntervals().length, 1, "polling resumes after restart");

  // 5. Only the user's manual toggle turns it off.
  s.monitorItem().action();
  assert.equal(store.keepMonitoring, false, "manual toggle turns it off");
  assert.equal(s.activeIntervals().length, 0, "polling stops when turned off");

  // 6. Off stays off across restarts.
  s = startSession(store);
  s.fire("iina.window-loaded");
  await s.flush();
  assert.equal(s.monitorItem().selected, false, "stays off after restart");
  assert.equal(s.activeIntervals().length, 0, "no polling while off");

  // 7. First-run dependency setup runs on window load.
  assert.ok(s.execCalls.some((c) => c.file === "/bin/bash" && c.args[0].endsWith("scripts/setup.sh")), "setup.sh runs on load");

  // 8. FFmpeg missing: the user is asked, and declining installs nothing.
  const missing = '{"ok":false,"errorCode":"missing_ffmpeg","errorTitle":"FFmpeg Not Found","error":"x"}';
  s = startSession({ autoRecognize: true }, { execStdout: missing, askAnswer: false });
  s.fire("iina.window-loaded");
  await s.flush();
  s.fire("iina.file-loaded");
  await s.runOnceTimers();
  await s.flush();
  assert.equal(s.asks.length, 1, "user is asked once about FFmpeg");
  assert.ok(!s.execCalls.some((c) => c.file.endsWith("brew")), "declining installs nothing");

  // 9. Accepting runs Homebrew's ffmpeg install, and only then.
  s = startSession({ autoRecognize: true }, { execStdout: missing, askAnswer: true });
  s.fire("iina.window-loaded");
  await s.flush();
  s.fire("iina.file-loaded");
  await s.runOnceTimers();
  await s.flush();
  const brew = s.execCalls.find((c) => c.file.endsWith("/brew"));
  assert.ok(brew, "accepting runs brew");
  assert.equal(JSON.stringify(brew.args), '["install","ffmpeg"]', "only brew install ffmpeg is run");

  // 10. The question is asked at most once per IINA session.
  s.fire("iina.file-loaded");
  await s.runOnceTimers();
  await s.flush();
  assert.equal(s.asks.length, 1, "no repeated FFmpeg prompts in one session");

  console.log("monitoring self-check: all 10 checks passed");
}

run().catch((err) => {
  console.error("monitoring self-check FAILED:", err.message);
  process.exit(1);
});
