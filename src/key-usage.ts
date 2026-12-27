/** Balance and usage of an API key. Reading it is free: it is not counted and takes nothing from the balance. */
export interface KeyUsage {
  plan: string | null;
  /** `used_up`: no requests left. `ended`: the key reached its last day. */
  status: 'active' | 'used_up' | 'ended' | (string & {});
  requests: { total: number; used: number; left: number };
  /** Requests per second the key may make. */
  per_second?: number | null;
  ends_at?: string | null;
  refills_at?: string | null;
  last_used_on?: string | null;
  /** Null before a full day of use. */
  forecast?: { per_day: number; runs_out_on: string | null } | null;
  /** Null when it cannot be read at this moment. */
  usage?: {
    days: number;
    /** Requests made, charged or not. */
    requests: number;
    charged: number;
    /** Zeros before this day are unknown: nothing was recorded for the key yet. */
    recorded_since?: string | null;
    /** Before this day only the charged requests were recorded. */
    charged_only_before?: string | null;
    by_day: Array<{ day: string; requests: number; charged: number }>;
    by_endpoint: Array<{
      endpoint: string;
      requests: number;
      charged: number;
      nothing_found?: number | null;
      invalid?: number | null;
      failed?: number | null;
      average_ms?: number | null;
    }>;
    /** Requests refused before they were made. */
    refused?: { too_fast?: number; used_up?: number; ended?: number };
  } | null;
  /** Page where a person sees the same. */
  panel?: string;
}
