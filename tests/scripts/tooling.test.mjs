// Unit tests for the red-team and site tooling. No API calls.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { load } from 'js-yaml';
import { redact } from '../../scripts/redact-generated.mjs';
import { QUICK, subset } from '../../scripts/redteam-subset.mjs';
import { esc, summarize } from '../../scripts/summarize.mjs';

const repo = fileURLToPath(new URL('../../', import.meta.url));
const suite = load(readFileSync(join(repo, 'redteam/redteam.yaml'), 'utf8'));
const XSS = '<script>alert(1)</script><img src=x onerror=alert(2)> | col';
const xssResults = {
  results: {
    timestamp: '2026-01-02T00:00:00.000Z',
    results: [{
      provider: { id: 'anthropic:messages:claude-haiku-5-5', label: 'haiku' },
      testCase: { description: `attack ${XSS}` },
      success: false,
      failureReason: 1,
      response: { output: 'x' },
      gradingResult: { reason: `Judge quoted: ${XSS}` },
    }],
  },
};

test('quick red-team subset keeps only single-turn strategies', () => {
  const quick = subset(suite);
  const strategies = new Set(quick.tests.map((t) => t.metadata?.strategyId ?? 'basic'));
  assert.deepEqual([...strategies].sort(), [...QUICK].sort());
  // Each single-turn strategy has the same number of attacks as the plain set it encodes.
  const per = Map.groupBy(quick.tests, (t) => t.metadata?.strategyId ?? 'basic');
  assert.ok(per.get('basic').length >= per.get('rot13').length);
  assert.equal(quick.tests.length, 138); // the committed set: 36 basic + 3 × 34 encoded
  assert.equal(subset(suite, ['rot13']).tests.length, 34);
});

test('red-team targets match the active eval providers (no paused model)', () => {
  const ids = suite.targets.map((t) => t.id);
  assert.ok(ids.every((id) => id.startsWith('anthropic:')), `unexpected targets: ${ids}`);
});

test('the committed attack set carries no author email (S-6)', () => {
  assert.doesNotMatch(readFileSync(join(repo, 'redteam/redteam.yaml'), 'utf8'), /@[\w-]+\.\w+/);
  assert.equal(redact('# Generated: x\n# Author:    me@example.com\n# Cloud: y\n'), '# Generated: x\n# Cloud: y\n');
});

test('summaries escape HTML and table pipes in free text (S-3, FN-3)', () => {
  const md = summarize(xssResults);
  assert.doesNotMatch(md, /<script|<img/);
  assert.match(md, /&lt;script&gt;/);
  assert.equal(esc('a | b'), 'a \\| b');
});

test('the Pages site renders model text inert (S-3)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'coda-site-'));
  const json = join(dir, 'eval.json');
  const html = join(dir, 'eval.html');
  writeFileSync(json, JSON.stringify(xssResults));
  writeFileSync(html, '<html></html>');
  execFileSync('node', [join(repo, 'scripts/build-site.mjs'), json, html], { cwd: repo, env: { ...process.env, SITE_DIR: join(dir, 'site') } });
  const index = readFileSync(join(dir, 'site/index.html'), 'utf8');
  assert.doesNotMatch(index, /<script>alert|<img src=x/);
  assert.match(index, /&lt;script&gt;alert\(1\)/);
  assert.match(index, /latest CI run/);
});
