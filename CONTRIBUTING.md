# Contributing

Thanks for helping. Please open an issue to discuss larger changes before sending a pull request.

## Setup

Requires Node.js 22 or later and VS Code 1.96 or later.

```sh
npm ci
npm run build
```

Press F5 in VS Code with a launch configuration for an Extension Development Host, or install a local package (below).

## Checks

| Command | Purpose |
| --- | --- |
| `npm run typecheck` | TypeScript without emitting |
| `npm run lint` | Biome lint for `src`, `test` and `integration` |
| `npm test` | Build, then the Node unit suites in `test/` with a fake `vscode` module |
| `npm run package` | Build `terminal-launchers.vsix` with `@vscode/vsce` |
| `npm run package:check` | Fail unless the VSIX contains exactly the allowed files |
| `npm run smoke` | Windows only: install the VSIX in a throwaway profile and drive the real workbench, then repeat in Restricted Mode |

See [docs/testing.md](docs/testing.md) for what each layer covers.

## Rules

- Tests must not start Claude, Codex or any user-defined command, and must not contact network services. Smoke checks only run `exit` commands in `cmd.exe`.
- Keep runtime dependencies at zero unless there is a strong reason.
- Never add telemetry or network calls.
- Use [Conventional Commits](https://www.conventionalcommits.org/) in English, for example `fix(launch): keep focus in the source group`.
- Code, UI text, comments and documentation are written in English.
