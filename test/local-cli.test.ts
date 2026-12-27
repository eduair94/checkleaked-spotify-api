import { describe, expect, it } from 'vitest';
import { bridge, help, keyFromEnv, keyProblem, type LocalApp } from '../src/local-cli.js';

const app: LocalApp = {
  name: 'demo-api',
  version: '1.2.3',
  title: 'Demo API',
  mcpUrl: 'https://demo.test/mcp',
  usageUrl: 'https://demo.test/usage',
  keyHeader: 'x-api-key',
  keyEnv: ['DEMO_KEY', 'OLD_DEMO_KEY'],
  keyUrl: 'https://demo.test/pricing',
};

type Handler = (message: any, init: RequestInit) => Response | Promise<Response>;

const json = (body: unknown, init?: ResponseInit) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' }, ...init });

/** Run the bridge over these input chunks and return the messages the app reads. */
async function run(chunks: Array<string | Uint8Array>, handler: Handler, timeoutMs?: number) {
  const written: any[] = [];
  const calls: Array<{ message: any; init: RequestInit }> = [];
  async function* input() {
    for (const chunk of chunks) {
      yield chunk;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }
  await bridge({
    url: app.mcpUrl,
    headers: { 'x-api-key': 'k' },
    input: input(),
    write: (line) => written.push(JSON.parse(line)),
    timeoutMs,
    fetch: async (_url, init) => {
      const message = JSON.parse(init.body as string);
      calls.push({ message, init });
      return handler(message, init);
    },
  });
  return { written, calls };
}

const line = (message: unknown) => `${JSON.stringify(message)}\n`;
const call = (id: number) => ({ jsonrpc: '2.0', id, method: 'tools/call', params: { name: 'x' } });

describe('local MCP bridge', () => {
  it('sends the handshake first and keeps the session and the protocol version', async () => {
    const start = line({ jsonrpc: '2.0', id: 1, method: 'initialize' }) + line({ jsonrpc: '2.0', method: 'notifications/initialized' }) + line(call(2));
    const { written, calls } = await run([start], async (message) => {
      if (message.method === 'initialize') {
        await new Promise((resolve) => setTimeout(resolve, 20));
        return json({ jsonrpc: '2.0', id: 1, result: { protocolVersion: '2025-06-18' } }, { headers: { 'content-type': 'application/json', 'mcp-session-id': 's1' } });
      }
      if (message.id === undefined) return new Response(null, { status: 202 });
      return json({ jsonrpc: '2.0', id: message.id, result: { ok: true } });
    });
    expect(calls.map((c) => c.message.method)).toEqual(['initialize', 'notifications/initialized', 'tools/call']);
    expect(calls[2]!.init.headers).toMatchObject({ 'x-api-key': 'k', 'mcp-session-id': 's1', 'mcp-protocol-version': '2025-06-18' });
    expect(calls[2]!.init.redirect).toBe('error');
    expect(written.map((m) => m.id)).toEqual([1, 2]);
  });

  it('joins a message cut in the middle of a character and keeps U+2028 inside it', async () => {
    const bytes = new TextEncoder().encode(line({ ...call(1), params: { q: 'ñandú\u2028fin' } }).replace('\\u2028', '\u2028'));
    const cut = bytes.indexOf(0xc3) + 1;
    const { calls } = await run([bytes.slice(0, cut), bytes.slice(cut)], (m) => json({ jsonrpc: '2.0', id: m.id, result: {} }));
    expect(calls).toHaveLength(1);
    expect(calls[0]!.message.params.q).toBe('ñandú\u2028fin');
  });

  it('passes on every message of an event stream', async () => {
    const events = `event: message\r\ndata: ${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/progress' })}\r\n\r\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: 1, result: {} })}`;
    const { written } = await run([line(call(1))], () => new Response(events, { headers: { 'content-type': 'text/event-stream' } }));
    expect(written.map((m) => m.method ?? m.id)).toEqual(['notifications/progress', 1]);
  });

  it('turns a refusal into an error the app can show', async () => {
    const { written } = await run([line(call(7))], () => json({ success: false, error: 'Invalid API key', message: 'The API key is not valid.' }, { status: 401 }));
    expect(written).toEqual([{ jsonrpc: '2.0', id: 7, error: { code: -32000, message: 'HTTP 401: The API key is not valid.' } }]);
  });

  it('answers when the network fails, the server is slow or the stream ends early', async () => {
    const offline = await run([line(call(1))], () => Promise.reject(Object.assign(new TypeError('fetch failed'), { cause: new Error('getaddrinfo ENOTFOUND') })));
    expect(offline.written[0].error.message).toBe('Could not reach demo.test: getaddrinfo ENOTFOUND');
    const slow = await run([line(call(1))], (_m, init) => new Promise((_resolve, reject) => init.signal!.addEventListener('abort', () => reject(init.signal!.reason))), 20);
    expect(slow.written[0].error.message).toContain('took too long');
    const empty = await run([line(call(1))], () => new Response('', { headers: { 'content-type': 'text/event-stream' } }));
    expect(empty.written[0]).toMatchObject({ id: 1, error: { code: -32000 } });
  });

  it('gives no answer to a cancelled request', async () => {
    const cancel = line({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 1 } });
    const { written } = await run([line(call(1)), cancel], (message, init) =>
      message.id === undefined
        ? new Response(null, { status: 202 })
        : new Promise((_resolve, reject) => init.signal!.addEventListener('abort', () => reject(new Error('aborted')))),
    );
    expect(written).toEqual([]);
  });

  it('drops a call that is cancelled before it is sent', async () => {
    const cancel = line({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 1 } });
    const { written, calls } = await run([line(call(1)) + cancel + line(call(2))], (message) =>
      message.id === undefined ? new Response(null, { status: 202 }) : json({ jsonrpc: '2.0', id: message.id, result: {} }),
    );
    expect(calls.map((c) => c.message.id ?? c.message.method)).toEqual(['notifications/cancelled', 2]);
    expect(written.map((m) => m.id)).toEqual([2]);
  });

  it('still answers the rest of a list when one of its calls is cancelled', async () => {
    const cancel = line({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 2 } });
    for (const chunks of [[line([call(2), call(3)]) + cancel], [line([call(2), call(3)]), cancel]]) {
      const { written } = await run(chunks, async (message) => {
        if (!Array.isArray(message)) return new Response(null, { status: 202 });
        await new Promise((resolve) => setTimeout(resolve, 30));
        return json(message.map(({ id }) => ({ jsonrpc: '2.0', id, result: {} })));
      });
      expect(written).toEqual([[{ jsonrpc: '2.0', id: 3, result: {} }]]);
    }
  });

  it('does not wait for a server that keeps the stream open after its answer', async () => {
    let closed = false;
    const body = new ReadableStream<Uint8Array>({
      start: (stream) => stream.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ jsonrpc: '2.0', id: 1, result: {} })}\n\n`)),
      cancel: () => {
        closed = true;
      },
    });
    const { written } = await run([line(call(1))], () => new Response(body, { headers: { 'content-type': 'text/event-stream' } }));
    expect(written.map((m) => m.id)).toEqual([1]);
    expect(closed).toBe(true);
  });

  it('answers with an error when the server sends something else', async () => {
    const { written } = await run([line(call(1))], () => json({ status: 'maintenance' }));
    expect(written).toHaveLength(1);
    expect(written[0]).toMatchObject({ id: 1, error: { code: -32000 } });
  });

  it('reports a list with something that is not a message and goes on', async () => {
    const { written } = await run(['[null]\n', line(call(2))], (m) => json({ jsonrpc: '2.0', id: m.id, result: {} }));
    expect(written[0].error.code).toBe(-32700);
    expect(written[1].id).toBe(2);
  });

  it('reports a line that is not JSON and goes on', async () => {
    const { written } = await run(['nope\n\n', line(call(2))], (m) => json({ jsonrpc: '2.0', id: m.id, result: {} }));
    expect(written[0].error.code).toBe(-32700);
    expect(written[1].id).toBe(2);
  });
});

describe('command line', () => {
  it('reads the key from the first variable that has one', () => {
    expect(keyFromEnv(app, { DEMO_KEY: ' ', OLD_DEMO_KEY: ' old\n' })).toBe('old');
    expect(keyFromEnv(app, {})).toBeUndefined();
  });

  it('refuses a key that was pasted badly, without showing it', () => {
    expect(keyProblem(app, 'rc_abc-123')).toBeUndefined();
    expect(keyProblem(app, undefined)).toBeUndefined();
    for (const key of ['secret\nsecond', 'secret two', 'secret\u200b']) {
      expect(keyProblem(app, key)).toContain('DEMO_KEY');
      expect(keyProblem(app, key)).not.toContain('secret');
    }
  });

  it('refuses a key of another service, without showing it', () => {
    const picky: LocalApp = { ...app, otherKey: { pattern: /^other-/, message: 'That is a key of Other.' } };
    expect(keyProblem(picky, 'other-secret')).toBe('That is a key of Other.');
    expect(keyProblem(picky, 'rc_abc')).toBeUndefined();
  });

  it('says how to start it and where to get a key', () => {
    expect(help(app)).toContain('npx -y demo-api mcp');
    expect(help(app)).toContain('DEMO_KEY');
    expect(help(app)).toContain(app.keyUrl);
  });
});
