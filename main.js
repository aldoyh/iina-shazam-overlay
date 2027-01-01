const {
  core,
  event,
  file,
  mpv,
  menu,
  overlay,
  preferences,
  utils,
  console,
} = iina;

const DEFAULT_PREFS = {
  position: "bottom-left",
  autoHideSeconds: 0,
  autoRecognize: false,
  livePollSeconds: 0,
  sampleSeconds: 12,
  pythonPath: "",
  ffmpegPath: "",
  showOsdFallback: true,
  keepMonitoring: false,
};

let overlayLoaded = false;
let setupRunning = false;
let monitorItem = null;
let overlayVisible = false;
let isRecognizing = false;
let autoHideTimer = null;
let livePollTimer = null;
let lastTrackKey = "";
let lastMatchedTrack = null;

function getPref(key) {
  const value = preferences.get(key);
  if (value === undefined || value === null) {
    return DEFAULT_PREFS[key];
  }
  return value;
}

function getAllPrefs() {
  return {
    position: String(getPref("position") || "bottom-left"),
    autoHideSeconds: Number(getPref("autoHideSeconds")),
    autoRecognize: Boolean(getPref("autoRecognize")),
    livePollSeconds: Number(getPref("livePollSeconds")),
    sampleSeconds: Math.min(14, Math.max(6, Number(getPref("sampleSeconds")) || 12)),
    pythonPath: String(getPref("pythonPath") || "").trim(),
    ffmpegPath: String(getPref("ffmpegPath") || "").trim(),
    showOsdFallback: Boolean(getPref("showOsdFallback")),
    keepMonitoring: isMonitoring(),
  };
}

// Monitoring is a user switch: it stays on across files, streams and IINA restarts
// until the user turns it off from the menu or Preferences.
function isMonitoring() {
  return Boolean(getPref("keepMonitoring"));
}

function setMonitoring(on) {
  preferences.set("keepMonitoring", on);
  preferences.sync();
  if (monitorItem) monitorItem.selected = on;
  menu.forceUpdate();
  restartLivePolling();
  core.osd(on ? "Shazam: monitoring on (stays on until turned off)" : "Shazam: monitoring off");
}

// FFmpeg is never installed without asking. Asked at most once per IINA session.
let ffmpegOffered = false;

function offerFfmpegInstall() {
  if (ffmpegOffered) return;
  ffmpegOffered = true;

  const brew = ["/opt/homebrew/bin/brew", "/usr/local/bin/brew"].find(pathExists);
  if (!brew) {
    core.osd("Shazam: FFmpeg missing. Install it (brew install ffmpeg), then reopen IINA.");
    return;
  }

  const yes = utils.ask(
    "Shazam Now Playing needs FFmpeg to sample audio. Install it now with Homebrew (brew install ffmpeg)?"
  );
  if (!yes) {
    core.osd("Shazam: FFmpeg not installed. Run: brew install ffmpeg");
    return;
  }

  core.osd("Shazam: installing FFmpeg with Homebrew, this can take a few minutes...");
  utils
    .exec(brew, ["install", "ffmpeg"])
    .then(({ status, stderr }) => {
      if (status === 0) {
        core.osd("Shazam: FFmpeg installed");
      } else {
        console.log(`FFmpeg install failed (${status}): ${stderr}`);
        core.osd("Shazam: FFmpeg install failed, see Log Viewer");
      }
    })
    .catch((err) => console.log(`FFmpeg install error: ${err}`));
}

// Runs scripts/setup.sh. It returns at once when dependencies are already in place.
async function ensureDependencies() {
  const pluginDir = resolvePluginDir();
  if (!pluginDir || setupRunning) return;
  setupRunning = true;
  try {
    const { status, stderr } = await utils.exec(
      "/bin/bash",
      [`${pluginDir}/scripts/setup.sh`],
      pluginDir
    );
    if (status !== 0) {
      console.log(`Shazam setup failed (${status}): ${stderr}`);
      core.osd("Shazam: setup failed, see Log Viewer for details");
    }
  } catch (err) {
    console.log(`Shazam setup error: ${err}`);
  } finally {
    setupRunning = false;
  }
}

