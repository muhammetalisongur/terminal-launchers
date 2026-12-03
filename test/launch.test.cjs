const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const path = require('node:path');
const os = require('node:os');

// Only the VS Code boundary is replaced. A test cannot create a real process or open a URL.
const api = {
  window: {}, workspace: {}, env: {},
  FileType: { Directory: 2 }, TerminalLocation: { Panel: 1 }, ViewColumn: { Nine: 9 },
  ThemeIcon: class { constructor(id) { this.id = id; } },
  ThemeColor: class { constructor(id) { this.id = id; } },
  Uri: {
    joinPath: (base, ...segments) => uri(path.posix.join(base.path, ...segments), base.scheme, base.authority),
    parse: value => value,
    file: value => ({ ...uri(value), image: true }),
  },
};
const load = Module._load;
let runnerModule;
try {
  Module._load = function (name, ...rest) {
    return name === 'vscode' ? api : load.call(this, name, ...rest);
  };
  runnerModule = require('../out/launch.js');
} finally {
  Module._load = load;
}
const { Runner, absolutePath, cliCandidates } = runnerModule;

function uri(value, scheme = 'file', authority = '') {
  return { path: value, fsPath: value, scheme, authority, toString: () => `${scheme}://${authority}${value}` };
}

const preset = (overrides = {}) => ({
  id: 'terminal', name: 'Terminal', mode: 'blank', cwd: 'workspace', directory: '',
  icon: 'terminal', color: '', command: '', args: [], enabled: true, reuse: false,
  location: 'beside', ...overrides,
});

let runner;
const storage = path.join(os.tmpdir(), `tl-storage-${process.pid}`);
let created;
let closed;
let shown;
beforeEach(() => {
  created = [];
  closed = new Set();
  shown = [];
  Object.assign(api.workspace, {
    isTrusted: true, workspaceFolders: [],
    getWorkspaceFolder: file => api.workspace.workspaceFolders.find(folder => file.path.startsWith(`${folder.uri.path}/`)),
    fs: { stat: async () => ({ type: 2 }) },
  });
  Object.assign(api.window, {
    tabGroups: { activeTabGroup: { viewColumn: 1 } }, activeTextEditor: undefined,
    terminals: [{ name: 'Terminal', sendText: () => assert.fail('Unowned terminal received input') }],
    onDidCloseTerminal: cb => { closed.add(cb); return { dispose: () => closed.delete(cb) }; },
    createTerminal: options => {
      const terminal = { options, writes: [], processId: Promise.resolve(101),
        sendText: (...args) => terminal.writes.push(args), show: () => shown.push(terminal) };
      created.push(terminal);
      return terminal;
    },
    showQuickPick: async () => undefined,
    showWarningMessage: async () => undefined,
  });
  runner = new Runner(storage);
});

test('Welcome and untitled files fall back to the first root, then the terminal default', async () => {
  const first = { uri: uri('/root') };
  api.workspace.workspaceFolders = [first];
  assert.equal((await runner.launch(preset())).options.cwd, first.uri);
  api.window.activeTextEditor = { document: { isUntitled: true, uri: uri('/draft', 'untitled') } };
  assert.equal((await runner.launch(preset({ cwd: 'file' }))).options.cwd, first.uri);
  api.workspace.workspaceFolders = [];
  assert.equal((await runner.launch(preset({ cwd: 'select' }))).options.cwd, undefined);
});

test('active file and workspace selection retain remote authority and metacharacters as directory data', async () => {
  const root = value => ({ name: value, uri: uri(value, 'vscode-remote', 'ssh-remote+lab') });
  const [one, two] = [root('/one'), root('/two space; $(literal)')];
  api.workspace.workspaceFolders = [one, two];
  api.window.activeTextEditor = { document: { uri: root(`${two.name}/src/file.ts`).uri } };
  const launcher = preset({ mode: 'shell', command: 'echo "example"' });
  const terminal = await runner.launch(launcher);
  assert.equal(terminal.options.cwd, two.uri);
  assert.deepEqual(terminal.writes, [['echo "example"', true]]);
  const local = (await runner.launch(preset({ cwd: 'file' }))).options.cwd;
  assert.equal(local.path, `${two.name}/src`);
  assert.equal(local.authority, 'ssh-remote+lab');
  api.window.showQuickPick = async items => items[0];
  assert.equal((await runner.launch(preset({ cwd: 'select' }))).options.cwd, one.uri);
  api.window.showQuickPick = async () => undefined;
  assert.equal(await runner.launch(preset({ cwd: 'select' })), undefined);
  assert.equal(created.length, 3);
});

