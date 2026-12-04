export interface Thumb {
  /** Blob URL of the rendered thumbnail image. */
  url: string;
  /** Page size in PDF points, after rotation. Only the ratio matters to the UI. */
  width: number;
  height: number;
}

/**
 * Rendered thumbnails by key. Blob URLs keep their image in memory until they
 * are revoked, so every removal goes through here.
 */
export class ThumbCache {
  private readonly items = new Map<string, Thumb>();

  get size(): number {
    return this.items.size;
  }

  get(key: string): Thumb | undefined {
    return this.items.get(key);
  }

  set(key: string, thumb: Thumb): void {
    const previous = this.items.get(key);
    if (previous && previous.url !== thumb.url) URL.revokeObjectURL(previous.url);
    this.items.set(key, thumb);
  }

  /** Removes and revokes every thumbnail whose key starts with `prefix`. */
  deleteByPrefix(prefix: string): void {
    for (const [key, thumb] of this.items) {
      if (!key.startsWith(prefix)) continue;
      URL.revokeObjectURL(thumb.url);
      this.items.delete(key);
    }
  }
}
