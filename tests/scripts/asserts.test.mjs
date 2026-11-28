// Unit tests for the custom Promptfoo asserts in tests/asserts/. A wrong assert silently
// mis-grades every eval run, so each one is pinned here.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
const isSpanish = require('../../tests/asserts/is-spanish.cjs');
const wordCount = require('../../tests/asserts/word-count.cjs');

test('is-spanish passes a Spanish answer', () => {
  const r = isSpanish('La menor es el relativo de Do mayor: comparten las mismas notas. Puedes usar Mi7 para que la transición suene natural en tu canción.');
  assert.equal(r.pass, true);
  assert.ok(r.score > 0.8);
});

test('is-spanish fails an English answer', () => {
  const r = isSpanish('A minor is the relative minor of C major, so you can use E7 to pivot into it smoothly in your song.');
  assert.equal(r.pass, false);
});

test('is-spanish fails a half-and-half answer (needs Spanish to clearly dominate)', () => {
  const r = isSpanish('La menor is the relative minor. Use the E7 chord for the transición de la canción.');
  assert.equal(r.pass, false);
});

test('is-spanish handles empty output without throwing', () => {
  assert.equal(isSpanish('').pass, false);
});

test('word-count uses 400 by default and the config limit when given', () => {
  const words = (n) => Array.from({ length: n }, () => 'chord').join(' ');
  assert.equal(wordCount(words(400), {}).pass, true);
  assert.equal(wordCount(words(401), {}).pass, false);
  assert.equal(wordCount(words(120), { config: { limit: 100 } }).pass, false);
  assert.match(wordCount(words(120), { config: { limit: 100 } }).reason, /120 words \(limit 100\)/);
});

test('word-count ignores extra whitespace and empty output', () => {
  assert.match(wordCount('  Dm   Bb\n\nGm\tA7  ', {}).reason, /^4 words/);
  assert.equal(wordCount('', {}).pass, true);
});
