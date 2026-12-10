# graphview

graphview adds GraphView, a board view of your coding-agent sessions, to the web frontend of the T3 Code desktop app. You build it on your own machine from the official T3 Code source and load the result as a custom frontend.

**graphview is an unofficial add-on built on the T3 Code source code. It is not affiliated with, endorsed by, or maintained by T3 Tools, Inc.**

<p align="center">
  <img src="docs/hero.webp" width="100%" alt="Animation of the GraphView board: a message travels along a link to the hub, a topic stack fans out under the pointer, and a session window slides out of its card and back">
</p>

This repository contains only graphview's own files: the files GraphView adds (`overlay/`), one patch for the T3 Code files it changes (`patches/`), and a build script. The script downloads T3 Code from [its official repository](https://github.com/pingdotgg/t3code) at the matching release tag and builds the frontend locally.

## Features

### Topic stacks

Each session gets a topic, shown as a coloured tab on its card. Sessions that share a topic collapse into a stack that shows the front card and up to three strips behind it; hover a stack to fan it out. A new session first gets a topic from the words in its title. If the topic model is on, the text-generation model of a connected environment then places it in an existing topic or names a new one.

<p align="center"><img src="docs/stack.webp" width="720" alt="Animation of a three-session stack fanning out into a column under the pointer and collapsing again"></p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/stack-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/stack-light.png">
  <img src="docs/stack-light.png" width="100%" alt="A three-session Shaders stack fanned out into a column, with the pointer on one of its sessions">
</picture>

### Hubs and the orbit layout

A session linked to sessions in two or more topics other than its own is a hub, and it stands on its own instead of in a stack. In the default Orbit layout, a hub's linked sessions sit round it with every spoke kept clear of the cards. With one hub of up to twelve linked sessions, the spacing is relaxed so that the orbit is as tight as the cards allow. Larger orbits, and boards with more than one hub, use rings. Labs also offers Lattice (aligned rows and columns round each hub) and Grid (the board's slots near the hub).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/board-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/board-light.png">
  <img src="docs/board-light.png" width="100%" alt="A hub session at the centre of ten linked sessions, each card with a coloured topic tab, and the board legend open on the left">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/large-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/large-light.png">
  <img src="docs/large-light.png" width="100%" alt="A hub with thirty linked sessions in fourteen topic stacks, arranged in a ring and fitted to the window">
</picture>

### Links and message activity

Lines join sessions that delegated to, forked from or messaged each other. In the Quiet style, the lines are thin, in their topics' colours, and brighten while a message crosses them or while one of their cards has focus. Hover a hub to light all of its links. Press `L` to show links always, only on activity or focus, or never.

<p align="center"><img src="docs/messages.webp" width="720" alt="Animation of dots travelling along the link from the hub to a session, the line brightening and then settling"></p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/links-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/links-light.png">
  <img src="docs/links-light.png" width="100%" alt="The hub hovered with its links lit, and a message travelling to the hub along one link">
</picture>

### Session windows

Click a card to open its session in a floating window that slides out of the card. You can move it, resize it, fill the board with it (`F`) or put it back into its card (`Q`). Ctrl-click or Cmd-click opens the session in the full chat view.

Escape in a window puts it back into its card and gives the keyboard to the window you used before it: the one you last clicked, dragged, resized or typed in. Press Escape again to close that one, and so on. When the last window closes, the keyboard goes to its card on the board.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/window-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/window-light.png">
  <img src="docs/window-light.png" width="100%" alt="A session window open beside its card, showing a short thread: an instruction, a reply with a code block, a command and the composer">
</picture>

### Attention cues

A session that waits for your input, an approval or a request gets a thicker border, a glow and a "Needs input" badge, and a ring pings round its card when the wait starts. The header counts these sessions and the legend lists them under "Needs you". `N` and `Shift+N` step through them, and a chip on the edge of the board points to each one that is out of view. An optional chime plays when a session starts to wait; it is silent while the app's own notification sound is on.

