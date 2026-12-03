// Regenerates media/logos from the @lobehub/icons-static-svg package (MIT).
// Usage: node scripts/build-logos.cjs <path-to-package>/icons
// Single-colour sources use currentColor; VS Code shows toolbar SVGs as images, so each logo gets
// an explicit colour for dark and light themes.
const fs = require('node:fs');
const path = require('node:path');

const sources = {
  claude: 'claude-color', codex: 'openai', gemini: 'gemini-color', copilot: 'githubcopilot',
  cursor: 'cursor', opencode: 'opencode', qwen: 'qwen-color', amp: 'amp-color', kimi: 'kimi-color',
};
const themes = { dark: '#e8e8e8', light: '#424242' };
const input = process.argv[2];
if (!input) throw new Error('Usage: node scripts/build-logos.cjs <icons directory>');
const output = path.join(__dirname, '..', 'media', 'logos');
fs.mkdirSync(output, { recursive: true });
for (const [id, name] of Object.entries(sources)) {
  const svg = fs.readFileSync(path.join(input, `${name}.svg`), 'utf8')
    .replace(/ height="1em"/, ' height="24"').replace(/ width="1em"/, ' width="24"')
    .replace(/ style="[^"]*"/, '');
  if (/<script|on[a-z]+=|href=/i.test(svg)) throw new Error(`${name}.svg contains active content.`);
  for (const [theme, colour] of Object.entries(themes)) {
    fs.writeFileSync(path.join(output, `${id}-${theme}.svg`), `${svg.replaceAll('currentColor', colour).trim()}\n`);
  }
}
console.log(`Wrote ${Object.keys(sources).length * 2} files to ${output}`);
