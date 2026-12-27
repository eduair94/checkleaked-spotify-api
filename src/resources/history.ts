import type { IdList, RequestOverrides } from '../types/common';
import { Resource } from './base';

/** Parameters for {@link HistoryResource.track} and {@link HistoryResource.artist}. Give `id` or `ids`. */
export interface HistoryRangeParams {
  /** One item. Answers 404 `HISTORY_NOT_FOUND` when it has no history yet. */
  id?: string;
  /** Up to 50 items. The ones without history are listed in `missing`. */
  ids?: IdList;
  /** First day, `YYYY-MM-DD`. */
  from?: string;
  /** Last day, `YYYY-MM-DD`. */
  to?: string;
}

/** Parameters for {@link HistoryResource.watch} and {@link HistoryResource.unwatch}. */
export interface HistoryWatchParams {
  type: 'track' | 'artist';
  id: string;
}

/** One day of a track. */
export interface TrackHistoryPoint {
  date: string;
  /** Lifetime plays. */
  playcount: number;
  /** Plays gained since the day before; null when that day was not collected or the count was corrected downwards. */
  streams: number | null;
}

/** One day of an artist. */
export interface ArtistHistoryPoint {
  date: string;
  monthly_listeners: number | null;
  followers: number | null;
  world_rank: number | null;
  monthly_listeners_change: number | null;
  followers_change: number | null;
}

/** Daily series of one item, oldest day first. */
export interface HistoryItem<Point> {
  id: string;
  name?: string | null;
  points: Point[];
}

/** The answer for one item (`id`). */
export interface HistorySeries<Point> extends HistoryItem<Point> {
  from?: string;
  to?: string;
  [key: string]: unknown;
}

/** The answer for several items (`ids`). */
export interface HistoryList<Point> {
  from?: string;
  to?: string;
  items: HistoryItem<Point>[];
  /** Ids without history yet. */
  missing: string[];
  [key: string]: unknown;
}

type ManyItems = HistoryRangeParams & { ids: IdList };

/** Daily play counts and monthly listeners, collected since 2026-11-25. */
export class HistoryResource extends Resource {
  /** Daily lifetime play count of a track and the plays it gained each day. With `ids`, one series per track in `items`. */
  track(params: ManyItems, options?: RequestOverrides): Promise<HistoryList<TrackHistoryPoint>>;
  track(params: HistoryRangeParams, options?: RequestOverrides): Promise<HistorySeries<TrackHistoryPoint>>;
  track(params: HistoryRangeParams, options?: RequestOverrides): Promise<unknown> {
    return this.client.get<unknown>(
      '/history/track',
      { id: params.id, ids: params.ids, from: params.from, to: params.to },
      options,
    );
  }

  /** Daily monthly listeners, followers and world rank of an artist. With `ids`, one series per artist in `items`. */
  artist(params: ManyItems, options?: RequestOverrides): Promise<HistoryList<ArtistHistoryPoint>>;
  artist(params: HistoryRangeParams, options?: RequestOverrides): Promise<HistorySeries<ArtistHistoryPoint>>;
  artist(params: HistoryRangeParams, options?: RequestOverrides): Promise<unknown> {
    return this.client.get<unknown>(
      '/history/artist',
      { id: params.id, ids: params.ids, from: params.from, to: params.to },
      options,
    );
  }

  /** Tracks and artists your account watches, newest first, with the limit of your plan. */
  watchlist(options?: RequestOverrides): Promise<unknown> {
    return this.client.get<unknown>('/history/watchlist', undefined, options);
  }

  /** Collect a track or artist every day. Charting ones are collected without watching them. */
  watch(params: HistoryWatchParams, options?: RequestOverrides): Promise<unknown> {
    return this.client.post<unknown>('/history/watch', undefined, { type: params.type, id: params.id }, options);
  }

  /** Stop watching an item. Its history so far stays readable. */
  unwatch(params: HistoryWatchParams, options?: RequestOverrides): Promise<unknown> {
    return this.client.delete<unknown>('/history/watch', { type: params.type, id: params.id }, options);
  }

  /** First day collected, the last daily run and the watch limit of each plan. */
  status(options?: RequestOverrides): Promise<unknown> {
    return this.client.get<unknown>('/history/status', undefined, options);
  }
}
