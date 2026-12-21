const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
  let crc = index;
  for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  return crc;
});

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (crc >>> 8) ^ (crcTable[(crc ^ byte) & 0xff] ?? 0);
  return (crc ^ 0xffffffff) >>> 0;
}

/** MS-DOS time and date in local time; DOS dates cannot go before 1980-01-01. */
export function dosTimestamp(now: Date): { time: number; date: number } {
  if (now.getFullYear() < 1980) return { time: 0, date: (1 << 5) | 1 };
  return {
    time: (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1),
    date: ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate(),
  };
}

export async function storeZip(files: readonly { name: string; data: Blob }[], signal?: AbortSignal, progress?: (done: number) => void, now: Date = new Date()): Promise<Blob> {
  const { time, date } = dosTimestamp(now);
  const maxSize = 0xffffffff;
  if (files.length > 0xffff) throw new Error('ZIP supports at most 65,535 entries.');
  const contents: BlobPart[] = [];
  const directory: BlobPart[] = [];
  const encoder = new TextEncoder();
  let offset = 0;
  let directorySize = 0;
  let done = 0;
  for (const { name, data } of files) {
    if (signal && done % 12 === 0) await new Promise(resolve => setTimeout(resolve, 0));
    signal?.throwIfAborted();
    done++;
    progress?.(done);
    const filename = encoder.encode(name);
    if (offset + data.size + 30 + filename.length > maxSize || filename.length > 0xffff) throw new Error('ZIP archive is too large.');
    const size = data.size;
    const crc = crc32(new Uint8Array(await data.arrayBuffer()));
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x800, true);
    local.setUint16(10, time, true);
    local.setUint16(12, date, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, size, true);
    local.setUint32(22, size, true);
    local.setUint16(26, filename.length, true);
    contents.push(local.buffer, filename, data);
    const entry = new DataView(new ArrayBuffer(46));
    entry.setUint32(0, 0x02014b50, true);
    entry.setUint16(4, 20, true);
    new Uint8Array(entry.buffer).set(new Uint8Array(local.buffer, 4, 26), 6);
    entry.setUint32(42, offset, true);
    directory.push(entry.buffer, filename);
    offset += local.byteLength + filename.length + size;
    directorySize += entry.byteLength + filename.length;
  }
  if (offset + directorySize + 22 > maxSize) throw new Error('ZIP archive is too large.');
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, directorySize, true);
  end.setUint32(16, offset, true);
  return new Blob([...contents, ...directory, end.buffer], { type: 'application/zip' });
}
