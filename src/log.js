/** One progress line on stderr; stdout stays free for data. */
export function log(message) {
  process.stderr.write(`${new Date().toISOString().slice(11, 19)}  ${message}\n`);
}

export function warn(message) {
  process.stderr.write(`${new Date().toISOString().slice(11, 19)}  ! ${message}\n`);
}
