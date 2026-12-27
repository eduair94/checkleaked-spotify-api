/**
 * Command line of the package: runs the hosted MCP server as a local one and reads the balance of a key.
 *
 *   npx -y <package> mcp          MCP server over stdio, for apps that start a local command
 *   npx -y <package> usage [days] balance and usage of your key; free, it does not use a request
 *
 * The tools live in the hosted server, so a new one shows up here without an update of this package.
 * This file is the same in every CheckLeaked, ReviewCensus and PrecioCenso client: what differs is in `cli.ts`.
 */

/** What changes from one package to another. */
export interface LocalApp {
  /** Package name, as typed after `npx -y`. */
  name: string;
  version: string;
  /** What the package reads, in a few words. */
  title: string;
  /** Hosted MCP server (Streamable HTTP). */
  mcpUrl: string;
  /** Free endpoint with the balance and usage of the key. */
  usageUrl: string;
  /** Header that carries the key. */
  keyHeader: string;
  /** Environment variables that may hold the key, the first one is the documented one. */
  keyEnv: string[];
  /** Page where a person gets a key. */
  keyUrl: string;
  /** A key of another service that people have in the same variable, and what to say instead of sending it. */
  otherKey?: { pattern: RegExp; message: string };
}

interface RpcMessage {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

export interface BridgeOptions {
  url: string;
  headers: Record<string, string>;
  /** Bytes from the app: one JSON message per line. */
  input: AsyncIterable<Uint8Array | string>;
  /** Writes one line to the app. */
  write: (line: string) => void;
  fetch?: Fetch;
  /** Longest wait for one answer. Default 5 minutes: some live reads are slow. */
  timeoutMs?: number;
}

/** Forward every message of a local app to the hosted server and write back what it answers. Ends when the input ends. */
export async function bridge(options: BridgeOptions): Promise<void> {
  const send: Fetch = options.fetch ?? ((url, init) => fetch(url, init));
  const timeoutMs = options.timeoutMs ?? 300_000;
  const running = new Map<string | number, AbortController>();
  const pending = new Set<Promise<void>>();
  let session: string | null = null;
  let protocol: string | undefined;
  /** The handshake goes first: the rest waits for it. */
  let ready: Promise<void> = Promise.resolve();

  const reply = (message: RpcMessage) => options.write(JSON.stringify(message));

  async function forward(message: RpcMessage | RpcMessage[], controller: AbortController): Promise<void> {
    // Cancelled before it was sent.
    if (controller.signal.aborted) return;
    const waiting = new Set(requestIds(message));
    const asked = waiting.size > 0;
    const timer = setTimeout(() => controller.abort(new Error('The server took too long to answer.')), timeoutMs);

    const deliver = (answer: RpcMessage | RpcMessage[]) => {
      const wanted = asList(answer).filter((one) => {
        const version = (one.result as { protocolVersion?: unknown } | undefined)?.protocolVersion;
        if (typeof version === 'string') protocol = version;
        if (one.method !== undefined || one.id == null) return true;
        waiting.delete(one.id);
        return running.get(one.id) === controller;
      });
      if (wanted.length > 0) options.write(JSON.stringify(Array.isArray(answer) ? wanted : wanted[0]));
    };

    let failure = 'The server closed the connection without an answer.';
    try {
      const response = await send(options.url, {
        method: 'POST',
        // The key must not follow a redirect to another address.
        redirect: 'error',
        signal: controller.signal,
        headers: {
          ...options.headers,
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          ...(session ? { 'mcp-session-id': session } : {}),
          ...(protocol ? { 'mcp-protocol-version': protocol } : {}),
        },
        body: JSON.stringify(message),
      });
      session = response.headers.get('mcp-session-id') ?? session;
      if ((response.headers.get('content-type') ?? '').includes('text/event-stream') && response.body) {
        for await (const data of eventData(response.body)) {
          const answer = parse(data);
          if (answer) deliver(answer);
          // Everything is answered: do not wait for a server that keeps the stream open.
          if (asked && waiting.size === 0) break;
        }
      } else {
        const text = await response.text();
        const answer = parse(text);
        if (answer && asList(answer).some((one) => one.jsonrpc === '2.0' && one.id != null)) deliver(answer);
        else if (!response.ok) failure = `HTTP ${response.status}: ${readableError(text)}`;
      }
    } catch (error) {
      failure = `Could not reach ${new URL(options.url).host}: ${reason(error)}`;
    } finally {
      clearTimeout(timer);
      for (const id of waiting) {
        // A cancelled request gets no answer.
        const cancelled = running.get(id) !== controller;
        if (!cancelled) reply({ jsonrpc: '2.0', id, error: { code: -32000, message: failure } });
      }
      for (const [id, owner] of running) if (owner === controller) running.delete(id);
    }
  }

  function accept(line: string): void {
    if (!line.trim()) return;
    const message = parse(line);
    if (!message) {
      reply({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
      return;
    }
    const method = Array.isArray(message) ? undefined : message.method;
    if (method === 'notifications/cancelled') {
      const id = (message as RpcMessage).params?.requestId as string | number;
      const controller = running.get(id);
      running.delete(id);
      // A list of messages goes on while one of them is still wanted.
      if (![...running.values()].includes(controller!)) controller?.abort();
    }
    // Noted now and not when it is sent, so a cancellation that comes right behind finds it.
    const controller = new AbortController();
    for (const id of requestIds(message)) running.set(id, controller);
    const task = ready.then(() => forward(message, controller));
    if (method === 'initialize' || method === 'notifications/initialized') ready = task;
    pending.add(task);
    void task.finally(() => pending.delete(task));
  }

  const decoder = new TextDecoder();
  let rest = '';
  for await (const chunk of options.input) {
    rest += typeof chunk === 'string' ? chunk : decoder.decode(chunk, { stream: true });
    // Only \n ends a message: JSON may hold U+2028, which `readline` also takes as an end of line.
    const lines = rest.split('\n');
    rest = lines.pop() ?? '';
    lines.forEach(accept);
  }
  accept(rest);
  await Promise.all(pending);
}

const asList = <T>(value: T | T[]): T[] => (Array.isArray(value) ? value : [value]);

const isObject = (value: unknown): boolean => typeof value === 'object' && value !== null;

/** Ids of the messages that need an answer. */
const requestIds = (message: RpcMessage | RpcMessage[]): Array<string | number> =>
  asList(message).flatMap((one) => (typeof one.method === 'string' && one.id != null ? [one.id] : []));

function parse(text: string): RpcMessage | RpcMessage[] | null {
  try {
    const value: unknown = JSON.parse(text);
    return asList(value).every(isObject) ? (value as RpcMessage | RpcMessage[]) : null;
  } catch {
    return null;
  }
}

/** The `data` of each event of a server-sent events stream. */
async function* eventData(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  const reader = body.getReader();
  let rest = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      rest += done ? '\n\n' : decoder.decode(value, { stream: true });
      const events = rest.replace(/\r\n/g, '\n').split('\n\n');
      rest = events.pop() ?? '';
      for (const event of events) {
        const data = event
          .split('\n')
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5).trimStart())
          .join('\n');
        if (data) yield data;
      }
      if (done) return;
    }
  } finally {
    // Frees the connection when the reader stops before the end. A stream that already failed has nothing to free.
    reader.cancel().catch(() => undefined);
  }
}

