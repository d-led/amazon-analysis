import fs from 'node:fs/promises';
import path from 'node:path';

export async function ensureDir(dir) {
  await fs.mkdir(dir, { recursive: true });
}

export async function readText(file) {
  try {
    return await fs.readFile(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

export async function readJson(file, fallback = null) {
  const text = await readText(file);
  return text === null ? fallback : JSON.parse(text);
}

/** Write via a temp file and rename, so a reader never sees half a file. */
export async function writeText(file, text) {
  await ensureDir(path.dirname(file));
  const temp = `${file}.tmp`;
  await fs.writeFile(temp, text);
  await fs.rename(temp, file);
}

export function writeJson(file, value) {
  return writeText(file, `${JSON.stringify(value, null, 2)}\n`);
}

/** Names of the files in `dir` with the given extension, sorted. */
export async function listFiles(dir, extension) {
  try {
    const names = await fs.readdir(dir);
    return names.filter((name) => name.endsWith(extension)).sort();
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}