function clearAutoHide() {
  if (autoHideTimer) {
    clearTimeout(autoHideTimer);
    autoHideTimer = null;
  }
}

function scheduleAutoHide(seconds) {
  clearAutoHide();
  if (seconds > 0) {
    autoHideTimer = setTimeout(() => {
      hideOverlay();
    }, seconds * 1000);
  }
}

function ensureOverlayLoaded() {
  if (overlayLoaded) return true;
  if (!core.window.loaded) return false;

  try {
    overlay.loadFile("overlay.html");
    overlay.setClickable(false);
    overlay.onMessage("close-overlay", () => {
      hideOverlay();
    });
    overlay.onMessage("retry-recognize", () => {
      recognizeCurrentAudio({ force: true });
    });
    overlay.onMessage("open-link", (payload) => {
      if (payload && payload.url && typeof payload.url === "string") {
        utils.open(payload.url);
      }
    });
    overlay.onMessage("overlay-ready", () => {
      overlay.postMessage("config", { position: getPref("position") });
      if (lastMatchedTrack && overlayVisible) {
        overlay.postMessage("state", { status: "matched", track: lastMatchedTrack });
      }
    });
    overlayLoaded = true;
    return true;
  } catch (err) {
    console.log(`Failed to load overlay: ${err}`);
    return false;
  }
}

function showOverlayState(payload, autoHideSec = 0) {
  const ready = ensureOverlayLoaded();
  if (!ready) {
    if (getPref("showOsdFallback") && payload.status === "matched" && payload.track) {
      core.osd(`Shazam: ${payload.track.title} - ${payload.track.artist}`);
    } else if (getPref("showOsdFallback") && payload.message) {
      core.osd(`Shazam: ${payload.message}`);
    }
    return;
  }

  overlay.postMessage("config", { position: getPref("position") });
  overlay.postMessage("state", payload);
  overlay.show();
  overlay.setClickable(true);
  overlayVisible = true;
  scheduleAutoHide(autoHideSec);
}

function hideOverlay() {
  clearAutoHide();
  if (!overlayLoaded) return;
  overlay.postMessage("state", { status: "hidden" });
  overlay.setClickable(false);
  overlay.hide();
  overlayVisible = false;
}

function toggleOverlay() {
  if (overlayVisible) {
    hideOverlay();
  } else if (lastMatchedTrack) {
    showOverlayState(
      { status: "matched", track: lastMatchedTrack },
      getAllPrefs().autoHideSeconds
    );
  } else {
    recognizeCurrentAudio({ force: true });
  }
}

function pathExists(p) {
  if (!p) return false;
  try {
    return Boolean(file.exists(p));
  } catch (_) {
    return false;
  }
}

function resolvePluginDir() {
  const candidates = [
    "~/Library/Application Support/com.colliderli.iina/plugins/iina-shazam-overlay.iinaplugin-dev",
    "~/Library/Application Support/com.colliderli.iina/plugins/com.doytech.iina-shazam-overlay.iinaplugin-dev",
    "~/Library/Application Support/com.colliderli.iina/plugins/iina-shazam-overlay.iinaplugin",
    "~/Library/Application Support/com.colliderli.iina/plugins/com.doytech.iina-shazam-overlay.iinaplugin",
  ];

  for (const raw of candidates) {
    try {
      const resolved = utils.resolvePath(raw);
      if (pathExists(`${resolved}/scripts/recognize.py`)) {
        return resolved;
      }
    } catch (_) {}
  }

  return "";
}

