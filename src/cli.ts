import { PROVIDERS, SDK_VERSION } from './config';
import { runCli } from './local-cli';

void runCli({
  name: '@checkleaked/spotify-api',
  version: SDK_VERSION,
  title: 'Spotify Data API',
  mcpUrl: 'https://spotify-proxy.checkleaked.cc/mcp',
  usageUrl: `${PROVIDERS.proxy.baseUrl}/usage`,
  keyHeader: 'x-rapidapi-key',
  keyEnv: ['SPOTIFY_API_KEY'],
  keyUrl: 'https://spotify.checkleaked.cc/pricing',
}).then((code) => {
  process.exitCode = code;
});
