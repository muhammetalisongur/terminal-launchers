// Drives the workbench into documented states and asks scripts/smoke.ps1 to capture each one.
const fs = require('node:fs/promises');
const path = require('node:path');
const vscode = require('vscode');

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

exports.run = async () => {
  const root = process.env.TL_SMOKE_PATH;
  const folder = vscode.workspace.workspaceFolders[0];
  let n = 0;
  const capture = async name => {
    n += 1;
    await delay(900);
    await fs.writeFile(path.join(root, `shot-${n}.request`), name);
    const done = path.join(root, `shot-${n}.done`);
    for (let i = 0; i < 200; i++) {
      if (await fs.stat(done).then(() => true, () => false)) return;
      await delay(100);
    }
    throw new Error(`Screenshot ${name} was not captured.`);
  };
  const quick = async (command, ...steps) => {
    const pending = vscode.commands.executeCommand(command);
    await delay(700);
    for (const step of steps) {
      await vscode.commands.executeCommand(step);
      await delay(400);
    }
    return pending;
  };

  const manifest = require('../package.json');
  const extension = vscode.extensions.getExtension(`${manifest.publisher}.${manifest.name}`);
  const { defaults, assistantLauncher } = require(path.join(extension.extensionPath, 'out', 'model.js'));
  const profile = defaults();
  profile.launchers.splice(2, 0, assistantLauncher('gemini'));
  profile.launchers.push({
    id: 'dev-server', name: 'Dev Server', enabled: true, mode: 'shell', command: 'npm run dev', args: [],
    icon: 'server', color: 'terminal.ansiGreen', location: 'panel', reuse: true, cwd: 'workspace', directory: ''
  });
  profile.layouts.push({ id: 'terminal-dev', name: 'Terminal + Dev Server', launchers: ['terminal', 'dev-server'], focus: 'terminal' });
  await vscode.workspace.getConfiguration('terminalLaunchers').update('profile', profile, vscode.ConfigurationTarget.Global);
  await extension.activate();

  await vscode.commands.executeCommand('workbench.action.closeAuxiliaryBar');
  const doc = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(folder.uri, 'src', 'scheduler.ts'));
  await vscode.window.showTextDocument(doc, vscode.ViewColumn.One);
  await vscode.commands.executeCommand('terminalLaunchers.terminal');
  await delay(1500);
  await vscode.window.showTextDocument(doc, vscode.ViewColumn.One);
  await capture('terminal-beside');

  const pick = quick('terminalLaunchers.pick');
  await capture('launcher-picker');
  await vscode.commands.executeCommand('workbench.action.closeQuickOpen');
  await pick;

  const manage = quick('terminalLaunchers.manage');
  await capture('manage-launchers');
  // Separator rows are skipped: the first item is Claude; its menu opens with Edit Launcher selected.
  await vscode.commands.executeCommand('workbench.action.acceptSelectedQuickOpenItem');
  await delay(500);
  await vscode.commands.executeCommand('workbench.action.acceptSelectedQuickOpenItem');
  await capture('edit-launcher');
  for (let i = 0; i < 3; i++) {
    await vscode.commands.executeCommand('workbench.action.closeQuickOpen');
    await delay(300);
  }
  await manage;

  // A launcher with an image icon stored in settings; the project's own logo stands in for any user image.
  const logo = await fs.readFile(path.join(__dirname, '..', 'media', 'logo.svg'));
  profile.launchers[3] = { ...profile.launchers[3], name: 'Build Shell', iconImage: `data:image/svg+xml;base64,${logo.toString('base64')}` };
  await vscode.workspace.getConfiguration('terminalLaunchers').update('profile', profile, vscode.ConfigurationTarget.Global);
  await vscode.window.showTextDocument(doc, vscode.ViewColumn.One);
  await vscode.commands.executeCommand('terminalLaunchers.terminal');
  await delay(1500);
  await capture('image-icon');
};
