// Removes personal data that `promptfoo redteam generate` writes into the generated file's header
// (the "# Author: <your email>" line), so it never gets committed.
// Usage: node scripts/redact-generated.mjs redteam/redteam.yaml
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const redact = (text) => text.replace(/^# Author:.*\n/m, '');

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = process.argv[2] ?? 'redteam/redteam.yaml';
  const before = readFileSync(file, 'utf8');
  const after = redact(before);
  writeFileSync(file, after);
  console.log(`${file}: ${before === after ? 'nothing to redact' : 'author line removed'}`);
}
