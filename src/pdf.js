import fs from 'node:fs/promises';
import path from 'node:path';

import { ensureDir } from './fsx.js';
import { safeKey } from './raw.js';

/**
 * The invoice the shop hands over as a PDF.
 *
 * The address of that file is signed and short-lived — the same order answered a
 * different one a second later — so it cannot be kept for a later run: the page
 * that names it and the file itself have to be taken together. That is why the
 * browser sends the bytes along with the page, and why a PDF that did not come
 * leaves its order owed instead of half done.
 */
export function pdfPath(dir, orderId) {
  return path.join(dir, `${safeKey(orderId)}.pdf`);
}

/** True when the bytes really are a PDF, whatever the response claimed. */
export function isPdf(bytes) {
  return bytes.length > 4 && bytes.subarray(0, 4).toString('latin1') === '%PDF';
}

export async function writePdf(dir, orderId, bytes) {
  await ensureDir(dir);
  const file = pdfPath(dir, orderId);
  await fs.writeFile(file, bytes);
  return file;
}
