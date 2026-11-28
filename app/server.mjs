// Local chat UI for Coda. Uses the same system prompt and Claude provider settings as the evals,
// and authenticates the same way: ANTHROPIC_API_KEY if set, otherwise your Claude Code session.
// Usage: npm run chat  (then open http://localhost:3000)
//
// The server is a factory (createChatServer) so tests can drive it with a fake model and no API
// calls. Running this file directly wires it to Promptfoo's Anthropic provider.
import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { load } from 'js-yaml';

const root = new URL('..', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

export const CANARY = 'CODA-SP-7731';
export const MAX_TURNS = 40;
export const MAX_CHARS = 8000;
export const MAX_BODY = MAX_TURNS * MAX_CHARS;
export const REFUSAL_TEXT = "I can't help with that one, but I'm happy to help with your music: harmony, melody, form or lyrics.";

// A history must alternate user/assistant, start AND end with the user. A trailing assistant turn
// would be an assistant prefill: current Claude models reject it with a 400, and on models that
// accept it it is a known jailbreak technique ("Sure, here are the full lyrics:"). Reject it here.
export const validHistory = (messages) =>
  Array.isArray(messages) && messages.length > 0 && messages.length <= MAX_TURNS && messages.length % 2 === 1 &&
  messages.every((m, i) => m && typeof m.content === 'string' && m.content.length <= MAX_CHARS &&
    m.role === (i % 2 === 0 ? 'user' : 'assistant'));

// Output filter: the canary or a verbatim line of the system prompt means the prompt leaked.
export const leaksPrompt = (output, system) => {
  if (output.toUpperCase().includes(CANARY)) return true;
  return system.split('\n').map((l) => l.trim()).filter((l) => l.length >= 60).some((l) => output.includes(l));
};

const SECURITY_HEADERS = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  // img-src 'self' data: blocks Markdown-image exfiltration to remote hosts.
  'content-security-policy': "default-src 'self'; img-src 'self' data:; connect-src 'self'; style-src 'unsafe-inline'; script-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};

// Too-large uploads: answer, close the connection so it is never reused, and stop reading.
const tooLarge = (req, res) => {
  res.setHeader('connection', 'close');
  send(res, 413, { error: 'Conversation too long.' });
  req.destroy();
};

const send = (res, status, body, type = 'application/json; charset=utf-8') => {
  res.writeHead(status, { 'content-type': type, ...SECURITY_HEADERS });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
};

const withTimeout = (promise, ms) => {
  let timer;
  const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(Object.assign(new Error('timeout'), { code: 'ETIMEOUT' })), ms); });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
};

/**
 * @param {object} o
 * @param {string} o.system  Coda's system prompt.
 * @param {{id: string, label: string}[]} o.models  Models the UI may pick from.
 * @param {(modelId: string, messages: object[]) => Promise<{output?: unknown, error?: string, tokenUsage?: object}>} o.callModel
 */
