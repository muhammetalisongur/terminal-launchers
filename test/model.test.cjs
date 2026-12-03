const test = require('node:test');
const assert = require('node:assert/strict');
const {
  decodeImage, defaults, encodeImage, exportProfile, imageLimit, importProfile, importLimit, isAbsoluteDirectory, newLauncher,
  parseLauncher, resolveProfile, validateProfile
} = require('../out/model');

test('built-ins have stable order and fresh mutable settings on each read', () => {
  const profile = defaults();
  assert.deepEqual(profile.launchers.map(item => item.id), ['claude', 'codex', 'terminal']);
  assert.equal(profile.launchers[0].mode, 'shell');
  assert.equal(profile.launchers[1].command, 'codex');
  assert.equal(profile.launchers[2].command, '');
  assert.equal(profile.launchers[2].mode, 'blank');
  assert.ok(profile.launchers.every(item => item.location === 'beside' && item.cwd === 'workspace'));
  profile.launchers.pop();
  assert.equal(defaults().launchers.length, 3);
});

test('a workspace definition replaces the whole user profile while preserving order', () => {
  const user = defaults();
  const workspace = { version: 1, launchers: [user.launchers[2], user.launchers[0]], layouts: [] };
  assert.deepEqual(resolveProfile(user, workspace, true), workspace);
  assert.deepEqual(resolveProfile(user, undefined, true), user);
  assert.deepEqual(resolveProfile(null, null, true), defaults());
  assert.deepEqual(resolveProfile(user, { version: 1, launchers: [], layouts: [] }, true).launchers, []);
});

test('restricted mode never reads malformed or command-bearing workspace profiles', () => {
  const user = defaults();
  const other = defaults();
  other.launchers[0].command = 'untrusted text';
  assert.deepEqual(resolveProfile(user, other, false), user);
  assert.deepEqual(resolveProfile(user, 'broken', false), user);
  assert.throws(() => resolveProfile(user, 'broken', true), /object/);
});

test('version 0 reads migrate to v1 in memory without editing the input', () => {
  const legacy = { version: 0, launchers: [
    { id: 'a', name: 'Interactive', command: '' }, { id: 'b', name: 'Build', command: 'npm run build' }
  ] };
  const output = validateProfile(legacy);
  assert.equal(legacy.version, 0);
  assert.deepEqual(output.launchers.map(item => item.mode), ['blank', 'shell']);
  assert.equal(JSON.parse(exportProfile(output)).version, 1);
  assert.throws(() => validateProfile({ ...legacy, version: 2 }), /version/);
  assert.throws(() => validateProfile({ ...legacy, layouts: [] }), /unknown fields/);
});

test('duplicate IDs, absent members and invalid layout focus fail the whole profile', () => {
  const profile = defaults();
  const layout = profile.layouts[0];
  for (const invalid of [
    { ...profile, launchers: [...profile.launchers, profile.launchers[0]] },
    { ...profile, layouts: [layout, layout] },
    { ...profile, layouts: [{ ...layout, focus: 'terminal' }] },
    { ...profile, layouts: [{ ...layout, launchers: [] }] },
    { ...profile, layouts: [{ ...layout, launchers: ['claude', 'claude'] }] },
    { ...profile, layouts: [{ ...layout, launchers: ['unknown'] }] }
  ]) assert.throws(() => validateProfile(invalid));
});

test('mode-specific constraints reject ambiguous commands and malicious control input', () => {
  const item = newLauncher('a', 'A');
  for (const change of [
    { command: 'hidden' }, { mode: 'shell' }, { mode: 'executable' }, { args: ['ignored'] },
    { command: 'one\ntwo', mode: 'shell' }, { mode: 'executable', command: 'tool', args: ['x\0y'] },
    { cwd: 'custom', directory: '../relative' }, { directory: '/ignored' }, { mode: 'unknown' },
    { enabled: 1 }, { color: '#fff' }, { icon: '/tmp/icon.svg' }, { name: 'bad\u202ename' }
  ]) assert.throws(() => parseLauncher({ ...item, ...change }));
});

test('literal executable arguments and host paths survive the JSON boundary unchanged', () => {
  const args = ['a b', '--quote="yes"', '%TEMP%', '$HOME', 'C:\\new folder\\', '', '$(literal)', ';'];
  for (const directory of ['C:\\Work Trees\\App', '\\\\host\\share\\name', '/Users/test/work', '/home/dev/project']) {
    const item = { ...newLauncher('tool', 'Tool'), mode: 'executable', command: 'tool', args, cwd: 'custom', directory };
    const profile = { version: 1, launchers: [item], layouts: [] };
    assert.deepEqual(importProfile(`\uFEFF${exportProfile(profile)}`), profile);
  }
  for (const path of ['C:relative', '~', './relative', '\\root-relative', 'vscode-remote://host/path']) assert.equal(isAbsoluteDirectory(path), false);
});

test('executable paths, literal arguments and directories reject VS Code substitutions in settings and imports', () => {
  const item = { ...newLauncher('tool', 'Tool'), mode: 'executable', command: 'tool' };
  for (const changed of [
    { command: '${workspaceFolder}/tool' },
    { args: ['--root=${workspaceFolder}'] },
    { args: ['prefix${env:HOME}suffix'] },
    { cwd: 'custom', directory: '/${fileDirname}' },
  ]) {
    const profile = { version: 1, launchers: [{ ...item, ...changed }], layouts: [] };
    assert.throws(() => importProfile(JSON.stringify(profile)), /variable expression/i);
    assert.throws(() => validateProfile(profile), /variable expression/i);
  }
  const line = 'echo "${HOME}"';
  assert.equal(parseLauncher({ ...item, mode: 'shell', command: line }).command, line);
});

test('malformed, oversized or unknown fields in imports fail without partial state', () => {
  for (const input of ['{', '[]', '{"version":"1"}', 'x'.repeat(importLimit + 1)]) {
    assert.throws(() => importProfile(input));
  }
  const text = exportProfile(defaults());
  assert.throws(() => importProfile(text.replace('"version": 1', '"__proto__": {}, "version": 1')), /unknown fields/);
  const result = importProfile(text);
  result.launchers[0].args.push('edited');
  assert.deepEqual(defaults().launchers[0].args, []);
});

test('icon images are optional embedded data URIs that survive export and import; older v1 profiles still load', () => {
  const item = newLauncher('tool', 'Tool');
  const { iconImage, ...older } = item;
  assert.equal(iconImage, '');
  assert.equal(parseLauncher(older).iconImage, '');
  const svg = encodeImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'C:/logos/Claude.SVG');
  assert.match(svg, /^data:image\/svg\+xml;base64,/);
  const profile = { version: 1, launchers: [{ ...item, iconImage: svg }], layouts: [] };
  assert.equal(importProfile(exportProfile(profile)).launchers[0].iconImage, svg);
  assert.deepEqual(decodeImage(svg).extension, 'svg');
  assert.throws(() => encodeImage(Buffer.from('MZ'), 'tool.exe'), /Choose a png/);
  assert.throws(() => encodeImage(Buffer.alloc(imageLimit + 1), 'big.png'), /KiB/);
  for (const value of ['/home/me/logo.png', 'data:text/html;base64,PGI+', 'data:image/png;base64,', 'data:image/png;base64,AA==\nexit', 42,
    `data:image/png;base64,${Buffer.alloc(imageLimit + 1).toString('base64')}`]) {
    assert.throws(() => parseLauncher({ ...item, iconImage: value }));
  }
});
