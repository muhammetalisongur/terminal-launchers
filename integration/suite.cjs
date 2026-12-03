const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const vscode = require('vscode');

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(description, check) {
  const deadline = Date.now() + 12000;
  while (Date.now() < deadline) {
    const value = check();
    if (value) return value;
    await delay(75);
  }
  throw new Error(`Timed out waiting for ${description}; terminals: [${vscode.window.terminals.map(t => t.name).join(', ')}]`);
}

// Starts a command that shows a quick pick and presses Enter until the pick is taken, instead of guessing how long
// the picker takes to appear. Returns once accepted() holds or the command settles; the command's promise is returned.
async function choose(command, accepted = () => false) {
  const pending = Promise.resolve(vscode.commands.executeCommand(command));
  let settled = false;
  pending.then(() => { settled = true; }, () => { settled = true; });
  const deadline = Date.now() + 12000;
  while (!settled && !accepted()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for the ${command} picker`);
    await vscode.commands.executeCommand('workbench.action.acceptSelectedQuickOpenItem');
    await delay(100);
  }
  return { pending };
}

exports.run = async () => {
  const report = [];
  const root = process.env.TL_SMOKE_PATH;
  const folder = vscode.workspace.workspaceFolders?.[0];
  assert.ok(root && path.basename(root).startsWith('terminal-launchers-smoke-'));
  assert.equal(folder?.uri.fsPath.toLowerCase(), path.join(root, 'Fieldnotes').toLowerCase());
  try {
    const manifest = require('../package.json');
    const extension = vscode.extensions.getExtension(manifest.publisher + '.' + manifest.name);
    if (process.env.TL_SMOKE_RESTRICTED === '1') {
      assert.equal(vscode.workspace.isTrusted, false);
      assert.equal(vscode.window.terminals.length, 0);
      const id = 'terminalLaunchers.terminal';
      assert.equal((await vscode.commands.getCommands(true)).includes(id), false);
      await assert.rejects(Promise.resolve(vscode.commands.executeCommand(id)));
      assert.equal(vscode.window.terminals.length, 0);
      report.push('Restricted Mode disabled the extension. The launch command was unavailable and no terminal opened.');
      return;
    }
    assert.ok(extension);
    assert.equal(path.dirname(extension.extensionPath).toLowerCase(), path.join(root,'extensions').toLowerCase());
    assert.equal(extension.packageJSON.version, manifest.version);
    await extension.activate();
    const config = vscode.workspace.getConfiguration('terminalLaunchers');
    const launcher = {
      id: 'terminal', name: 'Fieldnotes Shell', enabled: true, mode: 'blank',
      command: '', args: [], icon: 'terminal', color: '', location: 'beside',
      reuse: false, cwd: 'workspace', directory: ''
    };
    const configure = async (changes = {}) => {
      Object.assign(launcher, changes);
      await config.update('profile', {version: 1, launchers: [{...launcher}], layouts: []}, vscode.ConfigurationTarget.Global);
    };
    const tabs = vscode.window.tabGroups;
    const activeTerminalTab = () => tabs.activeTabGroup.activeTab?.input instanceof vscode.TabInputTerminal;
    const launchBlank = () => vscode.commands.executeCommand('terminalLaunchers.terminal');
    await configure();
    await delay(300);
    assert.equal(vscode.window.terminals.length, 0);
    report.push('Activation and settings changes left the terminal list empty.');

    assert.ok(vscode.workspace.isTrusted);
    await vscode.commands.executeCommand('workbench.action.openWalkthrough');
    await until('Welcome editor', () => tabs.activeTabGroup.activeTab?.label === 'Welcome');
    await launchBlank();
    await until('terminal editor beside Welcome', () => tabs.all.length === 2 && tabs.activeTabGroup.viewColumn === 2 && activeTerminalTab());
    assert.equal(tabs.all[0].activeTab.label, 'Welcome');
    const cwd = vscode.window.activeTerminal.creationOptions.cwd;
    assert.equal(typeof cwd === 'string' ? cwd : cwd.fsPath, folder.uri.fsPath);
    report.push('Welcome remained in group 1. The focused terminal editor appeared in group 2.');

    const doc = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(folder.uri,'src','scheduler.ts'));
    const source = () => vscode.window.showTextDocument(doc, vscode.ViewColumn.One);
    await source();
    await launchBlank();
    await until('second terminal in existing group', () => tabs.activeTabGroup.viewColumn === 2 && tabs.activeTabGroup.tabs.filter(t=>t.input instanceof vscode.TabInputTerminal).length === 2);
    assert.equal(tabs.all.length, 2);
    report.push('Launching from the source file reused the adjacent group and kept the source visible.');

    await configure({location:'current'});
    await source();
    await launchBlank();
    await until('terminal editor in source group', () => tabs.activeTabGroup.viewColumn === 1 && activeTerminalTab());
    assert.equal(tabs.all.length, 2);
    report.push('Current-group placement opened a terminal tab in group 1.');

    for (const terminal of [...vscode.window.terminals]) terminal.dispose();
    await until('editor terminals disposed', () => !vscode.window.terminals.length);
    await source();
    const external = vscode.window.createTerminal({name:'Panel Shell'});
    external.show();
    await until('unrelated terminal', () => vscode.window.activeTerminal === external);
    await source();
    await configure({location:'panel',name:'Panel Shell',id:'terminal',reuse:false});
    const tabCount = tabs.all.reduce((sum,g)=>sum+g.tabs.length,0);
    const before = vscode.window.terminals.length;
    await launchBlank();
    const owned = await until('new panel terminal', () => vscode.window.terminals.length === before+1 && vscode.window.activeTerminal !== external && vscode.window.activeTerminal?.name === 'Panel Shell' && vscode.window.activeTerminal);
    assert.equal(tabs.all.reduce((sum,g)=>sum+g.tabs.length,0), tabCount);
    await configure({reuse:true});
    external.show();
    await until('unrelated terminal focused', () => vscode.window.activeTerminal === external);
    await launchBlank();
    await until('owned panel terminal refocused', () => vscode.window.activeTerminal === owned);
    assert.equal(vscode.window.terminals.length, before+1);
    owned.dispose();
    await until('owned terminal disposed', () => !vscode.window.terminals.includes(owned));
    await launchBlank();
    await until('replacement panel terminal', () => vscode.window.terminals.length === before+1 && vscode.window.activeTerminal !== external && vscode.window.activeTerminal !== owned);
    report.push('Panel placement preserved editor tabs. Reuse focused the owned instance despite a matching unrelated title. Disposal triggered a fresh instance.');

    // Harmless commands only: each exits immediately with a known code through the real picker.
    const viaPicker = async () => {
      const known = new Set(vscode.window.terminals);
      const { pending } = await choose('terminalLaunchers.pick', () => vscode.window.terminals.some(t => !known.has(t)));
      await pending;
    };
    const comspec = process.env.ComSpec;
    assert.ok(comspec && path.isAbsolute(comspec));
    for (const [changes, code, label] of [
      [{mode: 'executable', command: comspec, args: ['/d', '/c', 'exit 7']}, 7, 'Executable mode'],
      [{mode: 'shell', command: 'exit 5', args: []}, 5, 'Shell mode'],
    ]) {
      await configure({id: 'probe', name: label, location: 'panel', reuse: false, ...changes});
      const known = new Set(vscode.window.terminals);
      await viaPicker();
      const probe = await until(`${label} terminal`, () => vscode.window.terminals.find(t => !known.has(t)));
      await until(`${label} exit code`, () => probe.exitStatus?.code === code);
      report.push(`${label} ran a harmless command from the picker in a new owned terminal; it exited with code ${code}.`);
    }

    const count = vscode.window.terminals.length;
    await configure({id: 'probe', name: 'Missing Directory', mode: 'blank', command: '', args: [], cwd: 'custom', directory: path.join(root, 'missing')});
    await viaPicker();
    await delay(500);
    assert.equal(vscode.window.terminals.length, count);
    report.push('A missing custom directory stopped the launch before any terminal was created.');

    for (const terminal of [...vscode.window.terminals]) terminal.dispose();
    await until('all terminals disposed', () => !vscode.window.terminals.length);
    await source();
    const member = (id, name) => ({...launcher, id, name, mode: 'blank', command: '', args: [], cwd: 'workspace', directory: '', location: 'beside', reuse: false});
    // Five members keep the layout opening (each waits for its terminal host) while the second request arrives.
    const names = ['Layout One', 'Layout Two', 'Layout Three', 'Layout Four', 'Layout Five'];
    const members = names.map((name, i) => member(`m${i}`, name));
    await config.update('profile', {version: 1, launchers: members,
      layouts: [{id: 'set', name: 'Set', launchers: members.map(m => m.id), focus: 'm0'}]}, vscode.ConfigurationTarget.Global);
    let firstDone = false;
    const first = await choose('terminalLaunchers.layout', () => vscode.window.terminals.length > 0);
    first.pending.then(() => { firstDone = true; }, () => { firstDone = true; });
    const second = await choose('terminalLaunchers.layout');
    assert.equal(firstDone, false, 'The first layout finished before the second request; the guard was not exercised.');
    await Promise.all([first.pending, second.pending]);
    await delay(500);
    assert.deepEqual(vscode.window.terminals.map(t => t.name), names);
    await until('layout focus', () => vscode.window.activeTerminal?.name === 'Layout One');
    assert.equal(tabs.all.length, 2);
    report.push('A layout opened its members in order beside the source, focused the chosen member, and a second Open Layout request issued immediately afterwards added no duplicate set.');

    // An image stored in settings (here the project's own logo) is written to extension storage and shown on the tab.
    const logo = await fs.readFile(path.join(__dirname, '..', 'media', 'logo.svg'));
    await configure({id: 'terminal', name: 'Image Icon', mode: 'blank', command: '', args: [], cwd: 'workspace', directory: '',
      location: 'beside', iconImage: `data:image/svg+xml;base64,${logo.toString('base64')}`});
    await source();
    await launchBlank();
    const pictured = await until('image icon terminal', () => vscode.window.terminals.find(t => t.name === 'Image Icon'));
    const iconPath = pictured.creationOptions.iconPath;
    assert.ok(iconPath instanceof vscode.Uri);
    assert.ok(iconPath.fsPath.toLowerCase().startsWith(path.join(root, 'profile').toLowerCase()));
    assert.deepEqual(await fs.readFile(iconPath.fsPath), logo);
    report.push('An image embedded in settings was written to extension storage and set as the terminal tab icon.');
  } catch (error) {
    report.push('FAILED: ' + error.message);
    throw error;
  } finally {
    await fs.writeFile(path.join(root,'result.txt'),report.join('\n')+'\n');
  }
};