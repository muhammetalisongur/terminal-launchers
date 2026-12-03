const assert = require('node:assert/strict');
const test = require('node:test');
const manifest = require('../package.json');

test('editor title presets have stable IDs in prototype order', () => {
  const actions = manifest.contributes.menus['editor/title'].filter(item => item.group.startsWith('navigation')).slice(0, 3);
  assert.deepEqual(actions.map(item => item.command), ['terminalLaunchers.claude', 'terminalLaunchers.codex', 'terminalLaunchers.terminal']);
  assert.ok(actions.every(item => manifest.contributes.commands.some(command => command.command === item.command)));
});