function resolveHelperScriptPath(pluginDir) {
  if (pluginDir) {
    return `${pluginDir}/scripts/recognize.py`;
  }
  try {
    const dataScript = utils.resolvePath("@data/scripts/recognize.py");
    if (pathExists(dataScript)) return dataScript;
  } catch (_) {}
  return "scripts/recognize.py";
}

async function resolvePythonBinary(preferredPath, pluginDir) {
  const candidates = [];
  if (preferredPath) candidates.push(preferredPath);

  // 1. Prefer the plugin-local virtualenv created by Install.command / install_dev.sh
  if (pluginDir) {
    candidates.push(`${pluginDir}/.venv/bin/python3`);
  }
  try {
    const dataVenv = utils.resolvePath("@data/.venv/bin/python3");
    if (dataVenv) candidates.push(dataVenv);
  } catch (_) {}

  // 2. Fallback to standard framework / Homebrew / system Python locations
  candidates.push(
    "/usr/local/bin/python3",
    "/opt/homebrew/bin/python3",
    "/usr/bin/python3"
  );

  for (const bin of candidates) {
    if (pathExists(bin)) {
      return bin;
    }
  }
  return preferredPath || "/usr/bin/python3";
}

function getCurrentMediaInfo() {
  const path = mpv.getString("path") || mpv.getString("stream-open-filename") || "";
  const mediaTitle = mpv.getString("media-title") || "";
  const timePos = Number(mpv.getNumber("time-pos")) || 0;
  const isNetwork =
    Boolean(mpv.getFlag("demuxer-via-network")) ||
    /^https?:\/\//i.test(path) ||
    /^rtmps?:\/\//i.test(path) ||
    /^icyx?:\/\//i.test(path) ||
    /^mmsh?:\/\//i.test(path);
  const paused = Boolean(mpv.getFlag("pause"));

  return { path, mediaTitle, timePos, isNetwork, paused };
}

async function recognizeCurrentAudio({ force = false, silentWhenUnchanged = false } = {}) {
  if (isRecognizing) {
    if (force) {
      core.osd("Shazam: Already recognizing current audio...");
    }
    return;
  }

  const info = getCurrentMediaInfo();
  if (!info.path) {
    showOverlayState(
      {
        status: "error",
        title: "No Audio Loaded",
        message: "Open a local file or stream in IINA first.",
      },
      6
    );
    return;
  }

  if (setupRunning) {
    showOverlayState(
      {
        status: "error",
        title: "Preparing Shazam",
        message: "Installing dependencies for the first run. Try again in a minute.",
      },
      6
    );
    return;
  }

  const prefs = getAllPrefs();
  isRecognizing = true;

  if (!silentWhenUnchanged) {
    showOverlayState(
      {
        status: "listening",
        message: info.isNetwork
          ? `Listening to live stream (${prefs.sampleSeconds}s)...`
          : `Sampling audio (${prefs.sampleSeconds}s)...`,
        mediaTitle: info.mediaTitle || "",
      },
      0
    );
  }

  try {
    const pluginDir = resolvePluginDir();
    const pythonBin = await resolvePythonBinary(prefs.pythonPath, pluginDir);
    const scriptPath = resolveHelperScriptPath(pluginDir);
    const args = [
      scriptPath,
      "--input",
      info.path,
      "--duration",
      String(prefs.sampleSeconds),
    ];

    if (!info.isNetwork && info.timePos > 0) {
      args.push("--start", String(Math.floor(info.timePos)));
    }
    if (info.isNetwork) {
      args.push("--stream");
    }
    if (prefs.ffmpegPath) {
      args.push("--ffmpeg", prefs.ffmpegPath);
    }

    console.log(`Exec: ${pythonBin} ${args.join(" ")} (cwd=${pluginDir || "default"})`);
    const { status, stdout, stderr } = await utils.exec(
      pythonBin,
      args,
      pluginDir || undefined
    );
    const raw = (stdout || "").trim();

    if (!raw) {
      const cleanedErr = (stderr || "")
        .trim()
        .replace(/^.*Python\.app\/Contents\/MacOS\/Python:\s*/i, "");
      throw new Error(
        cleanedErr
          ? cleanedErr.slice(0, 220)
          : `Recognizer exited with code ${status}`
      );
    }

    let result;
    try {
      const lastLine = raw.split("\n").pop();
      result = JSON.parse(lastLine);
    } catch (parseErr) {
      throw new Error(`Invalid JSON response from recognizer: ${raw.slice(0, 140)}`);
    }

    if (!result.ok) {
      if (result.errorCode === "missing_ffmpeg") offerFfmpegInstall();
      showOverlayState(
        {
          status: "error",
          title: result.errorTitle || "Recognition Failed",
          message: result.error || "Unknown error occurred.",
          hint: result.hint || "",
        },
        12
      );
      return;
    }

    if (!result.matched || !result.track) {
      if (!silentWhenUnchanged) {
        showOverlayState(
          {
            status: "no-match",
            title: "No Match Found",
            message: "Shazam couldn't identify this clip. Try again in a few seconds.",
          },
          7
        );
      }
      return;
    }

    const track = result.track;
    const trackKey = `${track.title || ""}::${track.artist || ""}`.toLowerCase();
    lastMatchedTrack = track;

    if (silentWhenUnchanged && trackKey === lastTrackKey) {
      return;
    }
    lastTrackKey = trackKey;

    showOverlayState(
      {
        status: "matched",
        track,
        isStream: info.isNetwork,
      },
      prefs.autoHideSeconds
    );
  } catch (err) {
    console.log(`Shazam recognition error: ${err}`);
    if (!silentWhenUnchanged) {
      showOverlayState(
        {
          status: "error",
          title: "Shazam Error",
          message: String(err.message || err),
        },
        12
      );
    }
  } finally {
    isRecognizing = false;
  }
}

