import { mkdir, readdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Where the scheduled exports are kept (ADR-041): a private folder of the server today, a private R2 bucket once the
 * account exists. The bucket needs these three operations and nothing else.
 */
export interface ExportStorage {
  list: () => Promise<string[]>;
  /** Complete or absent, never half written. */
  put: (name: string, data: Uint8Array) => Promise<void>;
  remove: (name: string) => Promise<void>;
}

export function folderStorage(directory: string): ExportStorage {
  return {
    list: async () => {
      await mkdir(directory, { recursive: true });
      return readdir(directory);
    },
    put: async (name, data) => {
      const target = path.join(directory, name);
      const partial = `${target}.partial`;
      // Readable by the worker's account only.
      await writeFile(partial, data, { mode: 0o600 });
      await rename(partial, target);
    },
    remove: (name) => rm(path.join(directory, name), { force: true }),
  };
}
