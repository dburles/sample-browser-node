#!/usr/bin/env node

/**
 * sample-browser-node — Terminal GUI for browsing and previewing audio samples.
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
// Theme
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Query macOS appearance via `defaults read -g AppleInterfaceStyle`.
 * Returns a Promise<'dark'|'light'>. Non-macOS always resolves 'dark'.
 */
function queryMacOSScheme() {
  return new Promise((resolve) => {
    if (process.platform !== "darwin") return resolve("dark");
    const p = spawn("defaults", ["read", "-g", "AppleInterfaceStyle"], {
      stdio: ["ignore", "pipe", "ignore"],
    });
    let out = "";
    p.stdout.on("data", (d) => {
      out += d;
    });
    p.on("close", (code) =>
      resolve(code === 0 && out.trim() === "Dark" ? "dark" : "light"),
    );
    p.on("error", () => resolve("dark"));
  });
}

/** Detect initial colour scheme from env vars (synchronous, used at startup). */
function detectColorScheme() {
  const fgbg = process.env.COLORFGBG;
  if (fgbg) {
    const parts = fgbg.split(";");
    const bg = parseInt(parts[parts.length - 1], 10);
    if (!isNaN(bg) && bg >= 8) return "light";
    if (!isNaN(bg) && bg < 8) return "dark";
  }
  const termBg = (process.env.TERM_BACKGROUND ?? "").toLowerCase();
  if (termBg === "light") return "light";
  if (termBg === "dark") return "dark";
  return "dark";
}

/** Build a full theme palette for the given scheme. */
function buildTheme(scheme) {
  return scheme === "light"
    ? {
        // ── Light theme ─────────────────────────────────────────────────────
        // Title bar
        titleBarBg: "#1565c0",
        titleBarFg: "white",
        titleBrandFg: "white", // "♪ sample-browser-node" on blue bg — 21:1
        // Accent / brand
        accent: "#0277bd",
        accentTag: "#0277bd",
        // Path text in title bar (must read on titleBarBg)
        pathFg: "#e8f4fd", // was #37474f — now ~4.7:1 on #1565c0
        // Borders & labels
        borderFg: "#0277bd",
        labelFg: "#0277bd",
        // File list items
        itemFg: "#212121",
        selectedBg: "#bbdefb",
        selectedFg: "#0d47a1",
        // Directory entries
        dirFg: "yellow",
        // Extension suffix in file list
        extFg: "#546e7a",
        // Format badge in file list
        badgeFg: "#607d8b",
        // Separator lines
        separatorFg: "#bdbdbd",
        // Scrollbar
        scrollbarFg: "#0277bd",
        // Preview panel content
        previewFg: "#424242",
        previewMutedFg: "#78909c",
        // Metadata labels / values
        metaKeyFg: "#78909c",
        metaValFg: "#212121",
        metaDateFg: "#546e7a",
        // Status: playing / stopped / ready
        playingFg: "green",
        stoppedFg: "#bbdefb", // was #607d8b — now ~3.7:1 on #1565c0
        readyFg: "#546e7a",
        // Help bar
        helpBarBg: "#f5f5f5",
        helpBarFg: "#616161",
        helpBarBorderFg: "#bdbdbd",
        helpKeyFg: "#546e7a",
        helpMutedFg: "#9e9e9e",
        // Auto-play indicator
        autoOnFg: "green",
        autoOffFg: "#9e9e9e",
        // Nothing-selected / empty state
        emptyFg: "#9e9e9e",
        nothingFg: "#9e9e9e",
        // Hint text in preview
        hintFg: "#9e9e9e",
        hintonFg: "#78909c",
      }
    : {
        // ── Dark theme ──────────────────────────────────────────────────────
        titleBarBg: "#0d47a1",
        titleBarFg: "white",
        titleBrandFg: "#29b6f6", // "♪ sample-browser-node" on blue bg — ~4.8:1
        accent: "#29b6f6",
        accentTag: "#29b6f6",
        pathFg: "#90caf9", // was #5c7a8a — now ~5.6:1 on #0d47a1
        borderFg: "#29b6f6",
        labelFg: "#29b6f6",
        itemFg: "#eeeeee",
        selectedBg: "#1565c0",
        selectedFg: "white",
        dirFg: "yellow",
        extFg: "#4a4a4a",
        badgeFg: "#2e3a3f",
        separatorFg: "#2a2a2a",
        scrollbarFg: "#29b6f6",
        previewFg: "#cccccc",
        previewMutedFg: "#555555",
        metaKeyFg: "#666666",
        metaValFg: "white",
        metaDateFg: "#999999",
        playingFg: "green",
        stoppedFg: "#90a4ae", // was #3a3a4a — now ~3.8:1 on #0d47a1
        readyFg: "#383838",
        helpBarBg: "#080808",
        helpBarFg: "#555555",
        helpBarBorderFg: "#2a2a2a",
        helpKeyFg: "#666666",
        helpMutedFg: "#555555",
        autoOnFg: "green",
        autoOffFg: "#383838",
        emptyFg: "#444444",
        nothingFg: "#333333",
        hintFg: "#29b6f6",
        hintonFg: "#555555",
      };
}