/** The sentence a person can act on, out of an error answer. */
function readableError(text: string): string {
  const body = parse(text) as Record<string, unknown> | null;
  const nested = body?.error as { message?: unknown } | string | undefined;
  const found = [body?.message, typeof nested === 'object' ? nested?.message : nested].find((value) => typeof value === 'string');
  return (found as string | undefined) ?? (text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200) || 'no details');
}

function reason(error: unknown): string {
  const cause = (error as { cause?: { message?: string } } | undefined)?.cause?.message;
  return cause || (error as Error | undefined)?.message || String(error);
}

/** The key from the environment, or undefined. */
export function keyFromEnv(app: LocalApp, env: Record<string, string | undefined>): string | undefined {
  return app.keyEnv.map((name) => env[name]?.trim()).find(Boolean);
}

/** Why a key is not sent, without showing it: it cannot travel in a header or it is of another service. */
export function keyProblem(app: LocalApp, key: string | undefined): string | undefined {
  if (key && app.otherKey?.pattern.test(key)) return app.otherKey.message;
  if (!key || /^[\x21-\x7e]+$/.test(key)) return undefined;
  return `The key in ${app.keyEnv.join(' or ')} has a space, a line break or another character that keys do not have. Copy it again.`;
}

export function help(app: LocalApp): string {
  const run = `npx -y ${app.name}`;
  return [
    `${app.title} ${app.version}`,
    '',
    `  ${run} mcp            local MCP server, for Claude, Cursor, VS Code and other apps`,
    `  ${run} usage [days]   balance and usage of your key (free, uses no request)`,
    '',
    `Put your key in ${app.keyEnv[0]}. Get one at ${app.keyUrl}`,
    '',
  ].join('\n');
}

