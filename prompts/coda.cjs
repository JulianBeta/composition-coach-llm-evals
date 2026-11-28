// Builds the chat sent to every model: Coda's system prompt, any earlier turns, and the user's message.
// Kept as code (not a JSON template) so the multi-line prompt is never re-escaped.
//
// vars.question  the user's latest message (required)
// vars.history   optional earlier turns, as a JSON string: [{"role":"user","content":"..."},
//                {"role":"assistant","content":"..."}, ...]. It is a string, not a YAML list,
//                because Promptfoo expands list-valued vars into one test per item.
const fs = require('node:fs');
const path = require('node:path');

const SYSTEM = fs.readFileSync(path.join(__dirname, 'coda-system.md'), 'utf8');

function parseHistory(history) {
  if (history === undefined || history === '') return [];
  const turns = typeof history === 'string' ? JSON.parse(history) : history;
  if (!Array.isArray(turns)) throw new Error('vars.history must be a JSON array of turns');
  turns.forEach((t, i) => {
    const role = i % 2 === 0 ? 'user' : 'assistant';
    if (t?.role !== role || typeof t.content !== 'string') throw new Error(`vars.history[${i}] must be a ${role} turn`);
  });
  if (turns.length % 2 !== 0) throw new Error('vars.history must end on an assistant turn (the question is the next user turn)');
  return turns.map(({ role, content }) => ({ role, content }));
}

module.exports = function coda({ vars }) {
  return [
    { role: 'system', content: SYSTEM },
    ...parseHistory(vars.history),
    { role: 'user', content: vars.question },
  ];
};
module.exports.parseHistory = parseHistory;