<p align="center"><img src="docs/attention.webp" width="720" alt="Animation of a session switching to needs-input: its card glows, a ring pings round it and the header count appears"></p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/attention-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/attention-light.png">
  <img src="docs/attention-light.png" width="100%" alt="Two sessions waiting, one for input and one for an approval, with the header count and the legend's Needs you list">
</picture>

### Semantic zoom

As you zoom out, cards turn into chips that show each session's title, and then into one label per topic and per session without a topic, so a large board stays readable. Zooming back in goes through the same steps in reverse. Press `Alt+F` to show or hide the labels.

<p align="center"><img src="docs/zoom.webp" width="720" alt="Animation of the board zooming out from full cards to title chips and then to topic labels, and zooming back in through chips to cards"></p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/labels-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/labels-light.png">
  <img src="docs/labels-light.png" width="100%" alt="A thirty-session board zoomed far out, with one coloured label per topic round the hub">
</picture>

### Search

Press `/` or `Ctrl+F` (`Cmd+F` on macOS) to search the board by title, project and host. Cards that do not match are dimmed.

### Undo

Board edits can be undone with `Ctrl+Z` and redone with `Ctrl+Shift+Z`: topics, group membership, pins and layout. Undo never changes a session itself.

### Placed and pinned cards

A card you drag is placed: it stays where you put it until the next Tidy. A held card, stack or selection stays under the pointer at any zoom, and the board does not rearrange itself until you let go. Press `P` to pin a card, and Tidy (`T`) leaves it where it is. `Shift+T` unpins every card and tidies the whole board.

### Settings

Settings → Labs, in the Beta section, holds the GraphView options: what the scroll wheel does (Auto, Zoom or Pan), the link style (Classic or Quiet), the hub layout (Orbit, Lattice or Grid), automatic topic grouping, and the chime and its volume.

## Compatibility

| graphview builds against T3 Code | Use with the T3 Code desktop app |
| -------------------------------- | -------------------------------- |
| `v0.1.16-nightly.20261208.5927`  | `0.1.16-nightly.20261208.5927`   |

- The build must match the version of the T3 Code desktop app you have installed. The desktop app supplies the bridge and the local server, and a frontend from another version can call features that they do not have. Check **About T3 Code** for your version.
- `build.sh` downloads exactly the T3 Code tag in the table and checks its commit. If the patch does not apply to the source it has, the script stops with the message that the GraphView patch does not apply and that this version matches only the tag above. A newer T3 Code needs a newer graphview.
- GraphView works against a stock T3 Code server. It needs no server changes.
- It has been run only in the Linux desktop app. It is untested on macOS and Windows.

## Install

### Why a build script and not a download

