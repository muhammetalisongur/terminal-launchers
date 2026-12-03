# Security policy

## Reporting a vulnerability

Please report security problems privately through GitHub's **Report a vulnerability** form on this repository (Security → Advisories). Do not open a public issue. Include the VS Code version, operating system, the profile JSON needed to reproduce (with secrets removed), and what you expected to happen.

You should receive an acknowledgement within 7 days. Fixes are released as patch versions and noted in the changelog.

## Supported versions

Only the latest released version receives security fixes.

## Security model

- Terminal Launchers runs commands only after an explicit user action: a toolbar button, a picker choice or a layout choice. Installation, activation, workspace opening, settings changes and imports never run a command.
- The extension declares `untrustedWorkspaces.supported: false`. VS Code disables it in Restricted Mode, so workspace settings cannot run a command until the user trusts the workspace.
- A trusted workspace can still define commands in `.vscode/settings.json`. Treat those like any other script in the repository. The picker shows each command line before you choose it. A toolbar preset whose command differs from the built-in one asks for confirmation first.
- Executable paths, arguments and directories may not contain VS Code `${…}` variables, so workspace names and paths are never substituted into them.
- Reuse only ever focuses a terminal this extension created in the current window. It never types into an unrelated terminal and never sends a second command to a running one.
- The extension has no telemetry, analytics, network requests or backend. The only external link is an installation guide that opens when you choose it.
- Do not store credentials in launcher commands. Use environment variable references that your shell expands, such as `$TOKEN` or `%TOKEN%`.