let currentScheme = detectColorScheme();
let THEME = buildTheme(currentScheme);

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
    title: "sample-browser-node",
    fullUnicode: true,
    forceUnicode: true,
    dockBorders: true,
  });

  // ── Widgets ───────────────────────────────────────────────────────────────

  /** Sync widget .style objects to the current THEME (called after a theme swap). */
  function applyThemeToWidgets() {
    titleBar.style.bg = THEME.titleBarBg;
    titleBar.style.fg = THEME.titleBarFg;
    fileList.style.border.fg = THEME.borderFg;
    fileList.style.label.fg = THEME.labelFg;
    fileList.style.selected.bg = THEME.selectedBg;
    fileList.style.selected.fg = THEME.selectedFg;
    fileList.style.item.fg = THEME.itemFg;
    fileList.style.scrollbar.fg = THEME.scrollbarFg;
    previewBox.style.border.fg = THEME.borderFg;
    previewBox.style.label.fg = THEME.labelFg;
    previewBox.style.fg = THEME.previewFg;
    helpBar.style.border.fg = THEME.helpBarBorderFg;
    helpBar.style.bg = THEME.helpBarBg;
    helpBar.style.fg = THEME.helpBarFg;
  }

  // Top title / now-playing bar
  const titleBar = blessed.box({
    parent: screen,
    top: 0,
    left: 0,
    width: "100%",
    height: 1,
    tags: true,
    style: { bg: THEME.titleBarBg, fg: THEME.titleBarFg },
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
      border: { fg: THEME.borderFg },
      label: { fg: THEME.labelFg, bold: true },
      selected: { bg: THEME.selectedBg, fg: THEME.selectedFg, bold: true },
      item: { fg: THEME.itemFg },
    },
    scrollbar: {
      ch: "│",
      style: { fg: THEME.scrollbarFg },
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
      border: { fg: THEME.borderFg },
      label: { fg: THEME.labelFg, bold: true },
      fg: THEME.previewFg,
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
      border: { fg: THEME.helpBarBorderFg },
      bg: THEME.helpBarBg,
      fg: THEME.helpBarFg,
    },
  });

  // ── Render functions ──────────────────────────────────────────────────────

  function renderTitleBar() {
    const shortPath = state.path.replace(homedir(), "~");
    const playStatus = player.isPlaying
      ? `  {${THEME.playingFg}-fg}{bold}\u25b6  ${basename(player.current)}{/bold}{/${THEME.playingFg}-fg}`
      : `  {${THEME.stoppedFg}-fg}\u25a0  stopped{/${THEME.stoppedFg}-fg}`;

    titleBar.setContent(
      ` {bold}{${THEME.titleBrandFg}-fg}\u266a sample-browser-node{/${THEME.titleBrandFg}-fg}{/bold}  {${THEME.pathFg}-fg}${shortPath}{/${THEME.pathFg}-fg}${playStatus}`,
    );
  }

  function renderFileList() {
    const rows = state.items.map((item) => {
      if (item.isDir) {
        return `{${THEME.dirFg}-fg}▸ {bold}${item.name}/{/bold}{/${THEME.dirFg}-fg}`;
      }

      const ext = extname(item.name).toLowerCase();
      const isNowPlaying = player.isPlaying && player.current === item.path;
      const color = isNowPlaying
        ? THEME.playingFg
        : (FORMAT_COLOR[ext] ?? "white");
      const label = FORMAT_LABEL[ext] ?? ext.toUpperCase().replace(".", "");
      const playIcon = isNowPlaying
        ? `{${THEME.playingFg}-fg}▶{/${THEME.playingFg}-fg} `
        : "  ";
      const nameOnly = item.name.slice(0, item.name.length - ext.length);

      return (
        `${playIcon}{${color}-fg}${nameOnly}{/${color}-fg}` +
        `{${THEME.extFg}-fg}${ext}{/${THEME.extFg}-fg}  {${THEME.badgeFg}-fg}${label}{/${THEME.badgeFg}-fg}`
      );
    });

    fileList.setItems(
      rows.length
        ? rows
        : [
            `{${THEME.emptyFg}-fg}  (no audio files in this folder){/${THEME.emptyFg}-fg}`,
          ],
    );
    fileList.select(state.cursor);

    const dirLabel = basename(state.path) || state.path;
    const count = state.items.length
      ? ` {${THEME.accentTag}-fg}{bold}${dirLabel}{/bold}{/${THEME.accentTag}-fg} {${THEME.badgeFg}-fg}${state.items.length} items{/${THEME.badgeFg}-fg} `
      : ` {${THEME.accentTag}-fg}{bold}${dirLabel}{/bold}{/${THEME.accentTag}-fg} `;
    fileList.setLabel(count);
  }

  async function renderPreview() {
    const item = state.items[state.cursor];

    if (!item) {
      previewBox.setContent(
        `\n{${THEME.nothingFg}-fg}  Nothing selected{/${THEME.nothingFg}-fg}`,
      );
      return;
    }

    const lines = [""];

    if (item.isDir) {
      lines.push(
        ` {${THEME.dirFg}-fg}{bold}▸  Folder{/bold}{/${THEME.dirFg}-fg}`,
      );
      lines.push("");
      lines.push(` {bold}{white-fg}${item.name}{/white-fg}{/bold}`);
      lines.push("");
      lines.push(
        ` {${THEME.separatorFg}-fg}──────────────────{/${THEME.separatorFg}-fg}`,
      );
      lines.push("");
      lines.push(` {${THEME.hintFg}-fg}→  Enter to open{/${THEME.hintFg}-fg}`);
    } else {
      const ext = extname(item.name).toLowerCase();
      const color = FORMAT_COLOR[ext] ?? "white";
      const label = FORMAT_LABEL[ext] ?? ext.replace(".", "").toUpperCase();
      const nameOnly = item.name.slice(0, item.name.length - ext.length);
      const isNowPlaying = player.isPlaying && player.current === item.path;

      lines.push(` {${color}-fg}{bold}♪  ${label}{/bold}{/${color}-fg}`);
      lines.push("");
      lines.push(` {bold}{white-fg}${nameOnly}{/white-fg}{/bold}`);
      lines.push(` {${THEME.extFg}-fg}${ext}{/${THEME.extFg}-fg}`);
      lines.push("");
      lines.push(
        ` {${THEME.separatorFg}-fg}──────────────────{/${THEME.separatorFg}-fg}`,
      );
      lines.push("");

      try {
        const s = await stat(item.path);
        lines.push(
          ` {${THEME.metaKeyFg}-fg}Size  {/${THEME.metaKeyFg}-fg}{${THEME.metaValFg}-fg}${formatBytes(s.size)}{/${THEME.metaValFg}-fg}`,
        );
        lines.push(
          ` {${THEME.metaKeyFg}-fg}Date  {/${THEME.metaKeyFg}-fg}{${THEME.metaDateFg}-fg}${formatDate(s.mtime)}{/${THEME.metaDateFg}-fg}`,
        );
      } catch {
        /* ignore stat errors */
      }

      lines.push("");
      lines.push(
        ` {${THEME.separatorFg}-fg}──────────────────{/${THEME.separatorFg}-fg}`,
      );
      lines.push("");

      if (isNowPlaying) {
        lines.push(
          ` {${THEME.playingFg}-fg}{bold}▶  Playing…{/bold}{/${THEME.playingFg}-fg}`,
        );
        lines.push("");
        lines.push(` {${THEME.hintonFg}-fg}S  ·  stop{/${THEME.hintonFg}-fg}`);
      } else {
        lines.push(` {${THEME.readyFg}-fg}■  Ready{/${THEME.readyFg}-fg}`);
        lines.push("");
        lines.push(
          ` {${THEME.hintFg}-fg}Space / Enter  ·  play{/${THEME.hintFg}-fg}`,
        );
      }

      lines.push("");
      lines.push(
        ` {${THEME.separatorFg}-fg}──────────────────{/${THEME.separatorFg}-fg}`,
      );
      lines.push("");
      lines.push(
        state.autoPlay
          ? ` {${THEME.autoOnFg}-fg}◉  auto-play{/${THEME.autoOnFg}-fg}`
          : ` {${THEME.autoOffFg}-fg}○  auto-play{/${THEME.autoOffFg}-fg}`,
      );
      lines.push(` {${THEME.hintFg}-fg}A  ·  toggle{/${THEME.hintFg}-fg}`);
    }

    previewBox.setContent(lines.join("\n"));
  }

  function renderHelpBar() {
    const autoLabel = state.autoPlay
      ? `{${THEME.autoOnFg}-fg}◉{/${THEME.autoOnFg}-fg}{${THEME.helpKeyFg}-fg} auto{/${THEME.helpKeyFg}-fg}`
      : `{${THEME.autoOffFg}-fg}○ auto{/${THEME.autoOffFg}-fg}`;

    const parts = [
      `{${THEME.helpKeyFg}-fg}↑↓ / jk{/${THEME.helpKeyFg}-fg}`,
      `{${THEME.helpKeyFg}-fg}→↵ open·play{/${THEME.helpKeyFg}-fg}`,
      `{${THEME.helpKeyFg}-fg}← esc back{/${THEME.helpKeyFg}-fg}`,
      `{${THEME.helpKeyFg}-fg}Space play{/${THEME.helpKeyFg}-fg}`,
      autoLabel,
      `{${THEME.helpMutedFg}-fg}S stop{/${THEME.helpMutedFg}-fg}`,
      `{${THEME.helpMutedFg}-fg}R reload{/${THEME.helpMutedFg}-fg}`,
      `{${THEME.helpMutedFg}-fg}~ home{/${THEME.helpMutedFg}-fg}`,
      `{${THEME.helpMutedFg}-fg}PgUp/Dn ×10{/${THEME.helpMutedFg}-fg}`,
      `{${THEME.helpMutedFg}-fg}O finder{/${THEME.helpMutedFg}-fg}`,
      `{${THEME.helpMutedFg}-fg}Q quit{/${THEME.helpMutedFg}-fg}`,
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
    if (schemeTimer) clearTimeout(schemeTimer);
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

  // ── Dark-mode polling (macOS only) ──────────────────────────────────────

  let schemeTimer = null;
  async function pollScheme() {
    const detected = await queryMacOSScheme();
    if (detected !== currentScheme) {
      currentScheme = detected;
      THEME = buildTheme(currentScheme);
      applyThemeToWidgets();
      await render();
    }
    schemeTimer = setTimeout(pollScheme, 2000);
  }
  if (process.platform === "darwin") schemeTimer = setTimeout(pollScheme, 2000);

  // ── Bootstrap ─────────────────────────────────────────────────────────────

  await enterDirectory(startPath);
  fileList.focus();
  playCurrentIfAudio(); // auto-play first item if it's an audio file
}

run().catch((err) => {
  process.stderr.write(`Fatal: ${err.message}\n`);
  process.exit(1);
});
