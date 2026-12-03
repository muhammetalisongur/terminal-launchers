# Testing

## Automated checks (every platform in CI)

`npm run typecheck`, `npm run lint` and `npm test` run on Ubuntu, Windows and macOS in GitHub Actions.

The unit suites in `test/` load the compiled extension with a fake `vscode` module. They cover:

- profile validation, version 0 migration, duplicates, unknown fields and import size limits (`model.test.cjs`);
- rejection of VS Code `${…}` substitutions in executable paths, arguments and directories (`model.test.cjs`, `launch.test.cjs`);
- user/workspace precedence and Restricted Mode, which ignores workspace profiles (`model.test.cjs`, `manage.test.cjs`);
- working-directory resolution, multi-root selection, remote URIs, host path syntax for Windows, macOS and Linux, and PATH probing (`launch.test.cjs`);
- terminal ownership, reuse, disposal and layout orchestration with its click guard (`launch.test.cjs`);
- activation without launches, confirmation of changed presets, and stale picker selections (`entry.test.cjs`);
- manager edits, import preview and preservation of unrelated settings (`manage.test.cjs`).

No test starts Claude or Codex, contacts a network service or runs a user-defined command.

## Real VS Code smoke checks (Windows, local)

`npm run smoke` packages the VSIX, installs it into a throwaway profile under the system temp folder and runs `integration/suite.cjs` inside VS Code. Your normal profile and extensions are not touched. The default shell in that profile is `cmd.exe /d /q`. The only commands it runs are `exit 7` and `exit 5`.

It verifies these behaviours in the real workbench:

- activation and settings changes open no terminal;
- launching from Welcome opens the terminal in group 2 and keeps Welcome in group 1;
- launching from a source file reuses the existing adjacent group instead of creating another;
- current-group and panel placement;
- reuse focuses the owned terminal, not an unrelated terminal with the same name, and a disposed terminal is replaced;
- executable mode and shell mode commands run from the picker and report their exit codes;
- a missing custom directory stops the launch before a terminal is created;
- a layout opens members in order, focuses the chosen member and a repeated request adds no duplicate set;
- an image embedded in settings is written to extension storage and used as the terminal tab icon;
- with `-Restricted`, the extension is disabled and no command or terminal is available.

## Not verified on real hosts

- macOS and Linux workbench behaviour: covered by CI unit tests and source review only.
- Remote SSH, WSL and Dev Containers: URI handling is unit-tested with `vscode-remote` fixtures; no remote session was run.
- VS Code for the Web: unsupported. The extension has no browser entry point.
- Screen reader output: the UI uses native Quick Picks and input boxes; it was not tested with a screen reader.

## Package contents

`npm run package:check` reads the built VSIX and fails unless it contains exactly the compiled `out/*.js`, the icon, README, CHANGELOG, LICENSE and the manifest. CI runs it on every platform.

## Screenshots

`pwsh scripts/smoke.ps1 -Vsix terminal-launchers.vsix -Screenshots media/screenshots` drives the same isolated workbench into four states and captures the window. The README screenshots come from this run; they are not mock-ups.
