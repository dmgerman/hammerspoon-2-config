# Hammerspoon 2 configuration

This repository is the Hammerspoon 2 configuration of one machine. It runs every day, and no
change may break it.

## Rules kept elsewhere

The general rules for Hammerspoon 2 code are kept in one place, the submodule's
`hammer2spoons/CLAUDE.md`, with two parts of it in `hammer2spoons/doc/`. Read them before writing
or reviewing code here. They hold:

- the API changes to remember, and the permissions that make an API return nothing;
- in `doc/style.md`, the naming conventions, including the one exception for `_<name>`, and the
  writing rules for comments, readmes and issue drafts;
- in `doc/publishing.md`, how Spoons are published and released, including `minimumHSVersion`;
- the rules on memory, on cost at realistic size, and on workarounds and upstream issues,
  including the AI disclosure that ends every issue draft;
- the rule for keeping this configuration working, with the `use.status()` check.

This file holds only what is particular to this configuration.

## Layout

| Path                 | Holds                                                                    |
|----------------------|--------------------------------------------------------------------------|
| `init.js`            | The configuration. It loads every Spoon and defines the user's commands and keys. |
| `menus.js`           | The menu definitions, displayed by `hs_menu-gt` on screen and by `hs_streamdeckMenus-gt` on the Stream Deck. |
| `dmg-libs/`          | Code of this configuration that is not a Spoon, such as `voice-commands.js`. |
| `hammer2spoons/`     | The submodule holding the published Spoons, `github.com/dmgerman/hammer2spoons`. |
| `dmgSpoons/`         | The private Spoons, which name this machine's devices, accounts and files. |
| `Spoons/`            | What Hammerspoon 2 loads: a symbolic link for each published or private Spoon, and the Spoons not yet moved. |
| `icons/`             | The icons the menus use.                                                 |
| `albums.txt`         | The album list of `hs_appleMusic-gt`.                                    |
| `doc/memory-management.md` | How to avoid, find and fix memory leaks in the Spoons, including allocation tracing. Read it before investigating memory, and update it when a leak is found, fixed or re-measured. |
| `features-missing.org` | What Hammerspoon 1 had that Hammerspoon 2 does not.                    |
| `ai/`                | Drafts and working notes, not committed: upstream issue drafts, measurements, and the issues already filed under `ai/resolved/`. |
| `logs/`, `clipboard/` | Files written while the configuration runs, not committed.              |

## How a Spoon is loaded

Hammerspoon 2 loads Spoons only from `Spoons/`. A Spoon lives in one of two directories, and
which one records who it is for:

1. `hammer2spoons/Spoons/<name>.spoon2/` holds the published Spoons, written to be useful to
   anyone.
2. `dmgSpoons/<name>/` holds the private Spoons.

Each is reached through a symbolic link of its name in `Spoons/`, such as
`Spoons/hs_window-gt -> ../hammer2spoons/Spoons/hs_window-gt.spoon2`. A Spoon that has not yet
moved to either is still a directory in `Spoons/`.

A Spoon from someone else's repository, such as `Presentify` from `blagerweij/Spoons2`, is
handled differently. Every Spoon taken from `blagerweij/Spoons2`, and from any other outside
repository, follows the same four rules:

1. Its code is read in full before it is installed, at one commit, looking for anything
   suspicious: network, shell, file or clipboard access, and keys or mouse events it takes.
2. `init.js` loads it with `externalSpoonUse(name, source, commit, spec)`, pinned to that
   commit. This installs it on a machine where it is missing, so it does not need to be
   committed.
3. Its directory in `Spoons/` is listed in `Spoons/.gitignore`, and is never committed.
4. Its default hotkeys are not used. Its functions are reached through commands defined here,
   bound to keys only when the user asks.

`init.js` loads `hs_interactive-gt` first, with `hs.spoons.load()`, because that Spoon provides
`use()`. Every other Spoon is loaded with one `interactive.use()` call, which applies its
settings, defines its commands and binds its keys. A Spoon is loaded after the Spoons it
requires. The commands defined here are the user's own, and are kept even where a Spoon also
provides a menu.

## Tools

- `hs2` (`~/bin/osx/hs2`) sends JavaScript to the running Hammerspoon 2 through `hs.ipc`, which
  `init.js` starts. Each line of its input is a separate statement, so a script is sent on one
  line with explicit semicolons.
- The check after a change, as `hammer2spoons/CLAUDE.md` describes:

  ```sh
  printf '%s\n' 'JSON.stringify(hs.spoons["hs_interactive-gt"].use.status().map(r => [r.name, r.state, r.error]))' | hs2 --no-prompt
  ```

## Commits

The submodule pointer, `hammer2spoons`, changes with every commit in that repository. It is
committed here when the configuration has been checked with the new commit.
