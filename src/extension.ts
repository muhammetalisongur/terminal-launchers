import * as vscode from 'vscode';
import { manage, readProfile } from './manage';
import { Runner, terminalIcon } from './launch';
import { assistantLauncher, newLauncher, type Launcher, type Profile } from './model';
import { presetIds } from './catalog';
import { setAssetRoot } from './icons';


// Commands and title actions have static IDs. Visibility follows the effective profile.
async function refreshButtons(): Promise<void> {
  let launchers: Launcher[] = [];
  try {
    launchers = readProfile().launchers;
  } catch {
    // Invalid settings must never expose a runnable preset.
  }
  await Promise.all(presetIds.map(id => vscode.commands.executeCommand(
    'setContext', `terminalLaunchers.show.${id}`, launchers.some(item => item.enabled && item.id === id)
  )));
}

function verifySelection(snapshot: Profile): void {
  if (JSON.stringify(snapshot) !== JSON.stringify(readProfile())) {
    throw new Error('The launcher profile changed. Open the picker again to review the current settings.');
  }
}

export function activate(context: vscode.ExtensionContext) {
  setAssetRoot(context.extensionUri);
  const storage = context.globalStorageUri.fsPath;
  const runner = new Runner(storage);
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
  for (const id of presetIds) {
    register(id, async () => {
      const profile = readProfile();
      const launcher = profile.launchers.find(item => item.id === id && item.enabled);
      if (!launcher) {
        void vscode.window.showInformationMessage('This launcher is not in your list or is hidden. Add or enable it in Manage Launchers.');
        return;
      }
      const original = id === 'terminal' ? newLauncher('terminal', 'Terminal') : assistantLauncher(id);
      if (launcher.command !== original.command || launcher.mode !== original.mode || launcher.args.length) {
        const detail = launcher.mode === 'blank' ? 'Open the default shell' : [launcher.command, ...launcher.args.map(arg => JSON.stringify(arg))].join(' ');
        const answer = await vscode.window.showWarningMessage('This preset has a custom command.', {
          modal: true, detail: `${launcher.name}\n${launcher.mode}: ${detail}`
        }, 'Open Terminal');
        if (!answer) return;
        verifySelection(profile);
      }
      return runner.launch(launcher);
    });
  }
  const chooseLayout = async () => {
    const profile = readProfile();
    const { layouts } = profile;
    if (!layouts.length) {
      const edit = await vscode.window.showInformationMessage('Create a layout to choose its launch order and final focus.', 'Manage Launchers');
      if (edit) return manage();
      return;
    }
    const picked = await vscode.window.showQuickPick(layouts.map(layout => ({
      label: layout.name, description: `${layout.launchers.length} launchers`, id: layout.id
    })), { title: 'Open Layout', placeHolder: 'Choose a terminal layout' });
    if (!picked) return;
    verifySelection(profile);
    const layout = profile.layouts.find(item => item.id === picked.id);
    if (layout) await runner.layout(layout, profile);
  };
  register('layout', chooseLayout);
  register('manage', manage);
  register('pick', async () => {
    const snapshot = readProfile();
    const items = await Promise.all(snapshot.launchers.filter(item => item.enabled).map(async item => ({
      label: item.name, iconPath: await terminalIcon(item, storage), description: item.mode, detail: [item.command, ...item.args.map(arg => JSON.stringify(arg))].join(' '), id: item.id
    })));
    const picked = await vscode.window.showQuickPick([
      ...items, {label: '$(layout) Open Layout…', id: ''}, {label: '$(settings-gear) Manage Launchers…', id: null}
    ], {title: 'Open Launcher', placeHolder: 'Choose a terminal launcher'});
    if (!picked) return;
    if (picked.id === null) return manage();
    if (picked.id === '') return chooseLayout();
    verifySelection(snapshot);
    const current = snapshot.launchers.find(item => item.enabled && item.id === picked.id);
    if (current) return runner.launch(current);
  });
  context.subscriptions.push(vscode.workspace.onDidChangeConfiguration(event => {
    if (event.affectsConfiguration('terminalLaunchers.profile')) void refreshButtons();
  }));
  return refreshButtons();
}
