import * as vscode from 'vscode';
import { randomUUID } from 'node:crypto';
import {
  assistantLauncher, codicons, colors, directories, encodeImage, exportProfile, imageExtensions, imageLimit, importLimit, importProfile, isAbsoluteDirectory,
  type Launcher, type Layout, locations, modes, newLauncher, parseLauncher, type Profile, resolveProfile, validateProfile, validateText
} from './model';
import { assistants } from './catalog';
import { productIcon } from './icons';

type Row = vscode.QuickPickItem & { key: string };
const row = (key: string, label: string, description?: string, detail?: string): Row => ({ key, label, description, detail });
const separator = (label: string): Row => ({ key: '', label, kind: vscode.QuickPickItemKind.Separator });
const pick = async (title: string, items: Row[], placeHolder = 'Choose an item') =>
  (await vscode.window.showQuickPick(items, { title, placeHolder, ignoreFocusOut: true, matchOnDescription: true }))?.key;

// Opened only when the user picks one. Logos remain their owners' trademarks; the extension ships none.
export const logoSources = [
  { key: 'openai', label: 'OpenAI brand assets', detail: 'Official OpenAI logos and usage guidelines', url: 'https://openai.com/brand/' },
  { key: 'simple-icons', label: 'Simple Icons', detail: 'SVG logos for many developer tools and AI products', url: 'https://simpleicons.org/' },
  { key: 'lobehub', label: 'LobeHub Icons', detail: 'SVG and PNG logos for AI models and assistants', url: 'https://github.com/lobehub/lobe-icons' },
];

async function showLogoSources() {
  const source = await vscode.window.showQuickPick(logoSources, { title: 'Where to find logos',
    placeHolder: 'Download an SVG or PNG, then choose it with Choose Image File. Follow each brand’s usage terms.' });
  if (source) await vscode.env.openExternal(vscode.Uri.parse(source.url));
}

const iconName = (icon: string) => icon.startsWith('logo-')
  ? `Logo: ${assistants.find(entry => `logo-${entry.id}` === icon)?.name ?? icon}` : `$(${icon}) ${icon}`;

const locationLabels = { beside: 'Beside the current editor', current: 'Current editor group', panel: 'Terminal panel' };
const cwdLabels = { workspace: "Active file’s workspace folder", select: 'Choose a workspace folder at launch', file: "Active file’s directory", custom: 'Custom directory' };
const modeLabels = { blank: 'Default shell', shell: 'Shell command', executable: 'Executable with arguments' };

function selection<T extends string>(title: string, keys: readonly T[], labels: Record<T, string>) {
  return vscode.window.showQuickPick(keys.map(key => ({ label: labels[key], key })), { title, ignoreFocusOut: true, placeHolder: 'Choose an option' });
}

function input(title: string, value: string, prompt: string, limit: number, allowEmpty = false, absolute = false) {
  return vscode.window.showInputBox({ title, value, prompt, ignoreFocusOut: true, validateInput(candidate) {
    try {
      validateText(candidate, title, limit, allowEmpty);
      if (absolute && !isAbsoluteDirectory(candidate)) return 'Enter an absolute directory on the terminal host.';
    } catch (error) { return (error as Error).message; }
    return undefined;
  } });
}

async function confirm(message: string, action: string, detail?: string) {
  return (await vscode.window.showWarningMessage(message, { modal: true, detail }, action)) === action;
}

function layers() {
  const inspected = vscode.workspace.getConfiguration('terminalLaunchers').inspect<unknown>('profile');
  return { user: inspected?.globalValue, workspace: inspected?.workspaceValue };
}

export function readProfile(): Profile {
  const { user, workspace } = layers();
  return resolveProfile(user, workspace, vscode.workspace.isTrusted);
}

function move<T>(items: T[], index: number, delta: number) {
  const next = index + delta;
  if (next >= 0 && next < items.length) [items[index], items[next]] = [items[next], items[index]];
}

