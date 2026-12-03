// Reads the central directory of a packaged VSIX and fails unless it holds exactly the expected files.
const fs = require('node:fs');

const file = process.argv[2];
if (!file) throw new Error('Usage: node scripts/check-package.cjs <file.vsix>');
const zip = fs.readFileSync(file);
const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
if (end < 0) throw new Error(`${file} is not a ZIP archive.`);
const count = zip.readUInt16LE(end + 10);
let offset = zip.readUInt32LE(end + 16);
const names = [];
for (let i = 0; i < count; i++) {
  if (zip.readUInt32LE(offset) !== 0x02014b50) throw new Error('Malformed central directory.');
  const nameLength = zip.readUInt16LE(offset + 28);
  const extraLength = zip.readUInt16LE(offset + 30);
  const commentLength = zip.readUInt16LE(offset + 32);
  names.push(zip.toString('utf8', offset + 46, offset + 46 + nameLength));
  offset += 46 + nameLength + extraLength + commentLength;
}

const expected = [
  '[Content_Types].xml',
  'extension.vsixmanifest',
  'extension/changelog.md',
  'extension/LICENSE.txt',
  'extension/readme.md',
  'extension/media/icon.png',
  'extension/out/extension.js',
  'extension/out/launch.js',
  'extension/out/manage.js',
  'extension/out/model.js',
  'extension/package.json',
  'extension/THIRD_PARTY_NOTICES.md',
  ...require('../out/catalog').assistants.flatMap(({ id }) => [`extension/media/logos/${id}-dark.svg`, `extension/media/logos/${id}-light.svg`]),
  ...['catalog', 'icons'].map(name => `extension/out/${name}.js`),
];
const actual = [...names].sort();
const missing = expected.filter(name => !actual.includes(name));
const extra = actual.filter(name => !expected.includes(name));
for (const name of actual) console.log(name);
if (missing.length || extra.length) {
  console.error(`Missing: ${missing.join(', ') || 'none'}\nUnexpected: ${extra.join(', ') || 'none'}`);
  process.exit(1);
}
const size = fs.statSync(file).size;
console.log(`OK: ${actual.length} entries, ${(size / 1024).toFixed(1)} KiB`);
