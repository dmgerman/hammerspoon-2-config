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
| `doc/memory-management.md` | How to avoid, find and fix memory leaks in the Spoons, including allocation tracing. Read it before investigating memory, and update it when a leak is found, fixed or re-measured. |
| `features-missing.org` | What Hammerspoon 1 had that Hammerspoon 2 does not.                    |
| `ai/`                | Drafts and working notes, not committed: upstream issue drafts, measurements, and the issues already filed under `ai/resolved/`. |
| `~/sync/roam/hs2/`   | Outside this repository: `albums.txt` for `hs_appleMusic-gt` and `atelier.json` for `hs_atelier-gt`, shared between computers. |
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

<!-- BEGIN BEADS INTEGRATION v:1 profile:minimal hash:cdcea925 -->
## Beads Issue Tracker

This project uses **bd (beads)** for issue tracking. Run `bd prime` to see full workflow context and commands.

### Quick Reference

```bash
bd ready              # Find available work
bd show <id>          # View issue details
bd update <id> --claim  # Claim work
bd close <id>         # Complete work
```

### Rules

- Use `bd` for ALL task tracking — do NOT use TodoWrite, TaskCreate, or markdown TODO lists
- Run `bd prime` for detailed command reference and session close protocol
- Use `bd remember` for durable project facts — not per-tool memory files, which fragment across accounts; keep per-operator preferences in your harness's own memory

**Architecture in one line:** issues live in a local Dolt DB; sync uses `refs/dolt/data` on your git remote; `.beads/issues.jsonl` is a passive export. See https://github.com/gastownhall/beads/blob/main/docs/core-concepts/sync-concepts.md for details and anti-patterns.

## Agent Context Profiles

The managed Beads block is task-tracking guidance, not permission to override repository, user, or orchestrator instructions.

- **Conservative (default)**: Use `bd` for task tracking. Do not run git commits, git pushes, or Dolt remote sync unless explicitly asked. At handoff, report changed files, validation, and suggested next commands.
- **Minimal**: Keep tool instruction files as pointers to `bd prime`; use the same conservative git policy unless active instructions say otherwise.
- **Team-maintainer**: Only when the repository explicitly opts in, agents may close beads, run quality gates, commit, and push as part of session close. A current "do not commit" or "do not push" instruction still wins.

## Session Completion

This protocol applies when ending a Beads implementation workflow. It is subordinate to explicit user, repository, and orchestrator instructions.

1. **File issues for remaining work** - Create beads for anything that needs follow-up
2. **Run quality gates** (if code changed) - Tests, linters, builds
3. **Update issue status** - Close finished work, update in-progress items
4. **Handle git/sync by active profile**:
   ```bash
   # Conservative/minimal/default: report status and proposed commands; wait for approval.
   git status

   # Team-maintainer opt-in only, unless current instructions forbid it:
   git pull --rebase
   git push
   git status
   ```
5. **Hand off** - Summarize changes, validation, issue status, and any blocked sync/commit/push step

**Critical rules:**
- Explicit user or orchestrator instructions override this Beads block.
- Do not commit or push without clear authority from the active profile or the current user request.
- If a required sync or push is blocked, stop and report the exact command and error.
<!-- END BEADS INTEGRATION -->
