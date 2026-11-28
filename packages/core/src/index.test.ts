import { expect, test } from 'vitest';
import { ABML_SPEC_VERSION } from '@multiab/core';

test('exports the supported AbML specification version through the workspace package', () => {
  expect(ABML_SPEC_VERSION).toBe('1.3');
});
