// AI coding assistants with a bundled logo and a fixed toolbar command. Each one runs a separately
// installed CLI; the extension never installs it. Logos are their owners' trademarks (see THIRD_PARTY_NOTICES.md).
export interface Assistant {
  id: string;
  name: string;
  command: string;
  guide: string;
}

export const assistants: readonly Assistant[] = [
  { id: 'claude', name: 'Claude', command: 'claude', guide: 'https://code.claude.com/docs/en/setup' },
  { id: 'codex', name: 'Codex', command: 'codex', guide: 'https://developers.openai.com/codex/cli/' },
  { id: 'gemini', name: 'Gemini', command: 'gemini', guide: 'https://github.com/google-gemini/gemini-cli' },
  { id: 'copilot', name: 'Copilot', command: 'copilot', guide: 'https://docs.github.com/copilot/how-tos/set-up/install-copilot-cli' },
  { id: 'cursor', name: 'Cursor', command: 'cursor-agent', guide: 'https://cursor.com/cli' },
  { id: 'opencode', name: 'opencode', command: 'opencode', guide: 'https://opencode.ai/docs/' },
  { id: 'qwen', name: 'Qwen Code', command: 'qwen', guide: 'https://github.com/QwenLM/qwen-code' },
  { id: 'amp', name: 'Amp', command: 'amp', guide: 'https://ampcode.com/manual' },
  { id: 'kimi', name: 'Kimi', command: 'kimi', guide: 'https://github.com/MoonshotAI/kimi-cli' },
];

export const logoIcons = assistants.map(item => `logo-${item.id}`);

/** Toolbar command IDs in toolbar order: assistants, then the blank terminal. */
export const presetIds = [...assistants.map(item => item.id), 'terminal'];

export function assistantFor(command: string): Assistant | undefined {
  return assistants.find(item => item.command === command.trim());
}
