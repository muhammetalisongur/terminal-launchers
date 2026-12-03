import * as vscode from 'vscode';
import { manage, readProfile } from './manage';
import { Runner } from './launch';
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

export function activate(context: vscode.ExtensionContext) {
  const runner = new Runner();
  context.subscriptions.push(runner);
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
      if (launcher) return runner.launch(launcher);
      void vscode.window.showInformationMessage('This preset is hidden. Open Manage Launchers to enable it.');
    });
  }
  const chooseLayout = async () => {
    const {layouts} = readProfile();
    if (!layouts.length) {
      const edit = await vscode.window.showInformationMessage('Create a layout to choose its launch order and final focus.', 'Manage Launchers');
      if (edit) return manage();
      return;
    }
    const picked = await vscode.window.showQuickPick(layouts.map(layout => ({
      label: layout.name, description: `${layout.launchers.length} launchers`, id: layout.id
    })), { title: 'Open Layout', placeHolder: 'Choose a terminal layout' });
    if (!picked) return;
    const profile = readProfile();
    const layout = profile.layouts.find(item => item.id === picked.id);
    if (layout) await runner.layout(layout, profile);
  };
  register('layout', chooseLayout);
  register('manage', manage);
  register('pick', async () => {
    const items = readProfile().launchers.filter(item => item.enabled).map(item => ({
      label: `$(${item.icon}) ${item.name}`, description: item.mode, id: item.id
    }));
    const picked = await vscode.window.showQuickPick([
      ...items, {label: '$(layout) Open Layout…', id: ''}, {label: '$(settings-gear) Manage Launchers…', id: null}
    ], {title: 'Open Launcher', placeHolder: 'Choose a terminal launcher'});
    if (!picked) return;
    if (picked.id === null) return manage();
    if (picked.id === '') return chooseLayout();
    const current = readProfile().launchers.find(item => item.enabled && item.id === picked.id);
    if (current) return runner.launch(current);
  });
  context.subscriptions.push(vscode.workspace.onDidChangeConfiguration(event => {
    if (event.affectsConfiguration('terminalLaunchers.profile')) void refreshButtons();
  }));
  return refreshButtons();
}
