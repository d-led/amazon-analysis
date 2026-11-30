import zlib from 'node:zlib';

/**
 * A ZIP archive, in memory: one local record per file, a central directory and
 * an end record, which is all `unzip` needs to open it.
 *
 * Deflate is used where it makes a file smaller and store where it does not —
 * a PDF keeps its bytes instead of being grown by a compressor that finds
 * nothing to take out.
 */

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
const VERSION = 20;
const UTF8_NAMES = 0x0800;

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let byte = 0; byte < 256; byte += 1) {
    let value = byte;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[byte] = value;
  }
  return table;
})();

function crc32(bytes) {
  let crc = -1;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ -1) >>> 0;
}

/** The date and time in the two 16-bit words the format expects. */
function stamp(date) {
  const year = Math.max(date.getFullYear(), 1980);
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

function stored(name, data, when) {
  const raw = Buffer.isBuffer(data) ? data : Buffer.from(String(data), 'utf8');
  const deflated = zlib.deflateRawSync(raw, { level: 9 });
  const shrinks = deflated.length < raw.length;
  return {
    name: Buffer.from(name, 'utf8'),
    method: shrinks ? 8 : 0,
    body: shrinks ? deflated : raw,
    crc: crc32(raw),
    size: raw.length,
    when,
  };
}

/**
 * @param files [{ name, data }] — `name` is the path inside the archive, with
 *   forward slashes, e.g. `pages/order-1905950.html`
 * @param options.date the timestamp every entry carries (default: now)
 * @returns {Buffer} the archive, ready to write or to send
 */
export function zipBytes(files, { date = new Date() } = {}) {
  const when = stamp(date);
  const entries = files.map((file) => stored(file.name, file.data, when));

  const parts = [];
  const directory = [];
  let offset = 0;
  for (const entry of entries) {
    const local = Buffer.alloc(30);
    local.writeUInt32LE(LOCAL, 0);
    local.writeUInt16LE(VERSION, 4);
    local.writeUInt16LE(UTF8_NAMES, 6);
    local.writeUInt16LE(entry.method, 8);
    local.writeUInt16LE(when.time, 10);
    local.writeUInt16LE(when.date, 12);
    local.writeUInt32LE(entry.crc, 14);
    local.writeUInt32LE(entry.body.length, 18);
    local.writeUInt32LE(entry.size, 22);
    local.writeUInt16LE(entry.name.length, 26);
    local.writeUInt16LE(0, 28);

    const record = Buffer.alloc(46);
    record.writeUInt32LE(CENTRAL, 0);
    record.writeUInt16LE(VERSION, 4);
    record.writeUInt16LE(VERSION, 6);
    record.writeUInt16LE(UTF8_NAMES, 8);
    record.writeUInt16LE(entry.method, 10);
    record.writeUInt16LE(when.time, 12);
    record.writeUInt16LE(when.date, 14);
    record.writeUInt32LE(entry.crc, 16);
    record.writeUInt32LE(entry.body.length, 20);
    record.writeUInt32LE(entry.size, 24);
    record.writeUInt16LE(entry.name.length, 28);
    record.writeUInt32LE(offset, 42);

    parts.push(local, entry.name, entry.body);
    directory.push(record, entry.name);
    offset += local.length + entry.name.length + entry.body.length;
  }

  const index = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(END, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(index.length, 12);
  end.writeUInt32LE(offset, 16);

  return Buffer.concat([...parts, index, end]);
}
