import * as vscode from 'vscode';
import { manage, readProfile } from './manage';
import type { Launcher } from './model';

const presets = ['claude', 'codex', 'terminal'] as const;

// Commands and title actions have static IDs. Visibility follows the effective profile.
async function refreshButtons(): Promise<void> {
  let launchers: Launcher[] = [];
  try {
    launchers = readProfile().launchers;
  } catch {
    // Invalid settings must never expose a runnable preset.
  }
  await Promise.all(presets.map(id => vscode.commands.executeCommand(
    'setContext', `terminalLaunchers.show.${id}`, launchers.some(item => item.enabled && item.id === id)
  )));
}

function open(launcher: Launcher) {
  if (!vscode.workspace.isTrusted || !launcher.enabled) return;
  const uri = vscode.window.activeTextEditor?.document.uri;
  const folder = (uri && vscode.workspace.getWorkspaceFolder(uri)) || vscode.workspace.workspaceFolders?.[0];
  const terminal = vscode.window.createTerminal({
    name: launcher.name, cwd: folder?.uri, location: { viewColumn: vscode.ViewColumn.Beside },
    ...(launcher.mode === 'executable' ? {shellPath: launcher.command, shellArgs: launcher.args} : {})
  });
  if (launcher.mode === 'shell') terminal.sendText(launcher.command);
  terminal.show();
}

export function activate(context: vscode.ExtensionContext) {
  const register = (id: string, action: () => unknown) => {
    context.subscriptions.push(vscode.commands.registerCommand(`terminalLaunchers.${id}`, async () => {
      try {
        return await action();
      } catch (error) {
        void vscode.window.showErrorMessage(error instanceof Error ? error.message : 'Terminal Launchers could not complete the action.');
      }
    }));
  };
  for (const id of presets) {
    register(id, () => {
      const launcher = readProfile().launchers.find(item => item.id === id && item.enabled);
      if (launcher) return open(launcher);
      void vscode.window.showInformationMessage('This preset is hidden. Open Manage Launchers to enable it.');
    });
  }
  register('manage', manage);
  register('pick', async () => {
    const items = readProfile().launchers.filter(item => item.enabled).map(item => ({
      label: `$(${item.icon}) ${item.name}`, description: item.mode, id: item.id
    }));
    const picked = await vscode.window.showQuickPick([
      ...items, {label: '$(settings-gear) Manage Launchers…', id: null}
    ], {title: 'Open Launcher', placeHolder: 'Choose a terminal launcher'});
    if (!picked) return;
    if (picked.id === null) return manage();
    const current = readProfile().launchers.find(item => item.enabled && item.id === picked.id);
    if (current) return open(current);
  });
  context.subscriptions.push(vscode.workspace.onDidChangeConfiguration(event => {
    if (event.affectsConfiguration('terminalLaunchers.profile')) void refreshButtons();
  }));
  return refreshButtons();
}
