# sample-browser-node

`sample-browser-node` is a terminal-based file browser for previewing audio sample libraries.

It displays folders and supported audio files in a two-panel interface, shows file details, and previews audio using a native or fallback audio player.

<img width="1873" height="1053" alt="Screenshot 2026-12-12 at 3 35 18 pm" src="https://github.com/user-attachments/assets/5dfa17fe-1d42-4560-8acb-b6f024112746" />

## Requirements

- Node.js 22 or newer
- One of the supported playback tools:
  - macOS: `afplay` (included with macOS)
  - Linux: `mpg123`, `ogg123`, or `aplay`, with `ffplay` as a fallback
  - Other platforms: `ffplay`

Install the FFmpeg tools if `ffplay` is required.

## Installation

Clone or download the project, then install its dependencies:

```bash
npm install
```

## Running locally

From the project directory:

```bash
npm start
```

To start in a specific directory:

```bash
npm start -- /path/to/samples
```

You can also start the application directly:

```bash
node src/app.js /path/to/samples
```

If no directory is provided, `sample-browser-node` starts in the current working directory. If the requested path is invalid or is a file, it falls back to the home directory or the file's parent directory, respectively.

## Install globally

The package provides a global `sp` command.

From the project directory, create a local global link:

```bash
npm link
```

Then run it from any terminal:

```bash
sp
sp /path/to/samples
```

Alternatively, install the project as a global package:

```bash
npm install --global .
```

To remove a global link:

```bash
npm unlink --global sample-browser-node
```

## Supported audio formats

WAV, MP3, AIFF/AIF, FLAC, OGG, M4A, AAC, OPUS, WMA, WV, APE, and CAF.

Hidden files and directories (names beginning with `.`) and non-audio files are omitted from the browser.

## Controls

| Key | Action |
| --- | --- |
| `↑` / `k` | Move up |
| `↓` / `j` | Move down |
| `PgUp` / `PgDn` | Move by 10 items |
| `Home` / `End` | Jump to the first or last item |
| `→` / `l` / `Enter` | Open a folder or play an audio file |
| `←` / `h` / `Esc` | Go to the parent folder |
| `Space` | Play the selected audio file |
| `S` | Stop playback |
| `A` | Toggle auto-play |
| `R` | Reload the current folder |
| `~` | Go to the home directory |
| `O` | Reveal the selected item in macOS Finder |
| `Q` / `Ctrl-C` | Quit |

## Documentation

See the [User Manual](docs/USER_MANUAL.md) for navigation, playback, audio-format, and troubleshooting details.