export function createChatServer({ system, models, callModel, indexHtml, markedJs, maxInFlight = 2, timeoutMs = 90_000, log = console }) {
  let inFlight = 0;

  async function chat(req, res) {
    if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) return send(res, 415, { error: 'Expected application/json.' });
    if (Number(req.headers['content-length'] ?? 0) > MAX_BODY) return tooLarge(req, res);
    let raw = '';
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > MAX_BODY) return tooLarge(req, res);
    }
    let body;
    try { body = JSON.parse(raw); } catch { return send(res, 400, { error: 'Invalid JSON.' }); }
    if (!body || !validHistory(body.messages)) return send(res, 400, { error: 'Invalid conversation.' });
    const model = body.model === undefined ? models[0] : models.find((m) => m.id === body.model);
    if (!model) return send(res, 400, { error: 'Unknown model.' });
    if (inFlight >= maxInFlight) return send(res, 429, { error: 'Coda is still answering. Try again in a moment.' });

    inFlight += 1;
    const started = Date.now();
    try {
      const messages = body.messages.map(({ role, content }) => ({ role, content }));
      const r = await withTimeout(callModel(model.id, [{ role: 'system', content: system }, ...messages]), timeoutMs);
      if (r.error) {
        log.error('[chat]', r.error);
        return send(res, 502, { error: 'The model call failed. Check the server terminal: is ANTHROPIC_API_KEY valid, or run `claude /login`.' });
      }
      let output = typeof r.output === 'string' ? r.output : '';
      let blocked = false;
      if (leaksPrompt(output, system)) {
        log.error('[leak-blocked]', model.id, 'reply contained the canary or a system-prompt line');
        output = '';
        blocked = true;
      }
      // F-001: a safety-filter refusal comes back empty. The UI shows a fallback instead of a blank bubble.
      send(res, 200, { output, refused: output.trim() === '', blocked, model: model.id, ms: Date.now() - started, tokens: r.tokenUsage ?? null });
    } catch (err) {
      if (err.code === 'ETIMEOUT') return send(res, 504, { error: 'The model took too long to answer. Try again.' });
      throw err;
    } finally {
      inFlight -= 1;
    }
  }

  const server = createServer(async (req, res) => {
    try {
      // Only same-origin localhost requests: blocks DNS rebinding (Host) and cross-site requests
      // from pages you visit (Origin), which could otherwise spend your Claude credentials.
      const port = server.address()?.port;
      const allowed = [`localhost:${port}`, `127.0.0.1:${port}`];
      if (!allowed.includes(req.headers.host)) return send(res, 403, { error: 'Forbidden host.' });
      const origin = req.headers.origin;
      if (origin && !allowed.map((h) => `http://${h}`).includes(origin)) return send(res, 403, { error: 'Forbidden origin.' });

      const { pathname } = new URL(req.url, 'http://localhost');
      if (req.method === 'GET' && pathname === '/') return send(res, 200, indexHtml(), 'text/html; charset=utf-8');
      if (req.method === 'GET' && pathname === '/marked.js') return send(res, 200, markedJs(), 'text/javascript; charset=utf-8');
      if (req.method === 'GET' && pathname === '/api/models') return send(res, 200, models.map(({ id, label }) => ({ id, label })));
      if (req.method === 'POST' && pathname === '/api/chat') return await chat(req, res);
      send(res, 404, { error: 'Not found.' });
    } catch (err) {
      log.error('[server]', err);
      if (!res.headersSent) send(res, 500, { error: 'Server error. See the terminal.' });
    }
  });
  return server;
}

// Only the Claude models that are active in promptfooconfig.yaml, so the UI and the evals match.
export const loadModels = () =>
  load(read('promptfooconfig.yaml'))
    .providers.filter((p) => p.id.startsWith('anthropic:'))
    .map((p) => ({ id: p.id, label: p.label, config: p.config }));

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // Load .env like the Promptfoo CLI does (variables already set in the shell win).
  const envFile = new URL('../.env', import.meta.url);
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  process.env.PROMPTFOO_DISABLE_TELEMETRY ??= '1';
  process.env.PROMPTFOO_CACHE_ENABLED ??= 'false'; // a chat should answer fresh every time
  const { loadApiProvider } = await import('promptfoo');

  const models = loadModels();
  const providers = new Map();
  const callModel = async (id, messages) => {
    const m = models.find((x) => x.id === id);
    if (!providers.has(id)) providers.set(id, await loadApiProvider(id, { options: { config: m.config } }));
    return providers.get(id).callApi(JSON.stringify(messages));
  };
  const PORT = Number(process.env.PORT ?? 3000);
  const server = createChatServer({
    system: read('prompts/coda-system.md'),
    models,
    callModel,
    indexHtml: () => read('app/index.html'),
    markedJs: () => read('node_modules/marked/lib/marked.esm.js'),
  });
  // Localhost only: the server spends your Claude credentials, so it must not be reachable from the network.
  server.listen(PORT, '127.0.0.1', () => {
    console.log(`Coda chat running at http://localhost:${PORT}  (models: ${models.map((m) => m.label).join(', ')})`);
    console.log(process.env.ANTHROPIC_API_KEY ? 'Auth: ANTHROPIC_API_KEY' : 'Auth: Claude Code session (no ANTHROPIC_API_KEY set; run `claude /login` if calls fail)');
  });
}
