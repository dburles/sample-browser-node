# sample-browser-node User Manual

## Overview

`sample-browser-node` is a terminal interface for exploring folders that contain audio samples. It separates directories and supported audio files into a navigable list and a preview panel.

The interface is designed for:

- browsing sample libraries,
- previewing individual audio files,
- checking file format, size, and modification date,
- moving quickly through folders with keyboard shortcuts.

## Starting the application

### Start from the project directory

```bash
npm start
```

This opens the current working directory.

### Open a directory

```bash
npm start -- ~/Music/Samples
```

Or:

```bash
node src/app.js ~/Music/Samples
```

The `~` shorthand is supported by the application.

### Start a globally installed command

```bash
sp
sp ~/Music/Samples
```

## Interface

### File list

The left panel contains subdirectories and supported audio files.

- Directory names are shown with a `▸` and a trailing `/`.
- Audio files are marked with their format label.
- The currently playing file is marked with `▶`.

Hidden files and directories whose names begin with `.` are not displayed. Unsupported files are also omitted.

### Preview panel

The right panel shows details for the selected item:

- for directories: the folder name and an instruction to open it;
- for audio files: format, filename, extension, size, and modification date;
- playback state and the auto-play setting.

### Title bar

The top bar shows the application name, current directory, and current playback state. On macOS, the interface automatically follows changes between macOS light and dark appearance.

### Help bar

The bottom bar summarizes the frequently used keyboard controls.

## Navigation

| Key | Action |
| --- | --- |
| `↑` or `k` | Select the previous item |
| `↓` or `j` | Select the next item |
| `PgUp` | Move up 10 items |
| `PgDn` | Move down 10 items |
| `Home` | Select the first item |
| `End` | Select the last item |
| `→`, `l`, or `Enter` | Open the selected folder or play the selected audio file |
| `←`, `h`, or `Esc` | Go to the parent folder |
| `~` | Open the home directory |
| `R` | Reload the current directory |

When navigating back to a parent directory, `sample-browser-node` tries to reselect the folder that you just left.

## Audio playback

### Play a file

Select an audio file and press:

- `Space`, or
- `Enter`, or
- `→` / `l`.

Starting another file stops the current playback.

### Stop playback

Press `S` or quit the application.

Playback is also stopped when entering or leaving a directory.

### Auto-play

Auto-play is enabled by default.

When enabled, moving the selection to a supported audio file starts that file immediately. When disabled, moving the selection only updates the preview and does not start playback.

Press `A` to toggle auto-play.

### Revealing a file

On macOS, select a file or directory and press `O` to reveal it in Finder.

## Supported audio formats

| Format | Extensions |
| --- | --- |
| WAV | `.wav`, `.wave` |
| MP3 | `.mp3` |
| AIFF | `.aiff`, `.aif` |
| FLAC | `.flac` |
| OGG | `.ogg` |
| M4A | `.m4a` |
| AAC | `.aac` |
| OPUS | `.opus` |
| WMA | `.wma` |
| WV | `.wv` |
| APE | `.ape` |
| CAF | `.caf` |

Format support also depends on the installed playback backend.

## Playback backends

### macOS

The application uses `afplay`, which is included with macOS.

### Linux

The application selects a backend based on the file extension:

- MP3: `mpg123`
- OGG: `ogg123`
- Other formats: `aplay`

If the selected backend is unavailable or fails, the application attempts to use `ffplay`.

Typical installation:

```bash
# Debian/Ubuntu
sudo apt install mpg123 vorbis-tools alsa-utils ffmpeg

# Fedora
sudo dnf install mpg123 vorbis-tools alsa-utils ffmpeg

# Arch Linux
sudo pacman -S mpg123 vorbis-tools alsa-utils ffmpeg
```

### Other platforms

The fallback player is `ffplay`. It must be installed and available on `PATH`.

## Global installation

From the project directory:

```bash
npm link
```

This makes the `sp` command available to the current Node.js installation.

Run it globally:

```bash
sp
sp /path/to/samples
```

To remove the global link:

```bash
npm unlink --global sample-browser-node
```

## Troubleshooting

### No audio files are shown

- Confirm that the files use one of the supported extensions.
- Confirm that the files are not hidden (hidden names begin with `.`).
- Press `R` to reload the directory.
- Start `sp` with the directory as an explicit argument.

### Audio does not play

- Confirm that the required backend is installed.
- On macOS, confirm that `afplay` is available.
- On Linux, install `mpg123`, `ogg123`, `aplay`, or `ffmpeg`.
- Run `ffplay -version` or `afplay` in the terminal to check whether a backend is available.
- Some audio formats require a codec supported by the selected backend.

### The interface does not render correctly

- Use a terminal with Unicode support.
- Enable a 256-color or true-color terminal mode.
- Increase the terminal window size. The interface has a left file panel and a right preview panel.

### Quitting

Press `Q` or `Ctrl-C`. Stopping through either method stops active audio playback before the application exits.
