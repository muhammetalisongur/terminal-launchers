import * as vscode from 'vscode';
import * as path from 'node:path';
import { constants, promises as fs } from 'node:fs';
import { createHash } from 'node:crypto';
import type { Launcher, Layout, Profile } from './model';
import { decodeImage, requireLiteralTerminalValue } from './model';

const guides = {
  claude: 'https://code.claude.com/docs/en/setup',
  codex: 'https://developers.openai.com/codex/cli/',
};

type Origin = {
  column: vscode.ViewColumn;
  file?: vscode.Uri;
  root?: vscode.Uri;
  folders: readonly vscode.WorkspaceFolder[];
};

function terminalPath(uri?: vscode.Uri): boolean {
  return uri?.scheme === 'file' || uri?.scheme === 'vscode-remote';
}

function origin(): Origin {
  const active = vscode.window.activeTextEditor?.document;
  const file = active && !active.isUntitled && terminalPath(active.uri) ? active.uri : undefined;
  const folders = (vscode.workspace.workspaceFolders ?? []).filter(folder => terminalPath(folder.uri));
  return {
    column: vscode.window.tabGroups.activeTabGroup.viewColumn,
    file,
    root: (file && vscode.workspace.getWorkspaceFolder(file)?.uri) || folders[0]?.uri,
    folders,
  };
}

// Run in the workspace extension host. Its platform also describes a remote terminal's filesystem.
export function absolutePath(value: string, platform: NodeJS.Platform): boolean {
  return platform === 'win32'
    ? /^(?:[a-z]:[\\/]|[\\/]{2}[^\\/]+[\\/][^\\/]+)/i.test(value)
    : value.startsWith('/');
}

async function workingDirectory(launcher: Launcher, from: Origin): Promise<vscode.Uri | string | undefined | null> {
  let cwd: vscode.Uri | undefined;
  switch (launcher.cwd) {
    case 'file':
      cwd = from.file ? vscode.Uri.joinPath(from.file, '..') : from.root;
      break;
    case 'select':
      if (from.folders.length > 1) {
        const choice = await vscode.window.showQuickPick(from.folders.map(folder => ({
          label: folder.name, description: folder.uri.path, uri: folder.uri,
        })), { title: `Choose a workspace folder for ${launcher.name}` });
        if (!choice) return null;
        cwd = choice.uri;
      } else {
        cwd = from.folders[0]?.uri;
      }
      break;
    case 'custom': {
      requireLiteralTerminalValue(launcher.directory, 'Custom directory');
      if (!absolutePath(launcher.directory, process.platform)) {
        throw new Error('Enter an absolute custom directory on the terminal host in Manage Launchers.');
      }
      // A host path also works in remote windows with no workspace folder or file URI.
      const info = await fs.stat(launcher.directory).catch(() => undefined);
      if (!info?.isDirectory()) throw new Error('The custom directory is missing or inaccessible on the terminal host.');
      return launcher.directory;
    }
    case 'workspace':
      cwd = from.root;
      break;
  }
  if (cwd) {
    requireLiteralTerminalValue(cwd.fsPath, 'Working directory');
    const info = await vscode.workspace.fs.stat(cwd).then(value => value, () => undefined);
    if (!info || !(info.type & vscode.FileType.Directory)) throw new Error('The selected working directory is missing or inaccessible.');
  }
  return cwd;
}

export function cliCandidates(command: 'claude' | 'codex', search: string, platform: NodeJS.Platform, pathExt: string): string[] {
  const windows = platform === 'win32';
  const paths = windows ? path.win32 : path.posix;
  const suffixes = windows
    ? [...new Set([...(pathExt || '.EXE;.CMD;.BAT;.COM').split(';'), '.ps1'].filter(ext => /^\.[a-z0-9]+$/i.test(ext)))]
    : [''];
  return search.split(paths.delimiter)
    .map(dir => dir.replace(/^"(.*)"$/, '$1'))
    .filter(dir => absolutePath(dir, platform))
    .flatMap(dir => suffixes.map(suffix => paths.join(dir, command + suffix)));
}

async function cliReady(launcher: Launcher): Promise<boolean> {
  const cmd = launcher.command;
  if (launcher.mode === 'blank' || (cmd !== 'claude' && cmd !== 'codex')) return true;
  for (const candidate of cliCandidates(cmd, process.env.PATH ?? '', process.platform, process.env.PATHEXT ?? '')) {
    try {
      if (!(await fs.stat(candidate)).isFile()) continue;
      await fs.access(candidate, constants.X_OK);
      return true;
    } catch { /* Try the next PATH entry. */ }
  }
  const guide = 'Installation guide';
  const run = 'Try anyway';
  const action = await vscode.window.showWarningMessage(
    `Could not find ${cmd} on the terminal host's PATH. Install the CLI there or try launching if your shell profile supplies it.`,
    guide, run,
  );
  if (action === guide) await vscode.env.openExternal(vscode.Uri.parse(guides[cmd]));
  return action === run;
}

