import { expect, test } from 'vitest';
import { areExclusiveAbmlPresets as excludes } from './abml-presets.js';

test('glycan removal and SELF exclude activating designs in either order', () => {
  for (const a of ['N297A','N297G','N297Q','SELF']) {
    for (const b of ['DE','DLE','GAALIE','GASDALIE','SELF','LPLIL-CH2']) {
      expect(excludes(a,b)).toBe(a !== b);
      expect(excludes(b,a)).toBe(a !== b);
    }
  }
  expect(excludes('HEXABODY-E430G','HEXABODY-E345R')).toBe(false);
});
