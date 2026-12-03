const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const manifest = require('../package.json');
const { assistants } = require('../out/catalog');

const title = manifest.contributes.menus['editor/title'].filter(item => item.group.startsWith('navigation'));

test('toolbar order is Claude, Codex, the other assistants, Terminal, then Open Launcher', () => {
  assert.deepEqual(title.map(item => item.command.split('.')[1]), [...assistants.map(item => item.id), 'terminal', 'pick']);
  assert.ok(title.every(item => manifest.contributes.commands.some(command => command.command === item.command)));
  const groups = title.map(item => Number(item.group.split('@')[1]));
  assert.deepEqual(groups, [...groups].sort((a, b) => a - b));
});

test('assistant buttons show only for listed launchers in trusted workspaces and use bundled themed logos', () => {
  for (const { id } of assistants) {
    const menu = title.find(item => item.command === `terminalLaunchers.${id}`);
    assert.equal(menu.when, `isWorkspaceTrusted && terminalLaunchers.show.${id}`);
    const { icon } = manifest.contributes.commands.find(command => command.command === menu.command);
    for (const file of [icon.light, icon.dark]) {
      assert.ok(fs.existsSync(path.join(__dirname, '..', file)), file);
      assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), /<script|currentColor|href=/i);
    }
  }
});

test('the Open Launcher button can be hidden by a setting', () => {
  const pick = title.find(item => item.command === 'terminalLaunchers.pick');
  assert.match(pick.when, /config\.terminalLaunchers\.showLauncherButton/);
  assert.equal(manifest.contributes.configuration.properties['terminalLaunchers.showLauncherButton'].default, true);
});
