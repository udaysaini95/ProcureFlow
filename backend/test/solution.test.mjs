import test from 'node:test';
import assert from 'node:assert/strict';
import { validatePowerPlatformSolution } from '../../scripts/validate-solution.mjs';

test('Power Platform unpacked solution artifacts pass schema & reference checks', () => {
  const result = validatePowerPlatformSolution();
  assert.equal(result.ok, true, `Validation errors: ${result.errors.join('; ')}`);
  assert.ok(result.checks.length >= 10);
});
