import { SpotifyApiError } from '../errors';
import type { KeyUsage } from '../key-usage';
import type { RequestOverrides } from '../types/common';
import { Resource } from './base';

export interface AccountUsageParams {
  /** Days of usage to show, today included. Default 30. */
  days?: 7 | 30 | 90;
}

/** Your API key. */
export class AccountResource extends Resource {
  /**
   * Balance and usage of your key: requests left, when the key ends, how long the balance lasts at the
   * present pace, and the use per day and endpoint.
   *
   * Free: it is not counted, and it also answers for a key that ended or is used up. Direct keys only
   * (`provider: 'proxy'`); a RapidAPI key has its usage on the RapidAPI dashboard.
   */
  async usage(params: AccountUsageParams = {}, options?: RequestOverrides): Promise<KeyUsage> {
    if (this.client.config.provider === 'rapidapi') {
      throw new SpotifyApiError({
        message: "account.usage() needs a direct key and provider: 'proxy'. RapidAPI shows the usage of its keys.",
        code: 'CONFIG',
      });
    }
    return this.client.get<KeyUsage>('/usage', { days: params.days }, options);
  }
}
