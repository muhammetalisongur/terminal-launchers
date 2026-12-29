# Changelog

All notable changes are listed here. The project follows [Semantic Versioning](https://semver.org/).

## 1.0.1 — 2026-12-29

- The README opens with an animation of the toolbar buttons and the launcher list.
- A sponsor link on the extension page.

## 1.0.0 — 2026-12-03

First release.

- Toolbar buttons with bundled logos for AI assistant CLIs (Claude, Codex, Gemini, Copilot, Cursor, opencode, Qwen Code, Amp, Kimi) and a blank terminal, opening beside the current editor by default. Claude and Codex are listed by default; add the others with **Add AI Assistant…**.
- `terminalLaunchers.showLauncherButton` hides the Open Launcher… toolbar button.
- Open Launcher picker for every enabled launcher, plus Open Layout and Manage Launchers.
- Native Manage Launchers editor: add, edit, duplicate, hide, reorder and delete launchers and layouts.
- Three command types: default shell, shell command line, executable with literal arguments.
- Launch locations: beside the current editor, current editor group, terminal panel.
- Working directories: active file's workspace folder, a workspace folder chosen at launch, the active file's directory, or a custom absolute path.
- Reuse of terminals created by this extension only; reuse focuses and never sends a second command.
- Layouts that open launchers in order and focus a chosen member, with a guard against duplicate sets.
- Versioned JSON import with preview and export; user and workspace profiles.
- Custom icon images (up to 16 KiB) embedded in settings, so Settings Sync and exports carry them to other machines. **Where to Find Logos…** links to logo sources for tools outside the assistant list.
- Disabled in Restricted Mode; VS Code `${…}` variables rejected in executable paths, arguments and directories.
