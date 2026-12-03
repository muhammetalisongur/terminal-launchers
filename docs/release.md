# Release and Marketplace publishing

Publishing happens only when the owner pushes a `vX.Y.Z` tag. `publish.yml` then publishes through Trusted Publishing. `release.yml` builds a VSIX artifact by hand and never publishes.

## Packaging

```sh
npm ci
npm run typecheck && npm run lint && npm test
npm run package          # terminal-launchers.vsix
npm run package:check    # fails unless the VSIX holds exactly the allowed files
npm run smoke            # Windows: real workbench, trusted and Restricted Mode
```

The `files` allowlist in `package.json` limits the package to `out/*.js`, `media/icon.png`, `media/logos/*.svg`, `README.md`, `CHANGELOG.md`, `LICENSE` and `THIRD_PARTY_NOTICES.md`. `package:check` reads the VSIX itself and rejects any other entry, such as sources, tests, scripts, screenshots, `.env` files or `node_modules`. The extension has no runtime dependencies, so packaging uses `--no-dependencies`.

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
- [ ] Tag `vX.Y.Z` and push the tag. `publish.yml` publishes to the Marketplace and creates the GitHub release.

### Automatic publishing (Trusted Publishing)

Pushing a version tag publishes the extension: `.github/workflows/publish.yml` runs on `v*` tags in the `marketplace` environment. That environment accepts deployments only from `v*` tags. The workflow:

1. checks that the tag matches `package.json`;
2. runs typecheck, lint and tests;
3. packages the VSIX and verifies its exact contents;
4. publishes with `vsce publish --oidc`;
5. creates a GitHub release with the VSIX, its SHA-256 and the changelog section.

No token is stored. The Marketplace credential lasts 15 minutes and each GitHub OIDC token can be exchanged only once.

The publisher's Trusted Publishing policy is configured as follows:

| Field | Value |
| --- | --- |
| Policy name | `GitHub release workflow` |
| Provider | GitHub Actions |
| Repository owner | `muhammetalisongur` |
| Repository | `terminal-launchers` |
| Workflow | `publish.yml` |
| Environment | `marketplace` |

To release:

```sh
# after the version bump and CHANGELOG section are merged to main
git checkout main && git pull
git tag v1.0.1 && git push origin v1.0.1
```

`release.yml` remains for building a VSIX artifact by hand without publishing.

### After publishing

- [ ] Open the Marketplace listing. Check the icon, the README images and the links.
- [ ] Install from the Marketplace into a clean profile and launch the blank terminal preset.
- [ ] Create a GitHub release for the tag and attach the VSIX artifact.
