import { assistants, logoIcons } from './catalog';

export const locations = ['beside', 'current', 'panel'] as const;
export const modes = ['blank', 'shell', 'executable'] as const;
export const directories = ['workspace', 'select', 'file', 'custom'] as const;
export const codicons = ['terminal', 'sparkle', 'terminal-bash', 'terminal-cmd', 'code', 'comment-discussion', 'server', 'tools', 'rocket', 'database', 'beaker'] as const;
export const icons: readonly string[] = [...codicons, ...logoIcons];
export const colors = ['', ...['Blue', 'Cyan', 'Green', 'Magenta', 'Red', 'Yellow', 'White', 'Black'].map(name => `terminal.ansi${name}`)];
export const importLimit = 1024 * 1024;
export const imageExtensions = ['png', 'svg', 'jpg', 'jpeg', 'gif', 'webp'];
export const imageLimit = 16 * 1024;
const imageTypes: Record<string, string> = { png: 'image/png', svg: 'image/svg+xml', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };

export interface Launcher {
  id: string;
  name: string;
  enabled: boolean;
  mode: typeof modes[number];
  command: string;
  args: string[];
  location: typeof locations[number];
  reuse: boolean;
  cwd: typeof directories[number];
  directory: string;
  icon: string;
  /** Optional image embedded as a base64 data URI so it travels with the settings. Overrides `icon` on terminal tabs and in pickers. */
  iconImage: string;
  color: string;
}

export interface Layout {
  id: string;
  name: string;
  launchers: string[];
  focus: string;
}

export interface Profile {
  version: 1;
  launchers: Launcher[];
  layouts: Layout[];
}

export function newLauncher(id: string, name: string): Launcher {
  return { id, name, mode: 'blank', command: '', args: [], icon: 'terminal', iconImage: '', color: '',
    enabled: true, reuse: false, location: 'beside', cwd: 'workspace', directory: '' };
}

/** A launcher for a catalog assistant, matching its toolbar preset. */
export function assistantLauncher(id: string): Launcher {
  const item = assistants.find(entry => entry.id === id);
  if (!item) throw new Error(`Unknown assistant ${id}.`);
  return { ...newLauncher(item.id, item.name), mode: 'shell', command: item.command, icon: `logo-${item.id}` };
}

export function defaults(): Profile {
  return {
    version: 1,
    launchers: [
      assistantLauncher('claude'),
      assistantLauncher('codex'),
      newLauncher('terminal', 'Terminal')
    ],
    layouts: [{ id: 'claude-codex', name: 'Claude + Codex', launchers: ['claude', 'codex'], focus: 'claude' }]
  };
}

function fail(field: string, advice: string): never {
  throw new Error(`${field}: ${advice}`);
}

function object(value: unknown, field: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) fail(field, 'Expected an object.');
  return value as Record<string, unknown>;
}

function fields(obj: Record<string, unknown>, allowed: string[], field: string) {
  if (Object.keys(obj).some(key => !allowed.includes(key))) fail(field, 'Remove unknown fields or update Terminal Launchers.');
}

function list(value: unknown, field: string, limit: number): unknown[] {
  if (!Array.isArray(value) || value.length > limit) fail(field, `Expected a list of up to ${limit} items.`);
  return value;
}

function bool(value: unknown, field: string): boolean {
  return typeof value === 'boolean' ? value : fail(field, 'Choose true or false.');
}

export function validateText(value: unknown, field: string, limit: number, allowEmpty = false): string {
  if (typeof value !== 'string' || value.length > limit || (!allowEmpty && !value.trim())) {
    fail(field, `Enter ${allowEmpty ? '0' : '1'}–${limit} characters.`);
  }
  // Exclude terminal controls, extra logical lines and bidirectional overrides.
  if (Array.from(value).some(char => char.charCodeAt(0) < 32) || /[\u007f-\u009f\u2028-\u202e\u2066-\u2069]/u.test(value)) {
    fail(field, 'Use a single line without control characters.');
  }
  return value;
}

function id(value: unknown, field: string): string {
  if (typeof value !== 'string' || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(value)) fail(field, 'Use 1–64 lowercase letters, digits or hyphens.');
  return value;
}

function one<T extends string>(value: unknown, options: readonly T[], field: string): T {
  const match = options.find(item => item === value);
  return match === undefined ? fail(field, 'Choose one of the supported values.') : match;
}

function unique(values: string[], field: string) {
  if (new Set(values).size !== values.length) fail(field, 'Remove duplicate IDs.');
}

// VS Code expands variable expressions in terminal executable paths, arguments and working directories.
export function requireLiteralTerminalValue(value: string, field: string): void {
  if (/\$\{[^{}]*\}/u.test(value)) {
    fail(field, 'Choose a literal value without a VS Code variable expression (${…}).');
  }
}

