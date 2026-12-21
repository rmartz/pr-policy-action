---
type: Design
title: The integration contract
description: What pr-policy-action relies on from the @rmartz/pr-policy package — the pinned install, the library API its runner calls, the environment it passes, and the per-check statuses it posts.
tags: [design, integration, cli]
---

# The integration contract

The Action owns no policy logic. It relies on exactly this from the CLI:

- **Package:** `@rmartz/pr-policy`, pinned exactly in `package.json` and locked in
  `package-lock.json`. `npm ci` installs it into `$GITHUB_ACTION_PATH`, never into
  the consumer's workspace.
- **Library API, not the CLI.** The runner,
  [`scripts/evaluate.mjs`](../../scripts/evaluate.mjs), runs from the action's
  directory, so its `@rmartz/pr-policy` import resolves to that install. It
  does what the CLI's `evaluate` command does, in the same order:
  `selectChecks`, `gatherFacts`, `evaluatePolicy`, `applyLabelEdits`,
  `postVerdict`, with its `--skip-uat`, `--stale-uat <mode>` and
  `--skip-attribution` flags as the inputs of the same names, and its repeated
  `--agent-email`, `--agent-branch-prefix` and `--agent-name` flags as the
  newline-separated `agent-emails`, `agent-branch-prefixes` and `agent-names`.
  `postVerdict` posts the `pr-policy` check-run and then a `pr-policy` commit
  status with the same verdict, so the verdict survives GitHub superseding the check-run's suite
  (rmartz/pr-policy#24). It is posted whatever `statuses` says, and a failed
  status write only warns. The runner calls the library because it needs the findings to post one status
  per check, and the CLI has no machine-readable output to recover that from.
- **Retired triggers.** [`scripts/trigger.mjs`](../../scripts/trigger.mjs)
  reads `GITHUB_EVENT_NAME`. A `status` or `workflow_run` run, the v1
  triggers for the retired PR automation, exits 0 with a warning naming the
  trigger to remove. Any other event evaluates the `pr` input.
- **What this relies on.** Those five functions,
  `selectChecks({ skipUat, staleUat, skipAttribution, agentSignals })` (built by
  [`scripts/options.mjs`](../../scripts/options.mjs): `skipUat` and
  `skipAttribution` are `true` only on the literal `'true'`, `staleUat` is the
  `stale-uat` input as given, which the library rejects by throwing unless it
  is a known mode, and `agentSignals` holds the `agent-*` lists, which the
  library adds to its defaults, so empty lists change nothing; it returns
  the checks to run, each with a `name`),
  `gatherFacts(target, { skipAttribution })`,
  `checkStatuses(checks, findings)` (a `{ check, state, description }` per check),
  and the `Finding` shape (`check`, `message`, `effect` of `block` / `hold` /
  `info`, `headline`). A CLI release that changes any of them breaks the runner.
- **The Dependabot retitle.** With `retitle-dependabot-ci`, the runner
  ([`scripts/retitle.mjs`](../../scripts/retitle.mjs)) retitles a qualifying
  Dependabot PR between `gatherFacts` and `evaluatePolicy` and evaluates the new
  title. It relies on `sensitiveBumps`, `parseTitle`, `FUNCTIONAL_TYPES`,
  `DEPENDABOT_LOGIN`, and `facts.author` / `facts.manifestChanges`, so it uses
  the title check's own detection rather than a copy. A failed retitle warns and
  evaluates the original title.
- **Per-check statuses.** For each check `selectChecks` returned, the runner
  posts the commit status `<status-context> / <check>` on the PR head. The state
  and description come from the library's `checkStatuses`, never from a copy
  here, so they can't disagree with the verdict when a CLI bump changes how a
  `hold` is reported
  ([the check-run contract](https://github.com/rmartz/pr-policy/blob/main/docs/check-run-contract.md)).
  The runner does its own posting, because the library's `postCheckStatuses`
  doesn't say why a post failed and the warning names the HTTP status. The
  statuses are never named exactly `pr-policy`, so they can't shadow
  the required verdict. A failed post (usually a missing `statuses: write`)
  warns and doesn't fail the job. A skipped check (UAT under `skip-uat`,
  attribution under `skip-attribution`) is left out entirely, so it gets no status rather than a green one.
- **Environment:** `GH_TOKEN` for every `gh` call the library makes.
- **Exit status:** non-zero only when the evaluation itself could not run (for
  example, a workflow file it could not read, or a `stale-uat` value that isn't
  a mode, which fails before anything is read). A policy failure is reported through
  the check-run, not the exit code, so a red policy result never also shows as a
  broken job. When the job does fail, no check-run is posted, so the required
  `pr-policy` status stays missing and the PR stays blocked: it fails closed.

If the CLI changes any of these, it is a breaking change for this Action, even
though it arrives as a dependency bump. See
[distribution-pipeline.md](distribution-pipeline.md).