async function argumentsEditor(original: string[]): Promise<string[] | undefined> {
  const args = [...original];
  for (;;) {
    const choice = await pick('Executable arguments', [
      ...args.map((arg, i) => row(String(i), `${String(i + 1)}. ${arg || '(empty argument)'}`)),
      ...(args.length < 64 ? [row('add', '$(add) Add Argument')] : []), row('done', '$(check) Apply Arguments')
    ], 'Each entry is one literal argument, including any spaces');
    if (choice === undefined) return;
    if (choice === 'done') return args;
    if (choice === 'add') {
      const value = await input('Add argument', '', 'Spaces and quotes are literal. An empty value adds an empty argument.', 4096, true);
      if (value !== undefined) args.push(value);
      continue;
    }
    const index = Number(choice);
    const op = await pick(`Argument ${index + 1}`, [
      row('edit', 'Edit Value'), row('remove', 'Remove Argument'),
      ...(index > 0 ? [row('up', 'Move Earlier')] : []), ...(index + 1 < args.length ? [row('down', 'Move Later')] : [])
    ]);
    if (op === 'edit') {
      const value = await input('Edit argument', args[index], 'Enter one literal argument.', 4096, true);
      if (value !== undefined) args[index] = value;
    } else if (op === 'remove') args.splice(index, 1);
    else if (op) move(args, index, op === 'up' ? -1 : 1);
  }
}

async function chooseImage(): Promise<string | undefined> {
  const files = await vscode.window.showOpenDialog({ title: 'Choose a launcher icon', canSelectMany: false,
    openLabel: 'Use Image', filters: { Images: imageExtensions } });
  if (!files?.length) return;
  allowProfileUri(files[0]);
  // The image is copied into the profile, so Settings Sync and exports carry it to other machines.
  try {
    if ((await vscode.workspace.fs.stat(files[0])).size > imageLimit) throw new Error(`Image: Choose an image of up to ${imageLimit / 1024} KiB. A 64×64 PNG or an SVG logo is usually enough.`);
    return encodeImage(await vscode.workspace.fs.readFile(files[0]), files[0].path);
  } catch (error) {
    await vscode.window.showErrorMessage((error as Error).message, { modal: true });
  }
}

async function editLauncher(initial: Launcher): Promise<Launcher | undefined> {
  const item = { ...initial, args: [...initial.args] };
  for (;;) {
    const choice = await pick(item.name, [
      row('save', '$(check) Save Launcher'), row('name', 'Name', item.name), row('mode', 'Command type', modeLabels[item.mode]),
      ...(item.mode !== 'blank' ? [row('command', item.mode === 'executable' ? 'Executable' : 'Shell command', item.command)] : []),
      ...(item.mode === 'executable' ? [row('args', 'Arguments', item.args.map(arg => JSON.stringify(arg)).join(' '))] : []),
      row('location', 'Location', locationLabels[item.location]), row('cwd', 'Working directory', cwdLabels[item.cwd]),
      ...(item.cwd === 'custom' ? [row('directory', 'Directory path', item.directory)] : []),
      row('reuse', 'On launch', item.reuse ? 'Focus an owned terminal if available' : 'Create a new terminal'),
      row('icon', 'Icon', item.iconImage ? `Custom image · fallback ${iconName(item.icon)}` : iconName(item.icon)), row('color', 'Terminal color', item.color || 'Theme default'),
      row('enabled', 'Visibility', item.enabled ? 'Enabled' : 'Hidden')
    ], 'Choose a field to edit, then save');
    if (!choice) return;
    switch (choice) {
      case 'save':
        try { return parseLauncher(item); }
        catch (error) { await vscode.window.showErrorMessage((error as Error).message, { modal: true }); }
        break;
      case 'name': item.name = await input('Launcher name', item.name, 'Enter a display name.', 80) ?? item.name; break;
      case 'mode': {
        const selected = await selection('Command type', modes, modeLabels);
        if (selected && selected.key !== item.mode) {
          item.mode = selected.key;
          if (item.mode === 'blank') item.command = '';
          if (item.mode !== 'executable') item.args = [];
        }
        break;
      }
      case 'command':
        item.command = await input(item.mode === 'shell' ? 'Shell command' : 'Executable', item.command,
          item.mode === 'shell' ? 'Enter one command line for the configured shell. Use environment references for secrets.' : 'Enter a program name or path without surrounding quotes.', 4096) ?? item.command;
        break;
      case 'args': item.args = await argumentsEditor(item.args) ?? item.args; break;
      case 'location': item.location = (await selection('Launch location', locations, locationLabels))?.key ?? item.location; break;
      case 'cwd': {
        const selected = await selection('Working directory', directories, cwdLabels);
        if (selected) {
          item.cwd = selected.key;
          if (item.cwd !== 'custom') item.directory = '';
        }
        break;
      }
      case 'directory':
        item.directory = await input('Directory path', item.directory, 'Enter an absolute directory on the terminal host.', 4096, false, true) ?? item.directory;
        break;
      case 'reuse': item.reuse = !item.reuse; break;
      case 'enabled': item.enabled = !item.enabled; break;
      case 'icon': {
        const choice = await pick('Launcher icon', [
          row('file', '$(file-media) Choose Image File…', `PNG, SVG, JPEG, GIF or WebP up to ${imageLimit / 1024} KiB · saved in settings`),
          ...(item.iconImage ? [row('clear', '$(close) Remove Image')] : []),
          row('sources', '$(link-external) Where to Find Logos…', 'Open a logo source in your browser'),
          separator('Assistant logos'), ...assistants.map(entry => ({ ...row(`i/logo-${entry.id}`, entry.name), iconPath: productIcon(`logo-${entry.id}`) })),
          separator('Built-in icons'), ...codicons.map(icon => row(`i/${icon}`, `$(${icon}) ${icon}`))
        ], 'An image replaces the built-in icon on terminal tabs and in pickers');
        if (choice === 'file') item.iconImage = await chooseImage() ?? item.iconImage;
        else if (choice === 'clear') item.iconImage = '';
        else if (choice === 'sources') await showLogoSources();
        else if (choice) { item.icon = choice.slice(2); item.iconImage = ''; }
        break;
      }
      case 'color':
        item.color = await pick('Terminal icon color', colors.map(color => row(color, color.replace('terminal.ansi', '') || 'Theme default'))) ?? item.color;
        break;
    }
  }
}