test('custom cwd uses the host filesystem and rejects missing locations and non-directories', async () => {
  const custom = directory => preset({ cwd: 'custom', directory });
  assert.equal((await runner.launch(custom(os.tmpdir()))).options.cwd, os.tmpdir());
  await assert.rejects(runner.launch(custom('relative')), /absolute/i);
  await assert.rejects(runner.launch(custom(__filename)), /inaccessible/i);
  await assert.rejects(runner.launch(custom(path.join(__filename, 'missing'))), /inaccessible/i);
  assert.equal(created.length, 1);
});

test('folder URIs and custom paths containing VS Code variables never reach terminal creation', async () => {
  const directory = '/some/${workspaceFolderBasename}';
  api.workspace.workspaceFolders = [{ name: 'Project', uri: uri(directory, 'vscode-remote', 'test') }];
  await assert.rejects(runner.launch(preset()), /variable expression/i);
  await assert.rejects(runner.launch(preset({ cwd: 'custom', directory })), /variable expression/i);
  assert.equal(created.length, 0);
});

test('Windows, Linux and macOS paths follow host syntax; PATH probing ignores relative directories', () => {
  for (const value of ['C:\\Tools', 'D:/space here', '\\\\host\\share']) assert.equal(absolutePath(value, 'win32'), true);
  for (const value of ['C:project', '\\relative', '/tmp', 'relative']) assert.equal(absolutePath(value, 'win32'), false);
  assert.deepEqual(cliCandidates('codex', '"C:\\Program Files";.;', 'win32', '.EXE;.CMD'), [
    'C:\\Program Files\\codex.EXE', 'C:\\Program Files\\codex.CMD', 'C:\\Program Files\\codex.ps1',
  ]);
  for (const platform of ['darwin', 'linux']) {
    assert.equal(absolutePath('/work with spaces', platform), true);
    assert.equal(absolutePath('C:\\Tools', platform), false);
    assert.deepEqual(cliCandidates('claude', '/one tool:relative::/opt/bin', platform, ''), ['/one tool/claude', '/opt/bin/claude']);
  }
});

test('shell, executable arguments and blank terminals use separate API representations', async () => {
  const args = ['two words', '"quotes"', '$(literal)', '%USERPROFILE%', ''];
  const binary = await runner.launch(preset({ mode: 'executable', command: 'example-program', args, location: 'current' }));
  assert.deepEqual(binary.options.shellArgs, args);
  assert.equal(binary.options.shellPath, 'example-program');
  assert.deepEqual(binary.writes, []);
  assert.equal(binary.options.location.viewColumn, 1);
  const blank = await runner.launch(preset({ location: 'panel' }));
  assert.equal(blank.options.shellPath, undefined);
  assert.equal(blank.options.shellArgs, undefined);
  assert.equal(blank.options.location, api.TerminalLocation.Panel);
  assert.deepEqual(blank.writes, []);
  assert.equal((await runner.launch(preset())).options.location.viewColumn, 2);
});

test('reuse focuses the owned instance once per click and never resends input', async () => {
  const launcher = preset({ reuse: true, mode: 'shell', command: 'example-cli' });
  const [first, second] = await Promise.all([runner.launch(launcher), runner.launch(launcher)]);
  assert.equal(first, second);
  assert.deepEqual(shown, [first, first]);
  assert.deepEqual(first.writes, [['example-cli', true]]);
  for (const listener of closed) listener(first);
  const replacement = await runner.launch(launcher);
  assert.notEqual(first, replacement);
  assert.equal(created.length, 2);
  runner.dispose();
  assert.equal(closed.size, 0);
});

test('reuse distinguishes workspace roots and new mode always creates another terminal', async () => {
  const launcher = preset({ reuse: true });
  api.workspace.workspaceFolders = [{ uri: uri('/one') }];
  const first = await runner.launch(launcher);
  api.workspace.workspaceFolders = [{ uri: uri('/two') }];
  assert.notEqual(await runner.launch(launcher), first);
  await runner.launch({ ...launcher, reuse: false });
  assert.equal(created.length, 3);
});

test('closing the newest instance still allows reuse of a previous live terminal for the same launcher', async () => {
  const first = await runner.launch(preset());
  const latest = await runner.launch(preset());
  for (const listener of closed) listener(latest);
  assert.equal(await runner.launch(preset({ reuse: true })), first);
});

