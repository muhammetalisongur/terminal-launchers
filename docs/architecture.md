# Architecture and delivery

Use a desktop Node workspace extension host, TypeScript and the VS Code 1.96 stable API. Remote SSH, WSL and containers use the workspace host's filesystem and tools. Pure web extension hosts and virtual filesystems are outside the release target.

1. Contribute one ordered toolbar command per catalog AI assistant (`src/catalog.ts`), each with a bundled themed logo and shown only while its launcher is listed, plus a Terminal command. Editor title menus are declarative. Add one fixed picker for all enabled launchers, with management available from the picker, overflow and Command Palette. VS Code owns overflow, placement, and icon rendering.
2. Use native Quick Picks and input boxes for keyboard navigation, screen readers, theme support and a small installation. Store one versioned profile at user or workspace scope. Validate before saving or launching. Do not merge arbitrary objects. Import into a preview before explicit replacement.
3. Use VS Code's terminal options for directory, icon, profile and location. Track owned Terminal objects in memory and forget them on close. Reuse focuses an owned terminal. Layouts snapshot their originating group and file and run members in order with a chosen final focus. Block launches in Restricted Mode.
4. Test parsers, migration, trust and orchestration with deterministic fixtures. Inspect tab groups and terminal objects in an isolated desktop Extension Host and verify visible workbench results on Windows.
5. Package with vsce, verify the exact archive contents, and keep VSIX builds as workflow artifacts. Publication requires a verified Marketplace publisher identity and separate approval.

The backup's three buttons used ViewColumn.Beside and the default shell. Its artwork, which was copied from installed extensions, is not reused. Assistant logos come from LobeHub Icons (MIT); see `THIRD_PARTY_NOTICES.md`. Custom launchers can carry an embedded image so that Settings Sync carries it.

Terminals Manager offers JSONC-defined terminal sets. Terminal Launchers emphasizes editing inside the workbench, predictable editor placement and explicit user gestures. [Terminals Manager](https://marketplace.visualstudio.com/items?itemName=fabiospampinato.vscode-terminals)

API references: [contribution points](https://code.visualstudio.com/api/references/contribution-points), [terminal API](https://code.visualstudio.com/api/references/vscode-api#TerminalOptions), [settings](https://code.visualstudio.com/docs/configure/settings), [Settings Sync](https://code.visualstudio.com/docs/configure/settings-sync), [Workspace Trust](https://code.visualstudio.com/api/extension-guides/workspace-trust), [webview security](https://code.visualstudio.com/api/extension-guides/webview#security), [testing](https://code.visualstudio.com/api/working-with-extensions/testing-extension), [packaging and publishing](https://code.visualstudio.com/api/working-with-extensions/publishing-extension).
