import { Resource } from './base';
import type { IdList, RequestOverrides } from '../types/common';

/** Parameters for {@link DownloadsResource.track}. */
export interface DownloadsTrackParams {
  /** Track query — a Spotify track ID, a free-text search string, or a YouTube URL. */
  q: string;
  /** Custom YouTube search query (overrides the one derived from `q`). */
  q_youtube?: string;
  /** Return only the download object, without Spotify track data. */
  onlyLinks?: boolean;
  /** Search YouTube with `q` as-is, skipping the Spotify lookup. */
  bypassSpotify?: boolean;
  /** Download the video instead of audio only. */
  downloadFullVideo?: boolean;
  /** yt-dlp format selector. */
  quality?: string;
  /** Include alternative download URLs. */
  extraUrls?: boolean;
}

/** Parameters for {@link DownloadsResource.soundcloud}. */
export interface DownloadsSoundcloudParams {
  /** Track query — a Spotify track ID or a free-text search string. */
  q: string;
  /** Return only the download object, without Spotify track data. */
  onlyLinks?: boolean;
}

/** Parameters for {@link DownloadsResource.catalog}. */
export interface DownloadsCatalogParams {
  provider?: 'youtube' | 'soundcloud';
  media_type?: 'audio' | 'video';
  quality?: string;
  ext?: string;
  /** Catalog file ids, separated by commas. */
  ids?: string;
  /** Files served for these Spotify tracks. */
  spotify_ids?: IdList;
  isrc?: string;
  /** Only files linked (or not linked) to a Spotify track. */
  linked?: boolean;
  /** Stored since this moment. */
  since?: string;
  /** Stored until this moment. */
  until?: string;
  /** Bytes. */
  min_size?: number;
  /** Bytes. */
  max_size?: number;
  /** Seconds. */
  min_duration?: number;
  /** Seconds. */
  max_duration?: number;
  order?: 'asc' | 'desc';
  limit?: number;
  /** `next_cursor` of the page before. */
  cursor?: string;
}

/** Track download endpoints. */
export class DownloadsResource extends Resource {
  /**
   * Download a track via YouTube. Videos that cannot be served fail fast with a 422
   * (`VIDEO_UNAVAILABLE`, `AGE_RESTRICTED`, `PREMIUM_ONLY`).
   */
  track(params: DownloadsTrackParams, options?: RequestOverrides): Promise<unknown> {
    return this.client.get<unknown>(
      '/download_track',
      {
        q: params.q,
        q_youtube: params.q_youtube,
        onlyLinks: params.onlyLinks,
        bypassSpotify: params.bypassSpotify,
        downloadFullVideo: params.downloadFullVideo,
        quality: params.quality,
        extraUrls: params.extraUrls,
      },
      options,
    );
  }

  /** Download a track from SoundCloud. */
  soundcloud(params: DownloadsSoundcloudParams, options?: RequestOverrides): Promise<unknown> {
    return this.client.get<unknown>('/download_track_sc', { q: params.q, onlyLinks: params.onlyLinks }, options);
  }

  /**
   * Files already stored by the two methods above, with filters, to fetch them in bulk. Downloading a listed
   * `url` uses no request. Direct keys and the MEGA and custom plans; other plans get 403.
   */
  catalog(params: DownloadsCatalogParams = {}, options?: RequestOverrides): Promise<unknown> {
    return this.client.get<unknown>(
      '/download_catalog',
      {
        provider: params.provider,
        media_type: params.media_type,
        quality: params.quality,
        ext: params.ext,
        ids: params.ids,
        spotify_ids: params.spotify_ids,
        isrc: params.isrc,
        linked: params.linked,
        since: params.since,
        until: params.until,
        min_size: params.min_size,
        max_size: params.max_size,
        min_duration: params.min_duration,
        max_duration: params.max_duration,
        order: params.order,
        limit: params.limit,
        cursor: params.cursor,
      },
      options,
    );
  }

  /** Files and bytes per provider and media type. */
  catalogStats(options?: RequestOverrides): Promise<unknown> {
    return this.client.get<unknown>('/download_catalog/stats', undefined, options);
  }
}