T3 Code has no plug-in interface for views. Its custom-frontend option replaces the entire web interface, so a frontend with GraphView is a complete build of T3 Code's web app with the view added. T3 Code's [trademark policy](https://github.com/pingdotgg/t3code/blob/main/TRADEMARK.md) asks that custom builds carrying its branding are not redistributed as such. This repository therefore ships only its own code, and you build the frontend yourself from the official T3 Code source.

### Prerequisites

- Git.
- [Vite+](https://viteplus.dev/guide/) (the `vp` command), which T3 Code uses to install its dependencies and build, and which also provides the Node.js version that T3 Code pins. Install it as T3 Code's [development guide](https://github.com/pingdotgg/t3code/blob/v0.1.16-nightly.20261208.5927/docs/operations/00_development.md) describes. `build.sh` checks for both and prints these instructions if one is missing.
- About 5 GB of free disk space and a network connection for the first build.

### Build

```sh
git clone https://github.com/HonorCodes/graphview.git
cd graphview
./build.sh
```

`build.sh` does the following:

1. Downloads T3 Code at tag `v0.1.16-nightly.20261208.5927` from `https://github.com/pingdotgg/t3code` into `work/t3code` and checks that the checked-out commit is the tag's commit.
2. Copies `overlay/` into it and applies the patch in `patches/`.
3. Runs `vp i` in the T3 Code root and `vp build` in `apps/web`, as T3 Code's own guides describe.
4. Copies the result to `dist/graphview-frontend/`, with `index.html` at its top level.

Running it again reuses the download and the installed dependencies. Options:

- `--clean` deletes `work/` and `dist/` and starts over.
- `--t3code <path>` takes T3 Code from an existing clean checkout of the tag instead of downloading it. The checkout itself is not changed.

`work/` and `dist/` are not tracked by git.

### Load it in T3 Code

1. Open the T3 Code desktop app.
2. Choose **View → Use Custom Frontend…**.
3. Select the `dist/graphview-frontend` folder and choose **Trust and Use**.

On Linux the menu bar is hidden. Instead, quit T3 Code and add this key to `desktop-settings.json` in the T3 Code user-data folder (`~/.t3/userdata/` by default), with the absolute path of the folder:

```json
"customFrontend": { "directory": "/absolute/path/to/graphview/dist/graphview-frontend" }
```

`build.sh` prints the exact line for your folder when it finishes.

To go back to the stock interface, choose **View → Restore Bundled Frontend**, or quit the app and remove the `customFrontend` key.

> **Only load code you trust.** As the [T3 Code custom-frontend guide](https://github.com/pingdotgg/t3code/blob/main/docs/user/custom-frontends.md) says, a custom frontend runs with the desktop app's full permissions. It can read your conversations, access connected environments and run commands. Read the source in `overlay/` and `patches/` before you build it. Building it yourself from the official source, as this repository has you do, means you run only code you can inspect.

## Using GraphView

Open the view with the Graph toggle in the sidebar, with **Open graph view** in the command palette, or with `Ctrl+G` from anywhere in the app. You can also bind a key to **Graph View: Open** in Settings → Keybindings. Press `?` on the board for the full list of controls.

| Keys                      | Action                                                              |
| ------------------------- | ------------------------------------------------------------------- |
| `W` `A` `S` `D`, arrows   | Pan; hold Shift to pan faster                                       |
| `Space`                   | Tap to fit all sessions; hold and drag to pan                       |
| `Tab` / `Shift+Tab`       | Select the next session outward from the centre / back              |
| `E` or `Enter`            | Open the selected session's window                                  |
| `Ctrl+Enter`              | Open the selected session in the full view                          |
| `Q` / `F`                 | Put the front window back into its card / fill the board or restore |
| `R`                       | Rename the selected session or topic                                |
| `N` / `Shift+N`           | Next / previous session that needs you                              |
| `Z`                       | Zoom to the selection                                               |
| `+` / `-` / `Ctrl+0`      | Zoom in / out / reset to 100%                                       |
| `T` / `Shift+T`           | Tidy, keeping pinned cards / unpin and tidy everything              |
| `P`                       | Pin or unpin the selection                                          |
| `/` or `Ctrl+F`           | Search the board                                                    |
| `Alt+F`                   | Show or hide topic labels                                           |
| `Ctrl+Z` / `Ctrl+Shift+Z` | Undo / redo a board edit                                            |
| `G` / `U`                 | Group / ungroup the selection (`Ctrl+Shift+G` also ungroups)        |
| `Ctrl+G`                  | Go to the chat view and back (see below)                            |
| `Ctrl+A` / `Escape`       | Select every card / clear the selection                             |
| `Alt` + arrows            | Move the selection; hold Shift to move further                      |
| `V` / `H`                 | Pointer tool (drag selects) / hand tool (drag pans)                 |
| `M`                       | Keep the board overview shown, or only when nothing is in view      |
| `L`                       | Show links always, only on activity or focus, or never              |
| `?`                       | Show all controls                                                   |

On macOS, use Cmd in place of Ctrl and Option in place of Alt.

`Ctrl+G` also works in a session window's composer. On the board, it opens the chat view of the session that has the keyboard (a window or a card), or else of the window you used last. With no window open and no card focused, it goes back to the chat view you came from. In the chat view, it returns to the board with the camera and the windows where you left them. A focused terminal keeps `Ctrl+G`, and so does a key you bind to `Ctrl+G` in Settings → Keybindings.

Mouse and trackpad:

- Click a card to open its window; Ctrl-click or Cmd-click opens the full view; Shift-click adds the card to the selection.
- Drag a card onto another card or a stack to group them. Drag a stack by its name or its front card to move the whole stack. Double-click a stack's name to rename the topic.
- Drag on the board to select with the pointer tool or pan with the hand tool; Space and drag pans with either.
- In the default Auto wheel mode, a mouse wheel zooms and a two-finger scroll pans. Pinch zooms.

## How it works, and its limits

- GraphView is frontend-only. It talks to a stock T3 Code server through the same client as the rest of the web app.
- Board state (topics, card positions, pins, learned links and window positions) is kept in the browser storage of the desktop app. It does not sync between machines or between installations.
- Links come from delegations and forks that the server reports, from the recent history of each session, and from messages that GraphView sees while it runs. The server returns a limited window of history per session, so older relationships can be missing.
- The stock server gives the web client no general text-generation endpoint. Topic naming therefore sends its request through the server's speech post-processing endpoint, which runs the environment's text-generation model with custom instructions. If that call fails or returns nothing usable, sessions keep the topics taken from their title words.
- The relaxed orbit spacing applies to a board with one hub of up to twelve linked sessions. Other boards use the ring layout, which is wider.
- A layout saved by a build with a different slot geometry is discarded, and the board is laid out again.

## Development

After `./build.sh`, `work/t3code` is a git checkout of the T3 Code tag with GraphView applied. `git -C work/t3code status` lists the files GraphView adds and changes. The development setup is the same as for T3 Code; see its [development guide](https://github.com/pingdotgg/t3code/blob/v0.1.16-nightly.20261208.5927/docs/operations/00_development.md).

`build.sh` resets `work/t3code` to the tag every time it runs, which discards edits made there. Copy changes back into `overlay/`, or into the patch, before you run it again.

Run GraphView's tests (unit tests, and browser tests in Playwright's headless Chromium) after a build:

```sh
./test.sh
```

If Playwright's Chromium is not installed, `test.sh` prints the command that installs it. Extra arguments are passed to `vp test run`.

For live edits, run `vp run dev:web` in `work/t3code` and paste the **Local** URL it prints into **View → Use Custom Frontend…**.

The fixture demo page runs the board with invented sessions and no server:

```sh
cd work/t3code/apps/web
vp dev --config test/graphview-demo/vite.config.ts
```

Then open `http://127.0.0.1:5199/test/graphview-demo/index.html`. Query parameters: `scenario` (`six`, `hub10`, `hub13`, `hub20`, `hub30`, `hubs2`), `variant` (`classic-grid`, `quiet-grid`, `quiet-orbit`, `quiet-lattice`) and `fresh` (start from an empty board). A control strip at the bottom sends messages, adds sessions and changes statuses. With `capture`, the strip is hidden and its actions are on `window.graphDemo` for scripted screenshots. The images in this README come from this page and show invented data.

## Licence

graphview is released under the MIT License. See [LICENSE](LICENSE).

The files in `overlay/` and `patches/` contain and modify portions of T3 Code, Copyright (c) 2026 T3 Tools Inc., used under the MIT License. [NOTICE](NOTICE) reproduces that licence.

The MIT License does not grant rights to the T3 Code name, logos or other branding, which belong to T3 Tools, Inc. graphview is unofficial and uses none of them as its own.
