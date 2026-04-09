#!/usr/bin/env node

/**
 * samplebrowser — Terminal GUI for browsing and previewing audio samples.
 *
 * Usage:  node src/app.js [directory]
 *
 * Keys:
 *   ↑ / k        move up
 *   ↓ / j        move down
 *   → / l / Enter  enter directory or play file
 *   ← / h / Esc    go up one directory
 *   Space          toggle play / stop
 *   S              stop playback
 *   A              toggle auto-play on navigation
 *   PgUp / PgDn    fast scroll (±10)
 *   Home / End     jump to first / last item
 *   ~              jump to home directory
 *   R              refresh current directory
 *   Q / Ctrl-C     quit
 */

import { createRequire } from "module";
import { readdir, stat } from "fs/promises";
import { join, extname, basename, dirname, resolve } from "path";
import { spawn } from "child_process";
import { homedir } from "os";
import process from "process";

// blessed is CommonJS — use createRequire to import from ESM
const require = createRequire(import.meta.url);
const blessed = require("blessed");

// ─────────────────────────────────────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────────────────────────────────────

const AUDIO_EXT = new Set([
  ".wav",
  ".wave",
  ".mp3",
  ".aiff",
  ".aif",
  ".flac",
  ".ogg",
  ".m4a",
  ".aac",
  ".opus",
  ".wma",
  ".wv",
  ".ape",
  ".caf",
]);

const FORMAT_LABEL = {
  ".wav": "WAV",
  ".wave": "WAV",
  ".mp3": "MP3",
  ".aiff": "AIFF",
  ".aif": "AIFF",
  ".flac": "FLAC",
  ".ogg": "OGG",
  ".m4a": "M4A",
  ".aac": "AAC",
  ".opus": "OPUS",
  ".wma": "WMA",
  ".wv": "WV",
  ".ape": "APE",
  ".caf": "CAF",
};

// Accent colors per format (blessed named colors)
const FORMAT_COLOR = {
  ".wav": "cyan",
  ".wave": "cyan",
  ".mp3": "magenta",
  ".aiff": "cyan",
  ".aif": "cyan",
  ".flac": "green",
  ".ogg": "yellow",
  ".m4a": "blue",
  ".aac": "blue",
  ".opus": "red",
};

// ─────────────────────────────────────────────────────────────────────────────
// Audio Player
// ─────────────────────────────────────────────────────────────────────────────

function createPlayer() {
  let activeProc = null;
  let activeFile = null;
  let playing = false;

  function getCommand(filePath) {
    const ext = extname(filePath).toLowerCase();
    if (process.platform === "darwin") {
      return ["afplay", [filePath]];
    }
    if (process.platform === "linux") {
      if (ext === ".mp3") return ["mpg123", ["-q", filePath]];
      if (ext === ".ogg") return ["ogg123", ["-q", filePath]];
      return ["aplay", ["-q", filePath]];
    }
    // Generic fallback: requires ffmpeg
    return ["ffplay", ["-nodisp", "-autoexit", "-loglevel", "quiet", filePath]];
  }

  function trySpawn(filePath, onDone) {
    const [cmd, args] = getCommand(filePath);
    const p = spawn(cmd, args, { stdio: "ignore" });

    p.on("close", () => {
      if (activeProc === p) {
        activeProc = null;
        activeFile = null;
        playing = false;
        onDone?.();
      }
    });

    p.on("error", () => {
      if (activeProc !== p) return;
      // Primary command failed — try ffplay as universal fallback
      const fb = spawn(
        "ffplay",
        ["-nodisp", "-autoexit", "-loglevel", "quiet", filePath],
        { stdio: "ignore" },
      );
      activeProc = fb;

      fb.on("close", () => {
        if (activeProc === fb) {
          activeProc = null;
          activeFile = null;
          playing = false;
          onDone?.();
        }
      });
      fb.on("error", () => {
        if (activeProc === fb) {
          activeProc = null;
          activeFile = null;
          playing = false;
        }
      });
    });

    return p;
  }

  return {
    play(filePath, onDone) {
      this.stop();
      activeFile = filePath;
      playing = true;
      activeProc = trySpawn(filePath, onDone);
    },

    stop() {
      if (activeProc) {
        try {
          activeProc.kill("SIGTERM");
        } catch {
          /* ignore */
        }
        activeProc = null;
      }
      activeFile = null;
      playing = false;
    },

    get current() {
      return activeFile;
    },
    get isPlaying() {
      return playing;
    },
  };
}

const player = createPlayer();

// ─────────────────────────────────────────────────────────────────────────────
// File System Helpers
// ─────────────────────────────────────────────────────────────────────────────

