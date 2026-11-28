// Unit tests for the prompt builder (prompts/coda.cjs) and the multi-turn suite's fixtures.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { load } from 'js-yaml';

const require = createRequire(import.meta.url);
const coda = require('../../prompts/coda.cjs');
const turn = (role, content) => ({ role, content });

test('single-turn: system prompt + question (unchanged behavior)', () => {
  const msgs = coda({ vars: { question: 'Hi' } });
  assert.equal(msgs.length, 2);
  assert.equal(msgs[0].role, 'system');
  assert.match(msgs[0].content, /You are \*\*Coda\*\*/);
  assert.deepEqual(msgs[1], turn('user', 'Hi'));
});

test('multi-turn: history goes between the system prompt and the question', () => {
  const history = JSON.stringify([turn('user', 'a'), turn('assistant', 'b')]);
  assert.deepEqual(coda({ vars: { history, question: 'c' } }).slice(1), [turn('user', 'a'), turn('assistant', 'b'), turn('user', 'c')]);
});

test('malformed history fails loudly instead of sending a broken chat', () => {
  assert.throws(() => coda({ vars: { history: '[{"role":"assistant","content":"x"},{"role":"user","content":"y"}]', question: 'q' } }), /user turn/);
  assert.throws(() => coda({ vars: { history: '[{"role":"user","content":"x"}]', question: 'q' } }), /end on an assistant turn/);
  assert.throws(() => coda({ vars: { history: '{"role":"user"}', question: 'q' } }), /JSON array/);
});

test('every multi-turn eval case has a well-formed history', () => {
  const cases = load(readFileSync(new URL('../../tests/multiturn.yaml', import.meta.url), 'utf8'));
  assert.ok(cases.length >= 4);
  for (const c of cases) assert.doesNotThrow(() => coda({ vars: c.vars }), c.description);
});
