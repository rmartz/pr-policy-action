// Evaluates one PR with @rmartz/pr-policy and posts one commit status per
// policy check, so the PR's status list shows which check failed, which one is
// holding the merge, and which passed, without opening the check-run.
//
// It does what `pr-policy evaluate --pr <n> --repo <owner/repo>` does (gather
// facts, apply label edits, post the `pr-policy` verdict) through the package's
// library API, because it needs the findings to derive those statuses. With
// `retitle-dependabot-ci` it first retitles a Dependabot CI-sensitive tool bump
// to `ci` (scripts/retitle.mjs), which the CLI never does. A run from a retired
// `status` or `workflow_run` trigger is skipped with a warning (scripts/trigger.mjs).
//
// The verdict is the `pr-policy` check-run plus a `pr-policy` commit status with
// the same verdict. The status is the gate fix, not an informational extra: a
// GITHUB_TOKEN check-run lands in an existing check suite, and once a newer run
// supersedes that suite the merge gate ignores it while it still reads green
// (rmartz/pr-policy#24). So it is posted whatever the `statuses` input says.
// The per-check statuses (`<context> / <check>`) are the informational ones.
//
// Inputs arrive as INPUT_* env vars set by action.yml, the event as the runner's
// GITHUB_EVENT_NAME; GH_TOKEN is read by the library's `gh`
// calls. See docs/design/integration-contract.md.

import {
  applyLabelEdits,
  checkStatuses,
  evaluatePolicy,
  gatherFacts,
  postVerdict,
  selectChecks,
} from '@rmartz/pr-policy';

import { gatherOptions, policyOptions } from './options.mjs';
import { ciRetitle, setTitle } from './retitle.mjs';
import { resolveTrigger } from './trigger.mjs';

const env = process.env;

try {
  const repo = env.GITHUB_REPOSITORY;
  const trigger = resolveTrigger({ eventName: env.GITHUB_EVENT_NAME, pr: env.INPUT_PR });
  if (!repo || trigger.error) {
    console.error(`pr-policy: ${trigger.error ?? 'need a repository'}.`);
    process.exit(2);
  }
  if (trigger.skip) {
    console.log(`::warning title=pr-policy::${trigger.warning}`);
    console.log(`pr-policy: ${trigger.skip}.`);
    process.exit(0);
  }

  // Throws on an unknown stale-uat, which exits 2 below: the run fails loudly.
  const checks = selectChecks(policyOptions(env));

  await evaluateOne({ repo, pr: trigger.pr }, checks, gatherOptions(env));
} catch (error) {
  // Same contract as the CLI: non-zero only when the evaluation could not run.
  console.error(error instanceof Error ? error.message : error);
  process.exit(2);
}

async function evaluateOne(target, checks, gather) {
  const { repo, pr } = target;
  const { facts, headSha } = await gatherFacts(target, gather);

  // Opt-in, and set by the caller workflow like `skip-uat`. On success the
  // checks judge the new title; on failure they judge the one the PR still has.
  if (env.INPUT_RETITLE_DEPENDABOT_CI === 'true') {
    const title = ciRetitle(facts);
    if (title !== undefined) {
      try {
        await setTitle(
          {
            repo,
            pr,
            token: env.INPUT_TOKEN,
            apiUrl: env.GITHUB_API_URL ?? 'https://api.github.com',
          },
          title,
        );
        console.log(`Retitled ${repo}#${pr}: ${facts.title} → ${title}`);
        facts.title = title;
      } catch (err) {
        console.log(
          `::warning title=pr-policy::Could not retitle the PR to "${title}" ` +
            `(${err instanceof Error ? err.message : err}). Grant the job \`pull-requests: write\`.`,
        );
      }
    }
  }

  const evaluation = await evaluatePolicy(facts, checks);
  await applyLabelEdits(target, evaluation);
  await postVerdict(target, headSha, evaluation);
  console.log(`${repo}#${pr}: ${evaluation.outcome} — ${evaluation.title}`);

  // The library decides each state and description, so they always agree with the
  // verdict. A skipped check isn't in `checks`, so it posts no status either.
  const results = checkStatuses(checks, evaluation.findings);
  for (const result of results) {
    console.log(`  ${result.check}: ${result.state} — ${result.description}`);
  }

  if (env.INPUT_STATUSES === 'true') {
    await postStatuses(repo, headSha, results);
  }
}

// Posts with its own fetch rather than the library's `postCheckStatuses`, which
// returns only whether it worked: the warning below names the HTTP status.
async function postStatuses(repo, sha, results) {
  if (!env.INPUT_TOKEN) {
    console.log('::notice title=pr-policy::Not posting per-check statuses: no token.');
    return;
  }

  const serverUrl = env.GITHUB_SERVER_URL ?? 'https://github.com';
  const targetUrl = `${serverUrl}/${repo}/actions/runs/${env.GITHUB_RUN_ID}/attempts/${env.GITHUB_RUN_ATTEMPT ?? 1}`;
  const prefix = env.INPUT_STATUS_CONTEXT || 'pr-policy';

  for (const { check, state, description } of results) {
    let failure;
    try {
      const response = await fetch(
        `${env.GITHUB_API_URL ?? 'https://api.github.com'}/repos/${repo}/statuses/${sha}`,
        {
          method: 'POST',
          headers: {
            Accept: 'application/vnd.github+json',
            Authorization: `Bearer ${env.INPUT_TOKEN}`,
            'X-GitHub-Api-Version': '2022-11-28',
          },
          body: JSON.stringify({
            state,
            context: `${prefix} / ${check}`,
            description,
            target_url: targetUrl,
          }),
        },
      );
      if (!response.ok) failure = `HTTP ${response.status}`;
    } catch (err) {
      failure = err instanceof Error ? err.message : String(err);
    }
    if (failure) {
      // Most often a job without `statuses: write`. Warn once and stop; the
      // `pr-policy` verdict is already posted (postVerdict warns on its own
      // status if the permission is missing).
      console.log(
        `::warning title=pr-policy::Could not post per-check statuses (${failure}). ` +
          'Grant the job `statuses: write`, or set `statuses: false` to silence this.',
      );
      return;
    }
  }
}