/** Read the balance and usage of the key. Resolves the exit code. */
async function usage(app: LocalApp, key: string | undefined, days: string | undefined, headers: Record<string, string>): Promise<number> {
  if (!key) {
    process.stderr.write(`Put your key in ${app.keyEnv[0]}. Get one at ${app.keyUrl}\n`);
    return 1;
  }
  const url = new URL(app.usageUrl);
  if (days) url.searchParams.set('days', days);
  try {
    const response = await fetch(url, { headers, redirect: 'error', signal: AbortSignal.timeout(60_000) });
    const text = await response.text();
    if (!response.ok) {
      process.stderr.write(`HTTP ${response.status}: ${readableError(text)}\n`);
      return 1;
    }
    process.stdout.write(`${JSON.stringify(JSON.parse(text), null, 2)}\n`);
    return 0;
  } catch (error) {
    process.stderr.write(`Could not reach ${url.host}: ${reason(error)}\n`);
    return 1;
  }
}

/** Run the command line. Resolves the exit code. */
export async function runCli(app: LocalApp, args: string[] = process.argv.slice(2)): Promise<number> {
  // An app that starts the package without arguments wants the MCP server; a person in a terminal wants the help.
  const command = args[0] ?? (process.stdin.isTTY ? 'help' : 'mcp');
  const key = keyFromEnv(app, process.env);
  const problem = command === 'mcp' || command === 'usage' ? keyProblem(app, key) : undefined;
  if (problem) {
    process.stderr.write(`${problem}\n`);
    return 1;
  }
  const headers: Record<string, string> = { 'user-agent': `${app.name}/${app.version}`, ...(key ? { [app.keyHeader]: key } : {}) };

  if (command === 'mcp') {
    if (!key) process.stderr.write(`${app.name}: no key in ${app.keyEnv[0]}. Get one at ${app.keyUrl}\n`);
    // The app closed: nobody reads the answers any more.
    process.stdout.on('error', () => process.exit(0));
    await bridge({ url: app.mcpUrl, headers, input: process.stdin, write: (line) => process.stdout.write(`${line}\n`) });
    return 0;
  }
  if (command === 'usage') return usage(app, key, args[1], headers);
  if (command === 'version' || command === '--version' || command === '-v') {
    process.stdout.write(`${app.version}\n`);
    return 0;
  }
  const asked = command === 'help' || command === '--help' || command === '-h';
  (asked ? process.stdout : process.stderr).write(`${asked ? '' : `Unknown command: ${command}\n\n`}${help(app)}`);
  return asked ? 0 : 1;
}
