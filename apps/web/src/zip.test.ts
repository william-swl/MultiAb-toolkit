import { expect, it } from 'vitest';
import { storeZip } from './zip';

// Reads the DOS time/date of the first local header and central directory entry.
async function dosStamps(zip: Blob) {
  const view = new DataView(await zip.arrayBuffer());
  const central = view.getUint32(view.byteLength - 22 + 16, true);
  return {
    local: [view.getUint16(10, true), view.getUint16(12, true)],
    central: [view.getUint16(central + 12, true), view.getUint16(central + 14, true)],
  };
}

it('stamps entries with the local export time instead of 1980-01-01', async () => {
  const now = new Date(2026, 11, 21, 14, 5, 11);
  const stamps = await dosStamps(await storeZip([{ name: 'a.txt', data: new Blob(['x']) }], undefined, undefined, now));
  const time = (14 << 11) | (5 << 5) | (11 >> 1);
  const date = ((2026 - 1980) << 9) | (12 << 5) | 21;
  expect(stamps.local).toEqual([time, date]);
  expect(stamps.central).toEqual([time, date]);
});

it('clamps dates before the DOS epoch to 1980-01-01', async () => {
  const stamps = await dosStamps(await storeZip([{ name: 'a.txt', data: new Blob(['x']) }], undefined, undefined, new Date(1979, 5, 1)));
  expect(stamps.local).toEqual([0, (1 << 5) | 1]);
});
