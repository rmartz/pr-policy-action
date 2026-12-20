import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { selectChecks } from '@rmartz/pr-policy';

import { policyOptions } from './options.mjs';

const checksFor = (env) => selectChecks(policyOptions(env));
const uatOf = (checks) => checks.find((check) => check.name === 'uat');

// The input block for `name` in action.yml: its lines up to the next input.
function inputBlock(name) {
  const lines = readFileSync(new URL('../action.yml', import.meta.url), 'utf8').split('\n');
  const start = lines.indexOf(`  ${name}:`);
  assert.notEqual(start, -1, `action.yml declares no ${name} input`);
  const end = lines.findIndex((line, i) => i > start && /^ {2}\S/.test(line));
  return lines.slice(start, end === -1 ? undefined : end).join('\n');
}

describe('stale-uat', () => {
  it('defaults to standard in action.yml', () => {
    assert.match(inputBlock('stale-uat'), /^ {4}default: 'standard'$/m);
  });

  it('reaches the runner as INPUT_STALE_UAT', () => {
    const action = readFileSync(new URL('../action.yml', import.meta.url), 'utf8');
    assert.match(action, /^ {8}INPUT_STALE_UAT: \$\{\{ inputs\.stale-uat \}\}$/m);
  });

  it('reaches selectChecks through policyOptions in the runner', () => {
    const runner = readFileSync(new URL('./evaluate.mjs', import.meta.url), 'utf8');
    assert.match(runner, /selectChecks\(policyOptions\(env\)\)/);
  });

  // Which UAT check each mode runs is the library's to test. This pins only that
  // the mode reaches it unchanged and is accepted.
  for (const mode of ['disabled', 'standard', 'strict']) {
    it(`passes ${mode} through as staleUat, which the library accepts`, () => {
      const env = { INPUT_STALE_UAT: mode };
      assert.equal(policyOptions(env).staleUat, mode);
      assert.ok(uatOf(checksFor(env)));
    });
  }

  it('runs the default suite on standard', () => {
    assert.deepEqual(checksFor({ INPUT_STALE_UAT: 'standard' }), selectChecks());
  });

  for (const value of ['', 'off', 'Standard']) {
    it(`fails on ${JSON.stringify(value)}`, () => {
      assert.throws(() => checksFor({ INPUT_STALE_UAT: value }), /stale-uat must be one of/);
    });
  }

  it('fails on an unknown value even with skip-uat', () => {
    assert.throws(
      () => checksFor({ INPUT_SKIP_UAT: 'true', INPUT_STALE_UAT: 'off' }),
      /stale-uat must be one of/,
    );
  });
});

describe('skip-uat', () => {
  it('drops the UAT gate on the literal true', () => {
    const checks = checksFor({ INPUT_SKIP_UAT: 'true', INPUT_STALE_UAT: 'standard' });
    assert.equal(uatOf(checks), undefined);
  });

  for (const value of ['false', 'TRUE', '']) {
    it(`keeps the UAT gate on ${JSON.stringify(value)}`, () => {
      assert.ok(uatOf(checksFor({ INPUT_SKIP_UAT: value, INPUT_STALE_UAT: 'standard' })));
    });
  }
});
