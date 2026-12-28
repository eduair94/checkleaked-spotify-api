import { PROVIDERS, SDK_VERSION } from './config';
import { runCli } from './local-cli';

void runCli({
  name: '@checkleaked/spotify-api',
  version: SDK_VERSION,
  title: 'Spotify Data API',
  // A RapidAPI key never gets here (otherKey); without this the server takes a key of an unusual shape for one.
  mcpUrl: 'https://spotify-proxy.checkleaked.cc/mcp?provider=direct',
  usageUrl: `${PROVIDERS.proxy.baseUrl}/usage`,
  keyHeader: 'x-rapidapi-key',
  keyEnv: ['SPOTIFY_API_KEY'],
  keyUrl: 'https://spotify.checkleaked.cc/pricing',
  // The client reads RapidAPI keys from the same variable; here they would go to a service that is not RapidAPI.
  otherKey: {
    pattern: /msh[0-9a-f]+p1[0-9a-f]+jsn[0-9a-f]+/i,
    message:
      'SPOTIFY_API_KEY has a RapidAPI key, so it was not sent. This command needs a direct key: ' +
      'https://spotify.checkleaked.cc/pricing. With a RapidAPI key use `uvx checkleaked-spotify-mcp`.',
  },
}).then((code) => {
  process.exitCode = code;
});