async function editLayout(initial: Layout, launchers: Launcher[]): Promise<Layout | undefined> {
  const layout = { ...initial, launchers: [...initial.launchers] };
  const nameOf = (id: string) => launchers.find(item => item.id === id)?.name ?? id;
  for (;;) {
    const choice = await pick(layout.name, [
      row('save', '$(check) Save Layout'), row('name', 'Name', layout.name),
      ...(layout.launchers.length < Math.min(32, launchers.length) ? [row('add', '$(add) Add Launcher')] : []),
      separator('Launch order'),
      ...layout.launchers.map((id, i) => row(`member/${id}`, `${i + 1}. ${nameOf(id)}`, layout.focus === id ? 'Final focus' : ''))
    ], 'Choose a launcher to move, remove or focus it');
    if (!choice) return;
    if (choice === 'save') {
      if (layout.launchers.length) return layout;
      await vscode.window.showErrorMessage('Add at least one launcher before saving.', { modal: true });
    } else if (choice === 'name') {
      layout.name = await input('Layout name', layout.name, 'Enter a display name.', 80) ?? layout.name;
    } else if (choice === 'add') {
      const added = await pick('Add layout member', launchers.filter(item => !layout.launchers.includes(item.id))
        .map(item => row(item.id, item.name, item.enabled ? '' : 'Hidden')));
      if (added) {
        layout.launchers.push(added);
        if (!layout.focus) layout.focus = added;
      }
    } else {
      const member = choice.slice('member/'.length);
      const index = layout.launchers.indexOf(member);
      const op = await pick(nameOf(member), [
        row('focus', 'Focus After Launch'), ...(index > 0 ? [row('up', 'Move Earlier')] : []),
        ...(index < layout.launchers.length - 1 ? [row('down', 'Move Later')] : []), row('remove', 'Remove from Layout')
      ]);
      if (op === 'focus') layout.focus = member;
      if (op === 'remove') {
        layout.launchers.splice(index, 1);
        if (member === layout.focus) layout.focus = layout.launchers[0] ?? '';
      }
      if (op === 'up' || op === 'down') move(layout.launchers, index, op === 'up' ? -1 : 1);
    }
  }
}

function removeLauncher(profile: Profile, id: string) {
  profile.launchers = profile.launchers.filter(launcher => launcher.id !== id);
  for (const layout of profile.layouts) {
    layout.launchers = layout.launchers.filter(item => item !== id);
    if (layout.focus === id) layout.focus = layout.launchers[0] ?? '';
  }
  profile.layouts = profile.layouts.filter(layout => layout.launchers.length);
}