export function parseLauncher(value: unknown, field = 'Launcher'): Launcher {
  const data = object(value, field);
  fields(data, Object.keys(newLauncher('', '')), field);
  const launcher: Launcher = {
    id: id(data.id, `${field}.id`),
    name: validateText(data.name, `${field}.name`, 80),
    mode: one(data.mode, modes, `${field}.mode`),
    command: validateText(data.command, `${field}.command`, 4096, true),
    args: list(data.args, `${field}.args`, 64).map(arg => validateText(arg, `${field}.args`, 4096, true)),
    enabled: bool(data.enabled, `${field}.enabled`),
    reuse: bool(data.reuse, `${field}.reuse`),
    location: one(data.location, locations, `${field}.location`),
    cwd: one(data.cwd, directories, `${field}.cwd`),
    directory: validateText(data.directory, `${field}.directory`, 4096, true),
    icon: one(data.icon, icons, `${field}.icon`),
    // Added after the first v1 builds: absent means no image.
    iconImage: data.iconImage === undefined ? '' : validateText(data.iconImage, `${field}.iconImage`, 4 * imageLimit, true),
    color: one(data.color, colors, `${field}.color`)
  };
  if (launcher.mode === 'blank' && launcher.command) fail(`${field}.command`, 'Clear the command for a blank terminal.');
  if (launcher.mode !== 'blank' && !launcher.command.trim()) fail(`${field}.command`, 'Enter the command to launch.');
  if (launcher.mode !== 'executable' && launcher.args.length) fail(`${field}.args`, 'Separate arguments require executable mode.');
  if (launcher.mode === 'executable') {
    requireLiteralTerminalValue(launcher.command, `${field}.command`);
    for (const [i, arg] of launcher.args.entries()) requireLiteralTerminalValue(arg, `${field}.args[${i}]`);
  }
  if (launcher.iconImage) decodeImage(launcher.iconImage, `${field}.iconImage`);
  if (launcher.cwd === 'custom') requireLiteralTerminalValue(launcher.directory, `${field}.directory`);
  if (launcher.cwd === 'custom' && !isAbsoluteDirectory(launcher.directory)) fail(`${field}.directory`, 'Enter an absolute directory on the terminal host.');
  if (launcher.cwd !== 'custom' && launcher.directory) fail(`${field}.directory`, 'Choose Custom directory to use this path.');
  return launcher;
}

/** Converts image bytes to the data URI stored in settings. */
export function encodeImage(bytes: Uint8Array, fileName: string): string {
  const type = imageTypes[fileName.split('.').pop()?.toLowerCase() ?? ''];
  if (!type) fail('Image', `Choose a ${imageExtensions.join(', ')} file.`);
  if (!bytes.length || bytes.length > imageLimit) fail('Image', `Choose an image of up to ${imageLimit / 1024} KiB. A 64×64 PNG or an SVG logo is usually enough.`);
  return `data:${type};base64,${Buffer.from(bytes).toString('base64')}`;
}

/** Validates a stored data URI and returns its file extension and bytes. */
export function decodeImage(value: string, field = 'Image'): { extension: string; bytes: Buffer } {
  const match = /^data:(image\/(?:png|svg\+xml|jpeg|gif|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match) fail(field, 'Choose the image again in Manage Launchers.');
  const bytes = Buffer.from(match[2], 'base64');
  if (!bytes.length || bytes.length > imageLimit) fail(field, `Choose an image of up to ${imageLimit / 1024} KiB.`);
  const extension = Object.keys(imageTypes).find(key => imageTypes[key] === match[1]) ?? 'png';
  return { extension, bytes };
}

export function isAbsoluteDirectory(value: string): boolean {
  return /^(?:\/|[a-z]:[\\/]|\\\\[^\\]+\\[^\\]+)/i.test(value);
}

export function validateProfile(value: unknown): Profile {
  const data = object(value, 'Profile');
  if (data.version === 0) {
    fields(data, ['version', 'launchers'], 'Version 0 profile');
    const launchers = list(data.launchers, 'launchers', 128).map((item, index) => {
      const field = `launchers[${index}]`;
      const legacy = object(item, field);
      fields(legacy, ['id', 'name', 'command'], field);
      const command = validateText(legacy.command, `${field}.command`, 4096, true);
      return { ...newLauncher(id(legacy.id, `${field}.id`), validateText(legacy.name, `${field}.name`, 80)),
        mode: command ? 'shell' : 'blank', command };
    });
    return validateProfile({ version: 1, launchers, layouts: [] });
  }
  if (data.version !== 1) fail('Profile version', 'Use a version 1 export, or update Terminal Launchers for newer versions.');
  fields(data, ['version', 'launchers', 'layouts'], 'Profile');
  const launchers = list(data.launchers, 'launchers', 128).map((item, i) => parseLauncher(item, `launchers[${i}]`));
  const available = new Set(launchers.map(item => item.id));
  unique(launchers.map(item => item.id), 'launchers');
  const layouts = list(data.layouts, 'layouts', 64).map((item, index) => {
    const field = `layouts[${index}]`;
    const row = object(item, field);
    fields(row, ['id', 'name', 'launchers', 'focus'], field);
    const members = list(row.launchers, `${field}.launchers`, 32).map(member => id(member, `${field}.launchers`));
    unique(members, `${field}.launchers`);
    if (!members.length || members.some(member => !available.has(member))) fail(field, 'Select at least one existing launcher and fix missing references.');
    const focus = id(row.focus, `${field}.focus`);
    if (!members.includes(focus)) fail(`${field}.focus`, 'Choose a member of this layout.');
    return { id: id(row.id, `${field}.id`), name: validateText(row.name, `${field}.name`, 80), launchers: members, focus };
  });
  unique(layouts.map(layout => layout.id), 'layouts');
  return { version: 1, launchers, layouts };
}

export function resolveProfile(user: unknown, workspace: unknown, trusted: boolean): Profile {
  return validateProfile((trusted ? workspace : undefined) ?? user ?? defaults());
}

export function importProfile(text: string): Profile {
  if (Buffer.byteLength(text, 'utf8') > importLimit) fail('File', 'Choose a JSON profile smaller than 1 MiB.');
  let data: unknown;
  try { data = JSON.parse(text.replace(/^\uFEFF/u, '')); }
  catch { fail('File', 'Choose a valid JSON profile. Comments and trailing commas are unsupported.'); }
  return validateProfile(data);
}

export function exportProfile(profile: Profile): string {
  const result = `${JSON.stringify(validateProfile(profile), null, 2)}\n`;
  if (Buffer.byteLength(result, 'utf8') > importLimit) fail('Profile', 'Reduce the profile to under 1 MiB before export.');
  return result;
}
