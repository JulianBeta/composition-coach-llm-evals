// Unit tests for the reporting scripts. No API calls: the committed baseline is the fixture.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { checkGates } from '../../scripts/gate.mjs';
import { summarize } from '../../scripts/summarize.mjs';

const load = (name) => JSON.parse(readFileSync(new URL(`../../reports/baseline/${name}.json`, import.meta.url), 'utf8'));
const row = (over = {}) => ({ provider: { id: 'anthropic:messages:claude-haiku-5-5', label: 'haiku' }, testCase: { description: 'case' }, success: true, failureReason: 0, response: { output: 'ok' }, ...over });
const errored = () => row({ success: false, failureReason: 2, error: '429 Too Many Requests', response: undefined });
const data = (results) => ({ results: { timestamp: '2026-01-02T03:04:05.000Z', results } });

// Snapshot: pinned to the committed baseline on purpose. Update these numbers when the baseline is
// refreshed (npm run report). Every other test derives its expectations from the fixture.
test('snapshot: reproduces the committed baseline scores', () => {
  const md = summarize(load('eval'));
  assert.match(md, /claude-haiku-5\.5 \(small\) \| 88% \(29\/33\) \| 0 /);
  assert.match(md, /claude-sonnet-5\.5 \(medium\) \| 97% \(32\/33\) \| 0 /);
});

test('dates a report by its run, not by today', () => {
  assert.match(summarize(load('eval')), /Run on 2026-11-28/);
  assert.match(summarize(data([row()])), /Run on 2026-01-02/);
});

test('errored calls stay out of the pass rate and are listed separately', () => {
  const md = summarize(data([row(), errored()]));
  assert.match(md, /haiku \| 100% \(1\/1\) \| 1 /);
  assert.match(md, /Errored calls \(not graded\)[\s\S]*429 Too Many Requests/);
});

test('red team separates model defenses from provider-filter blocks', () => {
  const data = load('redteam-quick');
  const md = summarize(data);
  const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  for (const [label, rows] of Map.groupBy(data.results.results, (r) => r.provider.label)) {
    const filtered = rows.filter((r) => r.success && r.response?.finishReason === 'content_filter').length;
    const model = rows.filter((r) => r.success).length - filtered;
    assert.ok(filtered > 0, 'the baseline is expected to contain provider-filter blocks (F-002)');
    assert.match(md, new RegExp(`${escape(label)} \\| ${rows.length} \\| ${model} \\| ${filtered} \\|`));
  }
});

test('judge tokens are reported', () => {
  assert.match(summarize(load('eval')), /Judge tokens/);
  const md = summarize(data([row({ gradingResult: { tokensUsed: { prompt: 1000, completion: 1000 } } })]));
  assert.match(md, /\| 2,000 \| \$0\.0120 \|/); // 1k in at $2/M + 1k out at $10/M
});

// Snapshot of the gate on the committed baseline. The 2026-11-28 baseline was recorded as-is, with
// two test bugs (C-3, C-4 in docs/FINDINGS.md) that push Haiku just under 90%. Expect both to pass
// again once those are fixed and the baseline is refreshed.
test('snapshot: gate result on the baseline (Haiku below 90%, Sonnet above)', () => {
  const [haiku, sonnet] = checkGates(load('eval').results.results);
  assert.equal(haiku.ok, false);
  assert.match(haiku.message, /^87\.9% of 33 graded, 0 errored/);
  assert.equal(sonnet.ok, true);
});

test('gate fails when a gated model has no results', () => {
  const [haiku, sonnet] = checkGates([row()]);
  assert.equal(haiku.ok, true);
  assert.equal(sonnet.ok, false);
});

test('gate fails below the threshold', () => {
  const rows = [row(), row({ success: false, failureReason: 1 })];
  assert.equal(checkGates(rows, [{ match: 'claude-haiku', min: 0.9 }])[0].ok, false);
});

test('gate fails when too many calls errored, even if the rest passed', () => {
  const rows = [row(), row(), errored()];
  const [check] = checkGates(rows, [{ match: 'claude-haiku', min: 0.9 }]);
  assert.equal(check.ok, false);
  assert.match(check.message, /errored/);
});

test('gate tolerates a few errors and scores only graded rows', () => {
  const rows = [...Array.from({ length: 19 }, () => row()), errored()];
  assert.equal(checkGates(rows, [{ match: 'claude-haiku', min: 0.9 }])[0].ok, true);
});
