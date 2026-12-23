import { shpMixThumbnail } from "../../../services/tauri/commands";
import type { ShpThumbnailResult } from "../../../types/ipc";

/** Maximum number of decoded SHP thumbnails retained in memory across archives. */
const MAX_CACHED_THUMBNAILS = 600;

const thumbnailCache = new Map<string, ShpThumbnailResult>();
const inFlightRequests = new Map<string, Promise<ShpThumbnailResult>>();

/** Builds a deterministic cache key scoped to archive, entry, and active palette. */
export function buildThumbnailCacheKey(
  mixId: number,
  entryId: number,
  paletteId: number,
): string {
  return `${mixId}:${entryId}:${paletteId}`;
}

/** Returns a previously decoded thumbnail synchronously if present in memory. */
export function getCachedShpThumbnail(
  mixId: number,
  entryId: number,
  paletteId: number,
): ShpThumbnailResult | null {
  const cacheKey = buildThumbnailCacheKey(mixId, entryId, paletteId);
  return thumbnailCache.get(cacheKey) ?? null;
}

/**
 * Fetches a SHP thumbnail from the backend with in-memory caching and deduplication
 * of concurrent requests for the same `(mixId, entryId, paletteId)` triple.
 */
export function fetchShpThumbnailCached(
  mixId: number,
  entryId: number,
  paletteId: number,
): Promise<ShpThumbnailResult> {
  const cacheKey = buildThumbnailCacheKey(mixId, entryId, paletteId);
  const cachedResult = thumbnailCache.get(cacheKey);
  if (cachedResult) return Promise.resolve(cachedResult);

  const pendingRequest = inFlightRequests.get(cacheKey);
  if (pendingRequest) return pendingRequest;

  const request = shpMixThumbnail(mixId, entryId, paletteId)
    .then((result) => {
      /** Evicts the oldest entry when the cache reaches its upper bound. */
      if (thumbnailCache.size >= MAX_CACHED_THUMBNAILS) {
        const oldestKey = thumbnailCache.keys().next().value;
        if (oldestKey !== undefined) thumbnailCache.delete(oldestKey);
      }
      thumbnailCache.set(cacheKey, result);
      return result;
    })
    .finally(() => {
      inFlightRequests.delete(cacheKey);
    });

  inFlightRequests.set(cacheKey, request);
  return request;
}

/** Removes all cached thumbnails belonging to a closed MIX archive. */
export function evictMixThumbnails(mixId: number): void {
  const keyPrefix = `${mixId}:`;
  for (const cacheKey of thumbnailCache.keys()) {
    if (cacheKey.startsWith(keyPrefix)) thumbnailCache.delete(cacheKey);
  }
}