async function launcherMenu(profile: Profile, index: number) {
  const item = profile.launchers[index];
  const op = await pick(item.name, [
    row('edit', 'Edit Launcher'), row('copy', 'Duplicate Launcher'), row('toggle', item.enabled ? 'Hide Launcher' : 'Enable Launcher'),
    ...(index > 0 ? [row('up', 'Move Earlier')] : []), ...(index + 1 < profile.launchers.length ? [row('down', 'Move Later')] : []),
    row('delete', 'Delete Launcher')
  ]);
  if (op === 'edit' || op === 'copy') {
    const copy = op === 'copy';
    const result = await editLauncher(copy ? { ...item, id: randomUUID(), name: `${item.name.slice(0, 75)} Copy` } : item);
    if (!result) return false;
    profile.launchers.splice(index + (copy ? 1 : 0), copy ? 0 : 1, result);
  } else if (op === 'toggle') item.enabled = !item.enabled;
  else if (op === 'up' || op === 'down') move(profile.launchers, index, op === 'up' ? -1 : 1);
  else if (op === 'delete') {
    const affected = profile.layouts.filter(layout => layout.launchers.includes(item.id)).map(layout => layout.name);
    if (!await confirm(`Delete ${item.name}?`, 'Delete', affected.length ?
      `Also removes this member from ${affected.join(', ')}. Empty layouts will be deleted.` : undefined)) return false;
    removeLauncher(profile, item.id);
  } else return false;
  return true;
}

function allowProfileUri(uri: vscode.Uri) {
  if (uri.scheme !== 'file' && uri.scheme !== 'vscode-remote') throw new Error('Choose a file on the local or remote filesystem.');
}

async function importFile(scope: string): Promise<Profile | undefined> {
  const files = await vscode.window.showOpenDialog({ title: 'Import Terminal Launchers profile', canSelectMany: false, filters: { 'JSON profile': ['json'] } });
  if (!files?.length) return;
  allowProfileUri(files[0]);
  if ((await vscode.workspace.fs.stat(files[0])).size > importLimit) throw new Error('Choose a JSON profile smaller than 1 MiB.');
  const preview = importProfile(Buffer.from(await vscode.workspace.fs.readFile(files[0])).toString('utf8'));
  for (;;) {
    const choice = await pick(`Review import · ${scope}`, [
      row('apply', `$(check) Replace ${scope} Profile…`, `${preview.launchers.length} launchers · ${preview.layouts.length} layouts`),
      separator('Launchers'), ...preview.launchers.map((item, i) => row(`l/${i}`, item.name, modeLabels[item.mode], item.command || 'Default shell')),
      separator('Layouts'), ...preview.layouts.map((item, i) => row(`s/${i}`, item.name, `${item.launchers.length} members`))
    ], 'Inspect entries before replacing settings');
    if (!choice) return;
    if (choice === 'apply') {
      if (await confirm(`Replace the entire ${scope.toLowerCase()} profile?`, 'Replace Profile',
        'The imported launchers and layouts will replace the existing list at this scope. Importing does not launch terminals.')) return preview;
    } else {
      const index = Number(choice.slice(2));
      const item = choice.startsWith('l/') ? preview.launchers[index] : preview.layouts[index];
      await vscode.window.showInformationMessage(item.name, { modal: true, detail: JSON.stringify(item, (key, value) =>
        key === 'iconImage' && value ? `(embedded image, ${Math.ceil(value.length * 0.75 / 1024)} KiB)` : value, 2) });
    }
  }
}

async function exportFile(profile: Profile) {
  const file = await vscode.window.showSaveDialog({ title: 'Export Terminal Launchers profile', filters: { 'JSON profile': ['json'] }, saveLabel: 'Export Profile' });
  if (!file) return;
  allowProfileUri(file);
  await vscode.workspace.fs.writeFile(file, Buffer.from(exportProfile(profile), 'utf8'));
}

let managerOpen = false;
export async function manage(): Promise<void> {
  if (managerOpen) return;
  managerOpen = true;
  try { await manager(); }
  finally { managerOpen = false; }
}