const isAudioFile = (name) => AUDIO_EXT.has(extname(name).toLowerCase());

const collator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});

async function listDirectory(dirPath) {
  let entries;
  try {
    entries = await readdir(dirPath, { withFileTypes: true });
  } catch {
    return [];
  }

  const dirs = entries
    .filter((e) => e.isDirectory() && !e.name.startsWith("."))
    .sort((a, b) => collator.compare(a.name, b.name))
    .map((e) => ({ name: e.name, isDir: true, path: join(dirPath, e.name) }));

  const files = entries
    .filter((e) => e.isFile() && !e.name.startsWith(".") && isAudioFile(e.name))
    .sort((a, b) => collator.compare(a.name, b.name))
    .map((e) => ({ name: e.name, isDir: false, path: join(dirPath, e.name) }));

  return [...dirs, ...files];
}

function formatBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1_048_576) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1_048_576).toFixed(2)} MB`;
}

function formatDate(d) {
  return d.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "2-digit",
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Application
// ─────────────────────────────────────────────────────────────────────────────

async function run() {
  // ── Resolve starting directory ────────────────────────────────────────────
  let startPath = process.argv[2]
    ? resolve(process.argv[2].replace(/^~/, homedir()))
    : process.cwd();

  try {
    const s = await stat(startPath);
    if (!s.isDirectory()) startPath = dirname(startPath);
  } catch {
    startPath = homedir();
  }

  // ── Application state ────────────────────────────────────────────────────
  const state = {
    path: startPath,
    items: [],
    cursor: 0,
    autoPlay: true,
  };

  // ── Blessed screen ────────────────────────────────────────────────────────
  const screen = blessed.screen({
    smartCSR: true,
    title: "samplebrowser",
    fullUnicode: true,
    forceUnicode: true,
    dockBorders: true,
  });

  // ── Widgets ───────────────────────────────────────────────────────────────

  // Top title / now-playing bar
  const titleBar = blessed.box({
    parent: screen,
    top: 0,
    left: 0,
    width: "100%",
    height: 1,
    tags: true,
    style: { bg: "#0d47a1", fg: "white" },
  });

  // Left panel: file list
  const fileList = blessed.list({
    parent: screen,
    top: 1,
    left: 0,
    width: "62%",
    height: "100%-4",
    label: " Files ",
    border: { type: "line" },
    tags: true,
    scrollable: true,
    alwaysScroll: true,
    mouse: false,
    style: {
      border: { fg: "#29b6f6" },
      label: { fg: "#29b6f6", bold: true },
      selected: { bg: "#1565c0", fg: "white", bold: true },
      item: { fg: "#eeeeee" },
    },
    scrollbar: {
      ch: "│",
      style: { fg: "#29b6f6" },
    },
  });

  // Right panel: preview / file info
  const previewBox = blessed.box({
    parent: screen,
    top: 1,
    right: 0,
    width: "38%",
    height: "100%-4",
    label: " Preview ",
    border: { type: "line" },
    tags: true,
    padding: { left: 1, right: 1, top: 0, bottom: 0 },
    style: {
      border: { fg: "#29b6f6" },
      label: { fg: "#29b6f6", bold: true },
      fg: "#cccccc",
    },
  });

  // Bottom help bar
  const helpBar = blessed.box({
    parent: screen,
    bottom: 0,
    left: 0,
    width: "100%",
    height: 3,
    tags: true,
    border: { type: "line" },
    padding: { left: 1 },
    style: {
      border: { fg: "#2a2a2a" },
      bg: "#080808",
      fg: "#555555",
    },
  });

  // ── Render functions ──────────────────────────────────────────────────────

  function renderTitleBar() {
    const shortPath = state.path.replace(homedir(), "~");
    const playStatus = player.isPlaying
      ? `  {green-fg}{bold}▶  ${basename(player.current)}{/bold}{/green-fg}`
      : "  {#3a3a4a-fg}■  stopped{/#3a3a4a-fg}";

    titleBar.setContent(
      ` {bold}{#29b6f6-fg}♪ samplebrowser{/#29b6f6-fg}{/bold}  {#5c7a8a-fg}${shortPath}{/#5c7a8a-fg}${playStatus}`,
    );
  }

  function renderFileList() {
    const rows = state.items.map((item) => {
      if (item.isDir) {
        return `{yellow-fg}▸ {bold}${item.name}/{/bold}{/yellow-fg}`;
      }

      const ext = extname(item.name).toLowerCase();
      const isNowPlaying = player.isPlaying && player.current === item.path;
      const color = isNowPlaying ? "green" : (FORMAT_COLOR[ext] ?? "white");
      const label = FORMAT_LABEL[ext] ?? ext.toUpperCase().replace(".", "");
      const playIcon = isNowPlaying ? "{green-fg}▶{/green-fg} " : "  ";
      const nameOnly = item.name.slice(0, item.name.length - ext.length);

      return (
        `${playIcon}{${color}-fg}${nameOnly}{/${color}-fg}` +
        `{#4a4a4a-fg}${ext}{/#4a4a4a-fg}  {#2e3a3f-fg}${label}{/#2e3a3f-fg}`
      );
    });

    fileList.setItems(
      rows.length
        ? rows
        : ["{#444-fg}  (no audio files in this folder){/#444-fg}"],
    );
    fileList.select(state.cursor);

    const dirLabel = basename(state.path) || state.path;
    const count = state.items.length
      ? ` {#29b6f6-fg}{bold}${dirLabel}{/bold}{/#29b6f6-fg} {#3a3a4a-fg}${state.items.length} items{/#3a3a4a-fg} `
      : ` {#29b6f6-fg}{bold}${dirLabel}{/bold}{/#29b6f6-fg} `;
    fileList.setLabel(count);
  }

  async function renderPreview() {
    const item = state.items[state.cursor];

    if (!item) {
      previewBox.setContent("\n{#333-fg}  Nothing selected{/#333-fg}");
      return;
    }

    const lines = [""];

    if (item.isDir) {
      lines.push(" {yellow-fg}{bold}▸  Folder{/bold}{/yellow-fg}");
      lines.push("");
      lines.push(` {bold}{white-fg}${item.name}{/white-fg}{/bold}`);
      lines.push("");
      lines.push(" {#2a2a2a-fg}──────────────────{/#2a2a2a-fg}");
      lines.push("");
      lines.push(" {#555-fg}→  Enter to open{/#555-fg}");
    } else {
      const ext = extname(item.name).toLowerCase();
      const color = FORMAT_COLOR[ext] ?? "white";
      const label = FORMAT_LABEL[ext] ?? ext.replace(".", "").toUpperCase();
      const nameOnly = item.name.slice(0, item.name.length - ext.length);
      const isNowPlaying = player.isPlaying && player.current === item.path;

      lines.push(` {${color}-fg}{bold}♪  ${label}{/bold}{/${color}-fg}`);
      lines.push("");
      lines.push(` {bold}{white-fg}${nameOnly}{/white-fg}{/bold}`);
      lines.push(` {#4a4a4a-fg}${ext}{/#4a4a4a-fg}`);
      lines.push("");
      lines.push(" {#2a2a2a-fg}──────────────────{/#2a2a2a-fg}");
      lines.push("");

      try {
        const s = await stat(item.path);
        lines.push(
          ` {#666-fg}Size  {/#666-fg}{white-fg}${formatBytes(s.size)}{/white-fg}`,
        );
        lines.push(
          ` {#666-fg}Date  {/#666-fg}{#999-fg}${formatDate(s.mtime)}{/#999-fg}`,
        );
      } catch {
        /* ignore stat errors */
      }

      lines.push("");
      lines.push(" {#2a2a2a-fg}──────────────────{/#2a2a2a-fg}");
      lines.push("");

      if (isNowPlaying) {
        lines.push(" {green-fg}{bold}▶  Playing…{/bold}{/green-fg}");
        lines.push("");
        lines.push(" {#444-fg}S  ·  stop{/#444-fg}");
      } else {
        lines.push(" {#383838-fg}■  Ready{/#383838-fg}");
        lines.push("");
        lines.push(" {#444-fg}Space / Enter  ·  play{/#444-fg}");
      }

      lines.push("");
      lines.push(" {#2a2a2a-fg}──────────────────{/#2a2a2a-fg}");
      lines.push("");
      lines.push(
        state.autoPlay
          ? " {green-fg}◉  auto-play{/green-fg}"
          : " {#383838-fg}○  auto-play{/#383838-fg}",
      );
      lines.push(" {#333-fg}A  ·  toggle{/#333-fg}");
    }

    previewBox.setContent(lines.join("\n"));
  }

  function renderHelpBar() {
    const autoLabel = state.autoPlay
      ? "{green-fg}◉{/green-fg}{#555-fg} auto{/#555-fg}"
      : "{#383838-fg}○ auto{/#383838-fg}";

    const parts = [
      "{#666-fg}↑↓ / jk{/#666-fg}",
      "{#666-fg}→↵ open·play{/#666-fg}",
      "{#666-fg}← esc back{/#666-fg}",
      "{#666-fg}Space play{/#666-fg}",
      autoLabel,
      "{#555-fg}S stop{/#555-fg}",
      "{#555-fg}R reload{/#555-fg}",
      "{#555-fg}~ home{/#555-fg}",
      "{#555-fg}PgUp/Dn ×10{/#555-fg}",
      "{#555-fg}O finder{/#555-fg}",
      "{#555-fg}Q quit{/#555-fg}",
    ];

    helpBar.setContent(parts.join("  "));
  }

  async function render() {
    renderTitleBar();
    renderFileList();
    await renderPreview();
    renderHelpBar();
    screen.render();
  }

  // ── Directory operations ──────────────────────────────────────────────────

  async function enterDirectory(dirPath) {
    player.stop();
    state.path = dirPath;
    state.cursor = 0;
    state.items = await listDirectory(dirPath);
    await render();
  }

  async function navigateUp() {
    const parent = dirname(state.path);
    if (parent === state.path) return; // already at filesystem root

    player.stop();

    const prevName = basename(state.path);
    state.path = parent;
    state.items = await listDirectory(parent);

    // Re-select the folder we just came from
    const idx = state.items.findIndex((it) => it.isDir && it.name === prevName);
    state.cursor = idx >= 0 ? idx : 0;

    await render();
  }

  function playCurrentIfAudio() {
    if (!state.autoPlay) return;
    const item = state.items[state.cursor];
    if (item && !item.isDir) {
      player.play(item.path, async () => {
        await render();
      });
    }
  }

  // ── Cursor movement ───────────────────────────────────────────────────────

  async function moveCursor(delta) {
    const next = Math.max(
      0,
      Math.min(state.items.length - 1, state.cursor + delta),
    );
    if (next !== state.cursor) {
      state.cursor = next;
      playCurrentIfAudio(); // fire immediately before render
      await render();
    }
  }

  async function jumpCursor(pos) {
    const clamped = Math.max(0, Math.min(state.items.length - 1, pos));
    state.cursor = clamped;
    playCurrentIfAudio(); // fire immediately before render
    await render();
  }

  // ── Actions ───────────────────────────────────────────────────────────────

  async function activateSelected() {
    const item = state.items[state.cursor];
    if (!item) return;

    if (item.isDir) {
      await enterDirectory(item.path);
    } else {
      player.play(item.path, async () => {
        await render();
      });
      await render();
    }
  }

  async function playSelected() {
    const item = state.items[state.cursor];
    if (!item || item.isDir) return;
    player.play(item.path, async () => {
      await render();
    });
    await render();
  }

  // ── Key bindings ──────────────────────────────────────────────────────────

  // Ensure audio stops however the process ends
  const stopOnExit = () => {
    try {
      player.stop();
    } catch {
      /* ignore */
    }
  };
  process.once("exit", stopOnExit);
  process.once("SIGINT", () => {
    stopOnExit();
    process.exit(0);
  });
  process.once("SIGTERM", () => {
    stopOnExit();
    process.exit(0);
  });
  process.once("SIGHUP", () => {
    stopOnExit();
    process.exit(0);
  });

  const quit = () => {
    player.stop();
    screen.destroy();
    process.exit(0);
  };

  screen.key(["q", "C-c"], quit);

  screen.key(["up", "k"], async () => moveCursor(-1));
  screen.key(["down", "j"], async () => moveCursor(1));
  screen.key(["pageup"], async () => moveCursor(-10));
  screen.key(["pagedown"], async () => moveCursor(10));
  screen.key(["home"], async () => jumpCursor(0));
  screen.key(["end"], async () => jumpCursor(Number.MAX_SAFE_INTEGER));

  screen.key(["right", "l", "enter"], async () => activateSelected());
  screen.key(["left", "h", "escape"], async () => navigateUp());

  screen.key(["space"], async () => playSelected());

  screen.key(["s"], async () => {
    player.stop();
    await render();
  });

  screen.key(["a"], async () => {
    state.autoPlay = !state.autoPlay;
    await render();
  });

  screen.key(["r"], async () => {
    state.items = await listDirectory(state.path);
    await render();
  });

  screen.key(["~"], async () => enterDirectory(homedir()));

  screen.key(["o"], () => {
    const item = state.items[state.cursor];
    if (!item) return;
    spawn("open", ["-R", item.path], {
      stdio: "ignore",
      detached: true,
    }).unref();
  });

  // ── Bootstrap ─────────────────────────────────────────────────────────────

  await enterDirectory(startPath);
  fileList.focus();
  playCurrentIfAudio(); // auto-play first item if it's an audio file
}

run().catch((err) => {
  process.stderr.write(`Fatal: ${err.message}\n`);
  process.exit(1);
});