function restartLivePolling() {
  if (livePollTimer) {
    clearInterval(livePollTimer);
    livePollTimer = null;
  }

  let pollSec = Number(getPref("livePollSeconds")) || 0;
  // Monitoring without an explicit interval falls back to a 30 s poll.
  if (isMonitoring() && pollSec < 15) pollSec = 30;
  if (pollSec < 15) return;

  livePollTimer = setInterval(() => {
    const info = getCurrentMediaInfo();
    if (!info.path || info.paused || !info.isNetwork) return;
    recognizeCurrentAudio({ silentWhenUnchanged: true });
  }, pollSec * 1000);
}

function setupMenu() {
  menu.addItem(
    menu.item(
      "Recognize Audio with Shazam",
      () => recognizeCurrentAudio({ force: true }),
      { keyBinding: "Ctrl+Alt+S" }
    )
  );
  menu.addItem(
    menu.item(
      "Toggle Shazam Overlay",
      () => toggleOverlay(),
      { keyBinding: "Ctrl+Alt+H" }
    )
  );
  menu.addItem(menu.separator());
  monitorItem = menu.item("Keep Shazam Monitoring On", () => setMonitoring(!isMonitoring()), {
    selected: isMonitoring(),
  });
  menu.addItem(monitorItem);
  menu.addItem(
    menu.item("Refresh Live Polling Settings", () => {
      restartLivePolling();
      core.osd("Shazam: Settings refreshed");
    })
  );
}

setupMenu();

event.on("iina.window-loaded", () => {
  ensureOverlayLoaded();
  restartLivePolling();
  ensureDependencies();
});

event.on("iina.file-loaded", () => {
  lastTrackKey = "";
  lastMatchedTrack = null;
  restartLivePolling();

  if (getPref("autoRecognize") || isMonitoring()) {
    setTimeout(() => {
      const info = getCurrentMediaInfo();
      if (info.path && !info.paused) {
        recognizeCurrentAudio({ silentWhenUnchanged: false });
      }
    }, 2500);
  }
});

event.on("iina.file-started", () => {
  restartLivePolling();
});
