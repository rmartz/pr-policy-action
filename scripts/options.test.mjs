import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { selectChecks } from '@rmartz/pr-policy';

import { gatherOptions, lines, policyOptions } from './options.mjs';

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

// A PR's facts with only what the attribution check reads set to something.
const facts = (overrides) => ({
  title: 'feat: add a thing',
  body: 'Adds a thing.',
  author: { login: 'someone', type: 'User' },
  headRef: 'feature/thing',
  coAuthors: [],
  labels: [],
  changedFiles: [],
  workflowChanges: [],
  manifestChanges: [],
  signOffs: [],
  ...overrides,
});
const attributionOf = (checks) => checks.find((check) => check.name === 'attribution');
// Whether the attribution check the inputs select blocks this PR.
async function blocks(env, overrides) {
  const { findings } = await attributionOf(checksFor(env)).evaluate(facts(overrides));
  return findings.some((finding) => finding.effect === 'block');
}

describe('attribution inputs', () => {
  for (const name of ['skip-attribution', 'agent-emails', 'agent-branch-prefixes', 'agent-names']) {
    const variable = `INPUT_${name.toUpperCase().replaceAll('-', '_')}`;
    it(`reaches the runner as ${variable}`, () => {
      const action = readFileSync(new URL('../action.yml', import.meta.url), 'utf8');
      assert.match(action, new RegExp(`^ {8}${variable}: \\$\\{\\{ inputs\\.${name} \\}\\}$`, 'm'));
    });
  }

  it('default to no flag in action.yml', () => {
    assert.match(inputBlock('skip-attribution'), /^ {4}default: 'false'$/m);
    for (const name of ['agent-emails', 'agent-branch-prefixes', 'agent-names']) {
      assert.match(inputBlock(name), /^ {4}default: ''$/m);
    }
  });

  it('pass gatherOptions to gatherFacts in the runner', () => {
    const runner = readFileSync(new URL('./evaluate.mjs', import.meta.url), 'utf8');
    assert.match(runner, /gatherOptions\(env\)/);
    assert.match(runner, /async function evaluateOne\(target, checks, gather\)/);
    assert.match(runner, /gatherFacts\(target, gather\)/);
  });

  it('leave the default suite and signals alone when none is set', () => {
    for (const env of [
      {},
      {
        INPUT_SKIP_ATTRIBUTION: 'false',
        INPUT_AGENT_EMAILS: '',
        INPUT_AGENT_BRANCH_PREFIXES: '',
        INPUT_AGENT_NAMES: '',
      },
    ]) {
      const options = policyOptions({ INPUT_STALE_UAT: 'standard', ...env });
      assert.equal(options.skipAttribution, false);
      assert.deepEqual(options.agentSignals, { coAuthorEmails: [], branchPrefixes: [], names: [] });
      assert.deepEqual(selectChecks(options), selectChecks());
      assert.deepEqual(gatherOptions(env), { skipAttribution: false });
    }
  });
});

describe('skip-attribution', () => {
  it('drops the attribution check on the literal true', () => {
    const env = { INPUT_SKIP_ATTRIBUTION: 'true', INPUT_STALE_UAT: 'standard' };
    assert.equal(attributionOf(checksFor(env)), undefined);
    assert.deepEqual(gatherOptions(env), { skipAttribution: true });
  });

  for (const value of ['false', 'TRUE', '']) {
    it(`keeps the attribution check on ${JSON.stringify(value)}`, () => {
      const env = { INPUT_SKIP_ATTRIBUTION: value, INPUT_STALE_UAT: 'standard' };
      assert.ok(attributionOf(checksFor(env)));
      assert.deepEqual(gatherOptions(env), { skipAttribution: false });
    });
  }
});

describe('agent signal inputs', () => {
  it('split one entry per line, trimmed, blanks dropped', () => {
    assert.deepEqual(lines('  a@x.dev\n\n b@x.dev \r\n   \n'), ['a@x.dev', 'b@x.dev']);
    assert.deepEqual(lines(undefined), []);
  });

  it('agent-emails marks a PR co-authored by an extra email as agent-made', async () => {
    const pr = { coAuthors: [{ name: 'Robo', email: 'robo@example.com' }] };
    assert.equal(await blocks({ INPUT_STALE_UAT: 'standard' }, pr), false);
    const env = {
      INPUT_STALE_UAT: 'standard',
      INPUT_AGENT_EMAILS: 'other@example.com\nrobo@example.com\n',
    };
    assert.deepEqual(policyOptions(env).agentSignals.coAuthorEmails, [
      'other@example.com',
      'robo@example.com',
    ]);
    assert.equal(await blocks(env, pr), true);
  });

  it('agent-branch-prefixes marks a PR on an extra prefix as agent-made', async () => {
    const pr = { headRef: 'robo/thing' };
    assert.equal(await blocks({ INPUT_STALE_UAT: 'standard' }, pr), false);
    const env = { INPUT_STALE_UAT: 'standard', INPUT_AGENT_BRANCH_PREFIXES: 'robo/' };
    assert.equal(await blocks(env, pr), true);
  });

  it('agent-names makes a footer naming an extra agent count', async () => {
    const pr = { headRef: 'claude/thing', body: 'Adds a thing.\n\n---\n\nCreated by Robo' };
    assert.equal(await blocks({ INPUT_STALE_UAT: 'standard' }, pr), true);
    const env = { INPUT_STALE_UAT: 'standard', INPUT_AGENT_NAMES: 'Robo' };
    assert.equal(await blocks(env, pr), false);
  });

  it('add to the defaults instead of replacing them', async () => {
    const env = { INPUT_STALE_UAT: 'standard', INPUT_AGENT_BRANCH_PREFIXES: 'robo/' };
    assert.equal(await blocks(env, { headRef: 'claude/thing' }), true);
  });
});
