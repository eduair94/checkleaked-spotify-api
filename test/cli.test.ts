import { expect, it, vi } from 'vitest';

const runCli = vi.hoisted(() => vi.fn(async () => 0));
vi.mock('../src/local-cli', () => ({ runCli }));

// The hosted server guesses whose key it is from its shape and takes an unusual one for a RapidAPI key.
it('tells the hosted MCP server that the key is a direct one, whatever its shape', async () => {
  await import('../src/cli');
  expect(runCli).toHaveBeenCalledWith(
    expect.objectContaining({ mcpUrl: 'https://spotify-proxy.checkleaked.cc/mcp?provider=direct' }),
  );
});
