const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const { defaults, exportProfile } = require('../out/model');

// One isolated VS Code API boundary per test. No terminal or command API exists.
function fixture(steps, settings = {}) {
  const pending = [...steps];
  const writes = [];
  const notices = [];
  const opened = [];
  const state = { unrelated: { keep: true }, ...settings };
  const remoteFixture = { scheme: 'file', toString: () => 'file:///fixture' };
  const imported = defaults();
  imported.launchers[0].name = 'Imported launcher';
  const api = {
    QuickPickItemKind: { Separator: -1 },
    ThemeIcon: class { constructor(id) { this.id = id; } },
    Uri: { parse: value => ({ external: value }) },
    env: { openExternal: async uri => { opened.push(uri.external); return true; } },
    ConfigurationTarget: { Workspace: 2, Global: 1 },
    workspace: {
      isTrusted: true, workspaceFolders: [{ uri: remoteFixture }],
      fs: {
        stat: async () => ({ size: 100 }),
        readFile: async () => Buffer.from(exportProfile(imported))
      },
      getConfiguration: section => {
        assert.equal(section, 'terminalLaunchers');
        return {
          inspect: key => {
            assert.equal(key, 'profile');
            return structuredClone({ globalValue: state.user, workspaceValue: state.workspace });
          },
          update: async (key, value, scope) => {
            assert.equal(key, 'profile');
            writes.push({ scope, value });
            state[scope === 1 ? 'user' : 'workspace'] = value;
          }
        };
      }
    },
    window: {
      showQuickPick: async (rows, options) => {
        const next = pending.shift();
        if (!next) return undefined;
        const choice = typeof next === 'function' ? next({ rows, options, state, api }) : next;
        if (!choice) return undefined;
        const selected = rows.find(item => item.key === choice);
        assert.ok(selected, `Expected ${choice} in ${options.title}`);
        return selected;
      },
      showOpenDialog: async () => [remoteFixture],
      showInformationMessage: async (_title, options) => { notices.push(options.detail); },
      showWarningMessage: async (title, _options, action) => {
        notices.push(title);
        return action;
      }
    }
  };
  const load = Module._load;
  const path = require.resolve('../out/manage');
  delete require.cache[path];
  let manage;
  try {
    Module._load = function(request, ...args) {
      return request === 'vscode' ? api : load.call(this, request, ...args);
    };
    manage = require(path).manage;
  } finally {
    Module._load = load;
  }
  return { state, writes, notices, opened, run: async () => { await manage(); assert.equal(pending.length, 0); } };
}

test('reviewing an imported launcher and cancelling leaves settings untouched', async () => {
  const host = fixture(['import', 'l/0', undefined, undefined]);
  await host.run();
  assert.match(host.notices[0], /"command": "claude"/);
  assert.equal(host.writes.length, 0);
});

test('import replacement confirms the selected target and preserves unrelated settings', async () => {
  const host = fixture(['scope', 'import', 'apply']);
  await host.run();
  assert.match(host.notices[0], /workspace profile/);
  assert.equal(host.writes.length, 1);
  assert.equal(host.writes[0].scope, 2);
  assert.equal(host.state.workspace.launchers[0].name, 'Imported launcher');
  assert.equal(host.state.user, undefined);
  assert.deepEqual(host.state.unrelated, { keep: true });
});

test('scope switch isolates user edits from workspace-defined commands', async () => {
  const workspace = defaults();
  workspace.launchers[0].command = 'workspace-only command';
  const host = fixture(['scope', 'l/0', 'toggle'], { workspace });
  await host.run();
  assert.equal(host.state.user.launchers[0].command, 'claude');
  assert.equal(host.state.user.launchers[0].enabled, false);
  assert.deepEqual(host.state.workspace, workspace);
});

test('concurrent settings changes cancel a pending write and reload the manager', async () => {
  const host = fixture(['l/0', ({ state }) => {
    state.user = defaults();
    state.user.launchers[1].name = 'Changed elsewhere';
    return 'toggle';
  }]);
  await host.run();
  assert.equal(host.writes.length, 0);
  assert.equal(host.state.user.launchers[0].enabled, true);
  assert.match(host.notices[0], /changed while editing/);
});

test('duplicating preserves settings, reordering changes order, and deletion repairs layouts', async () => {
  const host = fixture(['l/0', 'copy', 'save', 'l/1', 'down', 'l/0', 'delete']);
  await host.run();
  assert.deepEqual(host.state.user.launchers.map(item => item.name), ['Codex', 'Claude Copy', 'Terminal']);
  assert.notEqual(host.state.user.launchers[1].id, 'claude');
  assert.equal(host.state.user.launchers[1].command, 'claude');
  assert.deepEqual(host.state.user.layouts[0].launchers, ['codex']);
  assert.equal(host.state.user.layouts[0].focus, 'codex');
});

test('logo sources open only after an explicit choice and never change settings', async () => {
  const cancelled = fixture(['l/0', 'edit', 'icon', 'sources', undefined, undefined, undefined]);
  await cancelled.run();
  assert.deepEqual(cancelled.opened, []);
  const host = fixture(['l/0', 'edit', 'icon', 'sources', 'openai', undefined, undefined]);
  await host.run();
  assert.deepEqual(host.opened, ['https://openai.com/brand/']);
  assert.equal(host.writes.length, 0);
});

test('Add AI Assistant offers only missing catalog entries and adds the preset launcher with its logo', async () => {
  let offered;
  const host = fixture(['assistant', ({ rows }) => { offered = rows.map(item => item.key); return 'gemini'; }, undefined]);
  await host.run();
  assert.ok(!offered.includes('claude') && !offered.includes('codex'));
  assert.ok(offered.includes('gemini') && offered.includes('copilot'));
  const added = host.writes[0].value.launchers.at(-1);
  assert.deepEqual([added.id, added.mode, added.command, added.icon], ['gemini', 'shell', 'gemini', 'logo-gemini']);
});