test('layout preflights all members, suppresses overlapping clicks, retains group origin and focuses by ID', async () => {
  const first = preset(), second = preset({ id: 'second', name: 'Second', location: 'current' });
  const layout = { id: 'pair', name: 'Pair', launchers: [second.id, first.id], focus: second.id };
  const profile = { launchers: [first, second] };
  await assert.rejects(runner.layout(layout, { launchers: [second] }), /missing/i);
  await assert.rejects(runner.layout(layout, { launchers: [{ ...first, enabled: false }, second] }), /enable/i);
  assert.equal(created.length, 0);
  const create = api.window.createTerminal;
  api.window.createTerminal = options => {
    api.window.tabGroups.activeTabGroup.viewColumn++;
    return create(options);
  };
  await Promise.all([runner.layout(layout, profile), runner.layout(layout, profile)]);
  assert.deepEqual(created.map(x => [x.options.name, x.options.location.viewColumn]), [['Second', 1], ['Terminal', 2]]);
  assert.deepEqual(shown, [created[0]]);
});

test('Restricted Mode rejects commands, blank terminals and layouts, including a trust change while selecting', async () => {
  api.workspace.isTrusted = false;
  await assert.rejects(runner.launch(preset()), /trusted/i);
  await assert.rejects(runner.layout({ id: 'x' }, {}), /trusted/i);
  api.workspace.isTrusted = true;
  api.workspace.workspaceFolders = [{ name: 'one', uri: uri('/one') }, { name: 'two', uri: uri('/two') }];
  api.window.showQuickPick = async choices => { api.workspace.isTrusted = false; return choices[0]; };
  await assert.rejects(runner.launch(preset({ cwd: 'select' })), /trusted/i);
  assert.equal(created.length, 0);
});

test('early terminal closure releases the layout guard and keeps the command retryable', async () => {
  const layout = { id: 'layout', name: 'Layout', launchers: ['terminal'], focus: 'terminal' };
  const profile = { launchers: [preset()] };
  const create = api.window.createTerminal;
  api.window.createTerminal = options => {
    const terminal = create(options);
    terminal.processId = new Promise(() => {});
    queueMicrotask(() => { for (const listener of closed) listener(terminal); });
    return terminal;
  };
  await assert.rejects(runner.layout(layout, profile), /closed/i);
  api.window.createTerminal = create;
  await runner.layout(layout, profile);
  assert.equal(created.length, 2);
  assert.deepEqual(shown, [created[1]]);
});

test('missing preset warnings only open the official guide after explicit selection', async t => {
  const original = process.env.PATH;
  process.env.PATH = '';
  t.after(() => { if (original === undefined) delete process.env.PATH; else process.env.PATH = original; });
  const links = [];
  api.env.openExternal = async link => { links.push(link); return true; };
  const cli = preset({ command: 'codex', mode: 'shell' });
  assert.equal(await runner.launch(cli), undefined);
  assert.deepEqual(links, []);
  api.window.showWarningMessage = async (_message, guide) => guide;
  assert.equal(await runner.launch(cli), undefined);
  assert.deepEqual(links, ['https://developers.openai.com/codex/cli/']);
  assert.equal(created.length, 0);
});

test('an embedded image is written once per machine to extension storage; a broken one falls back to the product icon', async () => {
  const fs = require('node:fs');
  const png = `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]).toString('base64')}`;
  try {
    await runner.launch(preset({ iconImage: png }));
    await runner.launch(preset({ iconImage: png }));
    const icon = created[0].options.iconPath;
    assert.equal(icon.image, true);
    assert.equal(path.dirname(icon.fsPath), path.join(storage, 'icons'));
    assert.match(icon.fsPath, /\.png$/);
    assert.deepEqual([...fs.readFileSync(icon.fsPath)], [0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
    assert.equal(created[1].options.iconPath.fsPath, icon.fsPath);
    assert.equal(fs.readdirSync(path.join(storage, 'icons')).length, 1);
    await runner.launch(preset({ iconImage: 'data:text/html;base64,PGI+' }));
    assert.equal(created[2].options.iconPath.id, 'terminal');
  } finally {
    fs.rmSync(storage, { recursive: true, force: true });
  }
});

test('bundled logos resolve to theme variants inside the extension; without a root they fall back to a product icon', async () => {
  const icons = require('../out/icons.js');
  await runner.launch(preset({ icon: 'logo-claude' }));
  assert.equal(created[0].options.iconPath.id, 'terminal');
  icons.setAssetRoot(uri('/ext'));
  await runner.launch(preset({ icon: 'logo-claude' }));
  assert.equal(created[1].options.iconPath.light.path, '/ext/media/logos/claude-light.svg');
  assert.equal(created[1].options.iconPath.dark.path, '/ext/media/logos/claude-dark.svg');
  await runner.launch(preset({ icon: 'server' }));
  assert.equal(created[2].options.iconPath.id, 'server');
});
