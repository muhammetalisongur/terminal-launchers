const assert = require('node:assert/strict');
const test = require('node:test');
const Module = require('node:module');
const {defaults} = require('../out/model');

function host() {
  const handlers = new Map();
  const launches = [];
  const errors = [];
  const profile = defaults();
  const api = {
    commands: {
      registerCommand: (id, fn) => handlers.set(id, fn),
      executeCommand: command => assert.equal(command, 'setContext'),
    },
    window: {
      showErrorMessage: text => errors.push(text),
      showQuickPick: async items => items[0],
    },
    workspace: {
      onDidChangeConfiguration: fn => { api.change = fn; },
    },
  };
  class FakeRunner {
    launch(item) { launches.push(item); }
    layout(item) { launches.push(item); }
  }
  const load = Module._load;
  const file = require.resolve('../out/extension');
  delete require.cache[file];
  let extension;
  try {
    Module._load = function(request, ...rest) {
      if (request === 'vscode') return api;
      if (request === './manage') return {readProfile: () => structuredClone(profile)};
      if (request === './launch') return {Runner: FakeRunner, terminalIcon: async item => ({id: item.icon})};
      return load.call(this, request, ...rest);
    };
    extension = require(file);
  } finally {
    Module._load = load;
  }
  return {api, profile, errors, launches, activate: () => extension.activate({subscriptions: [], globalStorageUri: {fsPath: '/storage'}}),
    invoke: id => handlers.get(`terminalLaunchers.${id}`)()};
}

test('activation and configuration changes only update visibility', async () => {
  const h = host();
  await h.activate();
  h.api.change({affectsConfiguration: () => true});
  assert.deepEqual(h.launches, []);
});

test('a fixed toolbar action previews changed execution before dispatch', async () => {
  const h = host();
  await h.activate();
  Object.assign(h.profile.launchers[2], {mode: 'shell', command: 'example-command'});
  let detail;
  h.api.window.showWarningMessage = (_text, options) => { detail = options.detail; };
  await h.invoke('terminal');
  assert.deepEqual(h.launches, []);
  assert.match(detail, /example-command/);
  h.api.window.showWarningMessage = (_text, _options, action) => action;
  await h.invoke('terminal');
  assert.equal(h.launches[0].command, 'example-command');
});

for (const id of ['pick', 'layout']) {
  test(`stale ${id} selection cannot dispatch a changed command`, async () => {
    const h = host();
    await h.activate();
    h.api.window.showQuickPick = items => {
      h.profile.launchers[0].command = 'changed-after-opening';
      return items[0];
    };
    await h.invoke(id);
    assert.deepEqual(h.launches, []);
    assert.match(h.errors[0], /profile changed/);
  });
}

test('an assistant toolbar command that is not in the profile explains how to add it and launches nothing', async () => {
  const h = host();
  await h.activate();
  let notice;
  h.api.window.showInformationMessage = text => { notice = text; };
  await h.invoke('gemini');
  assert.deepEqual(h.launches, []);
  assert.match(notice, /Manage Launchers/);
});
