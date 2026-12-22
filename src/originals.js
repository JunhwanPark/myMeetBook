import { decodeHTML } from './drive.js';

// Cache is scoped to the connected store (and therefore account/session).
// Lists never call load(); only the selected meeting requests its HTML.
export class OriginalDocuments {
  constructor(sanitize, limit = 8) { this.sanitize = sanitize; this.limit = limit; this.stores = new WeakMap(); }
  cache(store) {
    if (!this.stores.has(store)) this.stores.set(store, new Map());
    return this.stores.get(store);
  }
  key(meeting) { return meeting.originalFileId || meeting.id; }
  entry(store, meeting) { return this.cache(store).get(this.key(meeting)); }
  forget(store, meeting) { this.cache(store).delete(this.key(meeting)); }
  load(store, meeting) {
    const cache = this.cache(store), key = this.key(meeting);
    const existing = cache.get(key);
    if (existing) { cache.delete(key); cache.set(key, existing); return existing.promise; }
    const entry = { state: 'loading', bytes: null, source: '', html: '', error: null };
    cache.set(key, entry);
    entry.promise = (async () => {
      try {
        entry.bytes = await store.originalBytes(meeting);
        entry.source = decodeHTML(entry.bytes);
        entry.html = this.sanitize(entry.source);
        entry.state = 'ready';
        return entry;
      } catch (error) { entry.state = 'error'; entry.error = error; throw error; }
      finally {
        for (const [oldKey, old] of cache) {
          if (cache.size <= this.limit) break;
          if (old.state !== 'loading' && oldKey !== key) cache.delete(oldKey);
        }
      }
    })();
    return entry.promise;
  }
}