async function manager(): Promise<void> {
  let target: 'user' | 'workspace' = layers().workspace != null && vscode.workspace.isTrusted ? 'workspace' : 'user';
  for (;;) {
    const workspaceEnabled = !!(vscode.workspace.workspaceFile || vscode.workspace.workspaceFolders?.length) && vscode.workspace.isTrusted;
    if (!workspaceEnabled) target = 'user';
    const scope = target === 'user' ? 'User' : 'Workspace';
    const title = `Manage Launchers · ${scope}`;
    const before = layers();
    const workspaceKey = vscode.workspace.workspaceFile?.toString() ?? vscode.workspace.workspaceFolders?.[0]?.uri.toString();
    const allowWorkspace = target === 'workspace';
    let profile: Profile | undefined;
    let validationError: string | undefined;
    try { profile = resolveProfile(before.user, before.workspace, allowWorkspace); }
    catch (error) { validationError = (error as Error).message; }
    const actions = [
      ...(profile ? [separator('Launchers'), ...profile.launchers.map((item, i) =>
        ({ ...row(`l/${i}`, item.name, (item.enabled ? '' : 'Hidden · ') + locationLabels[item.location]), iconPath: productIcon(item.icon) })),
      row('add', '$(add) Add Launcher'),
      ...(assistants.some(entry => !profile.launchers.some(item => item.id === entry.id)) ? [row('assistant', '$(add) Add AI Assistant…', 'Claude, Codex, Gemini, Copilot and more')] : []), separator('Layouts'),
      ...profile.layouts.map((item, i) => row(`s/${i}`, `$(layout) ${item.name}`, `${item.launchers.length} launchers`)),
      row('layout', '$(add) Create Layout')] : []),
      separator('Profile'), row('import', '$(cloud-download) Import Profile…', 'Preview JSON'),
      ...(profile ? [row('export', '$(cloud-upload) Export Profile…')] : []),
      ...(workspaceEnabled ? [row('scope', `$(settings-gear) Edit ${allowWorkspace ? 'User' : 'Workspace'} Profile`,
        allowWorkspace ? 'Portable user settings' : 'Overrides the user profile in this workspace')] : []),
      ...(before[target] != null ? [row('reset', allowWorkspace ? 'Remove Workspace Override…' : 'Restore Presets…')] : [])
    ];
    const choice = await pick(title, actions, validationError ?? 'Choose a launcher or layout to manage');
    if (!choice) return;
    if (choice === 'scope') { target = allowWorkspace ? 'user' : 'workspace'; continue; }
    let update: Profile | undefined;
    if (choice === 'reset') {
      if (!await confirm(`Remove the ${scope.toLowerCase()} profile?`, 'Remove Profile',
        allowWorkspace ? 'The user profile will take effect.' : 'User settings will return to the built-in presets.')) continue;
    } else if (choice === 'import') {
      update = await importFile(scope);
      if (!update) continue;
    } else if (profile) {
      if (choice === 'export') { await exportFile(profile); continue; }
      if (choice === 'add') {
        const name = await input('New launcher', '', 'Enter a name for the launcher.', 80);
        if (!name) continue;
        const item = await editLauncher(newLauncher(randomUUID(), name));
        if (!item) continue;
        profile.launchers.push(item);
      } else if (choice === 'assistant') {
        const missing = assistants.filter(entry => !profile?.launchers.some(item => item.id === entry.id));
        const id = await pick('Add AI Assistant', missing.map(entry => ({ ...row(entry.id, entry.name, entry.command,
          'Runs the separately installed CLI. Its toolbar button appears once added.'), iconPath: productIcon(`logo-${entry.id}`) })));
        if (!id) continue;
        profile.launchers.push(assistantLauncher(id));
      } else if (choice.startsWith('l/')) {
        if (!await launcherMenu(profile, Number(choice.slice(2)))) continue;
      } else if (choice === 'layout') {
        if (!profile.launchers.length) { await vscode.window.showErrorMessage('Add a launcher before creating a layout.', { modal: true }); continue; }
        const name = await input('New layout', '', 'Enter a name for the layout.', 80);
        if (!name) continue;
        const layout = await editLayout({ id: randomUUID(), name, launchers: [], focus: '' }, profile.launchers);
        if (!layout) continue;
        profile.layouts.push(layout);
      } else if (choice.startsWith('s/')) {
        const index = Number(choice.slice(2));
        const layout = profile.layouts[index];
        const action = await pick(layout.name, [row('edit', 'Edit Layout'), row('delete', 'Delete Layout')]);
        if (action === 'edit') {
          const edited = await editLayout(layout, profile.launchers);
          if (!edited) continue;
          profile.layouts[index] = edited;
        } else if (action === 'delete' && await confirm(`Delete ${layout.name}?`, 'Delete')) profile.layouts.splice(index, 1);
        else continue;
      }
      update = validateProfile(profile);
    } else continue;
    const current = layers();
    if (JSON.stringify(before) !== JSON.stringify(current) || (allowWorkspace && (!vscode.workspace.isTrusted ||
      workspaceKey !== (vscode.workspace.workspaceFile?.toString() ?? vscode.workspace.workspaceFolders?.[0]?.uri.toString())))) {
      await vscode.window.showWarningMessage('The workspace or profile changed while editing. Review the current profile and retry.', { modal: true });
      continue;
    }
    await vscode.workspace.getConfiguration('terminalLaunchers').update('profile', update,
      allowWorkspace ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global);
  }
}
