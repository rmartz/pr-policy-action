import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { checkStatuses } from '@rmartz/pr-policy';

const runner = readFileSync(new URL('./evaluate.mjs', import.meta.url), 'utf8');

// How a finding maps to a state is the library's to decide and test. These pin
// only that the runner asks it: a copy here would disagree with the `pr-policy`
// verdict as soon as a CLI bump changed how a hold is reported.
describe('per-check statuses', () => {
  it('come from the library in the runner', () => {
    assert.match(runner, /checkStatuses\(checks, evaluation\.findings\)/);
  });

  it('are never decided by a state literal in the runner', () => {
    assert.doesNotMatch(runner, /(['"`])(?:pending|failure|success|error)\1/);
  });

  // A held verdict's `outcome` is `pending`, which reads as a check still running.
  it('are logged under the verdict title, not its outcome', () => {
    assert.doesNotMatch(runner, /evaluation\.outcome/);
  });

  it('have the fields the runner posts, one entry per check', () => {
    const findings = [{ check: 'title', effect: 'block', message: 'Bad title' }];
    const statuses = checkStatuses([{ name: 'title' }, { name: 'uat' }], findings);
    assert.deepEqual(
      statuses.map(({ check }) => check),
      ['title', 'uat'],
    );
    for (const { state, description } of statuses) {
      assert.equal(typeof state, 'string');
      assert.equal(typeof description, 'string');
    }
  });
});
