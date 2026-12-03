# Release and Marketplace publishing

Publishing is a manual, approved step. No workflow in this repository publishes to the Visual Studio Marketplace. `release.yml` only builds a VSIX and keeps it as a private workflow artifact for 30 days.

## Packaging

```sh
npm ci
npm run typecheck && npm run lint && npm test
npm run package          # terminal-launchers.vsix
npm run package:check    # fails unless the VSIX holds exactly the allowed files
npm run smoke            # Windows: real workbench, trusted and Restricted Mode
```

The `files` allowlist in `package.json` limits the package to `out/*.js`, `media/icon.png`, `README.md`, `CHANGELOG.md` and `LICENSE`. `package:check` reads the VSIX itself and rejects any other entry, such as sources, tests, scripts, screenshots, `.env` files or `node_modules`. The extension has no runtime dependencies, so packaging uses `--no-dependencies`.

Screenshots stay in the repository and are not packaged. On the Marketplace, `vsce` rewrites the README's relative image links to the GitHub repository given in `repository`, using the `main` branch.

## Choice of license

MIT: it is short, widely understood and lets companies use and fork the extension without legal review. The extension logo is original. The assistant logos in `media/logos/` are derived from LobeHub Icons, which is MIT-licensed; its notice ships in `THIRD_PARTY_NOTICES.md`.

The prototype's artwork, which was copied from the installed Claude and Codex extensions, is not used.

The assistant logos are trademarks of their owners. Anthropic's and OpenAI's published brand terms require permission for logo use, and that permission has not been obtained. The owner accepted the risk of bundling them, following common practice in extensions such as CLI Dock. If a trademark owner complains, the Marketplace may remove the extension. The mitigations are:

- the logos identify only the CLI each button starts;
- they are not used in the extension's own branding or icon;
- the README and notices state that the extension is independent;
- `scripts/build-logos.cjs` can regenerate or drop any logo quickly.

## Marketplace authentication (verified 2026-12-03)

These points come from the official [Publishing Extensions](https://code.visualstudio.com/api/working-with-extensions/publishing-extension) page:

- For GitHub Actions, the recommended method is **Trusted Publishing**: OpenID Connect with `vsce publish --oidc`. No long-lived secret is stored.
- **Microsoft Entra ID** (`vsce publish --azure-credential`) is documented for Azure Pipelines.
- Personal Access Tokens are marked "not recommended". The page states that global Azure DevOps PATs are retired on 1 December 2026. Do not build a PAT-based flow.
- Trusted Publishing currently supports GitHub's OIDC provider only.

## Release checklist

### Before every release

- [ ] Update `version` in `package.json` and the matching section in `CHANGELOG.md`.
- [ ] Check that CI is green on `main` on Ubuntu, Windows and macOS.
- [ ] Run `npm run smoke` on Windows and read every result line.
- [ ] If the UI changed, regenerate the screenshots: `pwsh scripts/smoke.ps1 -Vsix terminal-launchers.vsix -Screenshots media/screenshots`.
- [ ] Install the VSIX in a clean profile and try one launcher by hand:
  `code --user-data-dir <tmp>/profile --extensions-dir <tmp>/ext --install-extension terminal-launchers.vsix`.
- [ ] Run `npm run package:check` and review the file list.
- [ ] Tag `vX.Y.Z` and push the tag. `release.yml` attaches the VSIX and its SHA-256 as an artifact.

### One-time setup before the first publication (owner actions)

1. **Publisher.** Sign in at <https://marketplace.visualstudio.com/manage> with the owner's Microsoft account and create a publisher. The publisher ID cannot be changed later. Replace `"publisher": "publisher-pending"` in `package.json` with that ID.
2. **Public images and links.** The repository is private, so README images and the `bugs`/`homepage` links would not resolve for Marketplace visitors. Before publishing, either make the repository public, or package with `vsce package --baseImagesUrl <public https URL> --baseContentUrl <public https URL>` and update `bugs`/`homepage`.
3. **Private vulnerability reporting.** Enable it under repository Settings → Security once the repository is public. `SECURITY.md` points there.
4. **Trusted Publishing policy.** On the publisher's management page, open **Trusted Publishing** and create a policy with:
   - repository owner `muhammetalisongur`;
   - repository `terminal-launchers`;
   - workflow file `publish.yml`;
   - environment `marketplace`.

   For a private repository, run the workflow within 48 hours of creating the policy.
5. **Protected environment.** In GitHub Settings → Environments, create `marketplace` with required reviewers. Every publish then needs an explicit approval.
6. **Publish workflow.** Add the workflow below as `.github/workflows/publish.yml` in a reviewed pull request. It runs only when started by hand.

```yaml
name: Publish to Marketplace
on:
  workflow_dispatch:
permissions:
  contents: read
  id-token: write
jobs:
  publish:
    runs-on: ubuntu-latest
    environment: marketplace
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 24
          cache: npm
      - run: npm ci
      - run: npm test
      - run: npm run package && npm run package:check
      - run: npx @vscode/vsce publish --oidc --packagePath terminal-launchers.vsix
```

The Marketplace credential obtained through OIDC expires after 15 minutes, and each GitHub token can be exchanged only once.

### After publishing

- [ ] Open the Marketplace listing. Check the icon, the README images and the links.
- [ ] Install from the Marketplace into a clean profile and launch the blank terminal preset.
- [ ] Create a GitHub release for the tag and attach the VSIX artifact.
