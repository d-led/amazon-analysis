import fs from 'node:fs/promises';
import path from 'node:path';

import { ensureDir } from './fsx.js';
import { safeKey } from './raw.js';

/**
 * A folder used as a cache, keyed by a slash-separated name. `entry/91482503.html`
 * lands at `<dir>/entry/91482503.html`, which is exactly where raw.js keeps its
 * pages — so the cache and the harvest's own store are one thing, not two.
 *
 * @param dir the cache root
 * @param options.encoding 'utf8' for pages, null for pictures (Buffers back)
 */
export function createFileCache(dir, { encoding = 'utf8' } = {}) {
  const file = (key) => path.join(dir, ...key.split('/').map(safeKey));

  return {
    dir,
    fileOf: file,

    /** @returns {Promise<string|Buffer|null>} the stored value, or null */
    async read(key) {
      try {
        return await fs.readFile(file(key), encoding);
      } catch (error) {
        if (error.code === 'ENOENT') return null;
        throw error;
      }
    },

    /** Write through a temp file, so a reader never sees half a value. */
    async write(key, value) {
      const target = file(key);
      await ensureDir(path.dirname(target));
      const temp = `${target}.tmp`;
      await fs.writeFile(temp, value);
      await fs.rename(temp, target);
      return value;
    },

    async has(key) {
      try {
        await fs.access(file(key));
        return true;
      } catch {
        return false;
      }
    },

    /** Keys stored under a prefix, e.g. 'product' or 'image'. */
    async keys(prefix) {
      try {
        const names = await fs.readdir(path.join(dir, safeKey(prefix)));
        return names.filter((name) => !name.endsWith('.tmp')).map((name) => `${prefix}/${name}`);
      } catch (error) {
        if (error.code === 'ENOENT') return [];
        throw error;
      }
    },
  };
}
