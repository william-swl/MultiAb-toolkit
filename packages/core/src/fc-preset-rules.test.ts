import { expect, test } from 'vitest';
import { fcMechanisms, fcRules, pairingPlatforms } from './fc-preset-rules.js';

test('binds mechanism members to real rules and distinguishes nested signatures', () => {
  const names = [...Object.values(fcMechanisms.fcrn).flat(), ...Object.values(fcMechanisms.pairing).flat(), ...fcMechanisms.hexabody];
  expect(new Set(names).size).toBe(names.length);
  for (const name of names) expect(fcRules.filter(r => r.id === name)).toHaveLength(1);
  for (const rule of fcRules) {
    if (['kih', 'fcrn'].includes(rule.category) && !['cFAE-R409K', 'IHH-AAA-CH2', 'IHH-AAA-CH3'].includes(rule.id))
      expect(names).toContain(rule.id);
  }
  expect(pairingPlatforms(id => ['DDKK-pos-D', 'ARTS3-pos-D'].includes(id))).toEqual(['DD-KK']);
  expect(pairingPlatforms(id => ['ZW1-A', 'KIH-knob'].includes(id))).toEqual(['KiH', 'ZW1']);
});