// Settings carry the image itself. Each machine writes it once into the extension's own storage,
// named by content hash. Any failure falls back to the launcher's product icon instead of blocking the launch.
export async function terminalIcon(launcher: Launcher, storage: string): Promise<vscode.Uri | vscode.ThemeIcon> {
  if (launcher.iconImage) {
    try {
      const { extension, bytes } = decodeImage(launcher.iconImage);
      const file = path.join(storage, 'icons', `${createHash('sha256').update(bytes).digest('hex').slice(0, 32)}.${extension}`);
      if (!(await fs.stat(file).then(info => info.size === bytes.length, () => false))) {
        await fs.mkdir(path.dirname(file), { recursive: true });
        await fs.writeFile(file, bytes);
      }
      return vscode.Uri.file(file);
    } catch { /* Use the product icon. */ }
  }
  return new vscode.ThemeIcon(launcher.icon);
}

function requireTrust(): void {
  if (!vscode.workspace.isTrusted) throw new Error('Terminal Launchers requires a trusted workspace to open terminals.');
}

type Prepared = {
  launcher: Launcher;
  icon: vscode.Uri | vscode.ThemeIcon;
  cwd: vscode.Uri | string | undefined;
  key: string;
};

async function waitForStartup(terminal: vscode.Terminal): Promise<void> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let close: vscode.Disposable | undefined;
  try {
    await Promise.race([
      terminal.processId,
      new Promise<never>((_, reject) => {
        close = vscode.window.onDidCloseTerminal(closed => {
          if (closed === terminal) reject(new Error('A terminal closed before the layout finished opening.'));
        });
        timeout = setTimeout(() => reject(new Error(
          'The terminal host did not confirm startup within 15 seconds. Inspect the open terminals before retrying the layout.',
        )), 15_000);
      }),
    ]);
  } finally {
    clearTimeout(timeout);
    close?.dispose();
  }
}

export class Runner implements vscode.Disposable {
  constructor(private readonly storage: string) {}

  private readonly owned = new Map<string, vscode.Terminal[]>();
  private readonly layouts = new Set<string>();
  private readonly close = vscode.window.onDidCloseTerminal(closed => {
    for (const [key, terminals] of this.owned) {
      const index = terminals.indexOf(closed);
      if (index !== -1) {
        terminals.splice(index, 1);
        if (!terminals.length) this.owned.delete(key);
        break;
      }
    }
  });

  dispose(): void {
    this.close.dispose();
    this.owned.clear();
  }

  private async prepare(launcher: Launcher, from: Origin): Promise<Prepared | undefined> {
    requireTrust();
    if (!launcher.enabled) throw new Error(`Enable ${launcher.name} in Manage Launchers first.`);
    const cwd = await workingDirectory(launcher, from);
    if (cwd === null) return;
    const key = JSON.stringify([launcher.id, cwd?.toString()]);
    if ((!launcher.reuse || !this.owned.has(key)) && !await cliReady(launcher)) return;
    return { launcher, cwd, key, icon: await terminalIcon(launcher, this.storage) };
  }

  private open({ launcher, cwd, key, icon }: Prepared, from: Origin, preserveFocus: boolean): vscode.Terminal {
    requireTrust();
    const terminals = this.owned.get(key) ?? [];
    const existing = terminals.at(-1);
    if (launcher.reuse && existing && !existing.exitStatus) return existing;
    const beside = from.column < vscode.ViewColumn.Nine ? from.column + 1 : from.column - 1;
    const terminal = vscode.window.createTerminal({
      name: launcher.name,
      cwd,
      iconPath: icon,
      color: launcher.color ? new vscode.ThemeColor(launcher.color) : undefined,
      isTransient: true,
      location: launcher.location === 'panel' ? vscode.TerminalLocation.Panel : {
        viewColumn: launcher.location === 'beside' ? beside : from.column,
        preserveFocus,
      },
      ...(launcher.mode === 'executable' ? { shellPath: launcher.command, shellArgs: launcher.args } : {}),
    });
    terminals.push(terminal);
    this.owned.set(key, terminals);
    if (launcher.mode === 'shell') terminal.sendText(launcher.command, true);
    return terminal;
  }

  async launch(launcher: Launcher): Promise<vscode.Terminal | undefined> {
    const from = origin();
    const prepared = await this.prepare(launcher, from);
    if (!prepared) return;
    const terminal = this.open(prepared, from, false);
    terminal.show();
    return terminal;
  }

  async layout(layout: Layout, profile: Profile): Promise<void> {
    requireTrust();
    if (this.layouts.has(layout.id)) return;
    this.layouts.add(layout.id);
    try {
      const from = origin();
      const members: Prepared[] = [];
      for (const id of layout.launchers) {
        const launcher = profile.launchers.find(item => item.id === id);
        if (!launcher) throw new Error('A layout member is missing. Edit this layout in Manage Launchers.');
        const prepared = await this.prepare(launcher, from);
        if (!prepared) return;
        members.push(prepared);
      }
      let focus: vscode.Terminal | undefined;
      for (const member of members) {
        const terminal = this.open(member, from, true);
        if (member.launcher.id === layout.focus) focus = terminal;
        // Wait for the terminal host before advancing to the next member and releasing the click guard.
        await waitForStartup(terminal);
      }
      if (focus && !focus.exitStatus) focus.show();
    } finally {
      this.layouts.delete(layout.id);
    }
  }
}
