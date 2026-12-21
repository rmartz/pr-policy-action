---
type: Guidance
title: Using pr-policy-action in a consuming repo
description: The caller workflow a consuming repo adds, the event types and permissions it needs, why it runs on pull_request_target, its options (skip-uat, stale-uat, skip-attribution and the agent-* signals, retitle-dependabot-ci), making pr-policy a required check, keeping the pin current with Dependabot, and what a caller removes when upgrading to v2.
tags: [pr-policy, action, consuming, setup]
---

# Using pr-policy-action in a consuming repo

## 1. Add the caller workflow

```yaml
# .github/workflows/pr-policy.yml
name: pr-policy

on:
  pull_request_target:
    types:
      [
        opened,
        synchronize,
        reopened,
        edited,
        labeled,
        unlabeled,
        auto_merge_enabled,
        auto_merge_disabled,
      ]

permissions:
  checks: write # post the pr-policy check-run
  pull-requests: write # write the labels pr-policy owns (CI approval needed, UAT needed) and remove a stale UAT sign-off
  contents: read # read changed files at the merge base and head
  statuses: write # post the pr-policy commit status (the gate fix) and one per policy check

concurrency:
  # Latest-wins per PR: a label burst should post the newest label state.
  group: pr-policy-${{ github.event.pull_request.number }}
  cancel-in-progress: true

jobs:
  pr-policy:
    name: pr-policy (evaluate)
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - uses: rmartz/pr-policy-action@<sha> # vX.Y.Z
        with:
          pr: ${{ github.event.pull_request.number }}
```

No checkout step is needed: the CLI reads everything through the API. No
`packages: read` is needed either: the `@rmartz/pr-policy` CLI installs from npmjs
with no auth. (Action versions from before the move installed from GitHub Packages
and needed it.)

Name the job something other than `pr-policy`. The CLI posts its own check-run
and commit status named exactly `pr-policy`; a job with the same name would add
another, always-green entry under the name your ruleset requires.

### The `pr-policy` verdict: a check-run and a commit status

The verdict is posted twice: as the `pr-policy` check-run
and as a `pr-policy` commit status. A check-run posted with `GITHUB_TOKEN` is
filed into an existing check suite on the head commit. When a newer run of that
suite's workflow lands on the same commit, GitHub treats the suite as superseded
and the merge gate ignores the check-run, while the PR still shows it green
(rmartz/pr-policy#24). A commit status belongs to no suite, so it can't be
superseded.

**Grant `statuses: write`.** Without it the Action warns and posts only the
check-run, and the PR stays exposed to that "all green and blocked" state. The
`statuses` input doesn't turn this status off.

### Per-check statuses

Besides the `pr-policy` verdict, the Action posts one commit status per policy
check, named `<status-context> / <check>` (`pr-policy / title`,
`pr-policy / ci-change`, …). Each is `failure` when that check found something
the author can fix, a merge hold while it waits on something else, such as a
human sign-off, and `success` otherwise, with a description of what decided it.
So a reader sees which check failed or is holding the merge straight from the
PR's status list. What a hold looks like is set by the pr-policy version this
Action pins; see
[the check-run contract](https://github.com/rmartz/pr-policy/blob/main/docs/check-run-contract.md),
which describes the latest release.

- **Don't require them.** They're informational. `pr-policy` is the one required
  gate, and the set of checks grows with each CLI release; a required per-check
  status would need a ruleset edit every time.
- **Set `statuses: false`** to stop posting them. That leaves the `pr-policy`
  status alone.

### Repos without UAT: `skip-uat`

The UAT gate holds a PR until it's user-tested (`UAT passed`) or marked as not
needing it (`no UAT needed`), with a sign-off that
[hasn't gone stale](#when-a-sign-off-goes-stale-stale-uat). A
repo that chooses to skip UAT can turn the gate off in its caller. What the repo
ships is still user-facing to its consumers, so this is a decision to skip UAT,
not a claim that there is nothing to user-test:

```yaml
- uses: rmartz/pr-policy-action@<sha> # vX.Y.Z
  with:
    pr: ${{ github.event.pull_request.number }}
    skip-uat: true
```

The title and CI-change checks are unchanged. The UAT check doesn't run at all,
so no `pr-policy / uat` status is posted, and `pr-policy` can pass without a UAT
label. The default, `false`, keeps the gate.

- **It lives in the caller workflow on purpose.** A `pull_request_target` caller
  runs from the default branch, so a PR can't switch off a gate it would
  otherwise wait on. A setting in a file the PR could edit would let it do
  exactly that.
- **Keep the name and value literal.** Agents decide whether a repo uses UAT by
  reading its caller workflow on the default branch for a
  `rmartz/pr-policy-action` step with `skip-uat: true`. Pass it as a plain
  `true`, not through an expression or a variable, so both the gate and the
  agents read the same setting.

### When a sign-off goes stale: `stale-uat`

A UAT sign-off (`UAT passed`, `no UAT needed`) vouches for the head it was
applied on. `stale-uat` sets which later pushes make it stale. A stale sign-off
stops counting, so the gate holds until someone applies it again. When pr-policy
can tell from GitHub's recorded times that it predates the head, it also removes
the label; otherwise the `uat` status asks for it to be removed and applied
again:

| `stale-uat`            | A push that only updates the branch | Any other push |
| ---------------------- | ----------------------------------- | -------------- |
| `disabled`             | counts                              | counts         |
| `standard` _(default)_ | counts                              | stale          |
| `strict`               | stale                               | stale          |

Under `standard`, a branch update counts only when pr-policy can confirm it was
one; when GitHub can't be read, the gate holds and the label stays.

```yaml
- uses: rmartz/pr-policy-action@<sha> # vX.Y.Z
  with:
    pr: ${{ github.event.pull_request.number }}
    stale-uat: strict
```

Every mode still needs a trusted sign-off. `strict` costs one on every open PR
each time another merges, since each must catch up with its base. A valid value
does nothing with `skip-uat: true`. Like `skip-uat`, set it as a literal in the
caller workflow on the default branch, never somewhere a PR could change it.

**Check the value in review.** Any other value, an empty one or a different
case included, fails the run before anything is evaluated, even with `skip-uat:
true`. Nothing catches it on the PR that adds it, which is judged by the old
caller. Once it merges, every run fails:

- A new head gets no `pr-policy` verdict, so it can't merge. That includes the
  PR that fixes the caller, so the fix needs a merge by someone who can bypass
  the ruleset.
- A head that already passed keeps its green verdict, and label changes on it
  (a blocking label, a removed sign-off) are no longer evaluated.

What counts as a branch update, and why, is in
[pr-policy's UAT docs](https://github.com/rmartz/pr-policy/blob/main/docs/checks/uat.md#how-strictly-a-sign-off-goes-stale).

### Agent-made PRs: the attribution check

pr-policy's `attribution` check is on by default, from the Action release that
pins pr-policy 3.9.0. The description becomes the
squash commit, so a PR an agent made must end with exactly one attribution
footer: a `---` line, then one line such as `🤖 Created by <model>` or
`_Generated by [Claude Code](…)_`. A PR with no agent signal is human-made and
never judged, and neither is one a bot opened. What counts as a signal, and the
footer's exact rules, are in
[pr-policy's attribution docs](https://github.com/rmartz/pr-policy/blob/main/docs/checks/attribution.md).

A repo with no footer convention turns it off:

```yaml
- uses: rmartz/pr-policy-action@<sha> # vX.Y.Z
  with:
    pr: ${{ github.event.pull_request.number }}
    skip-attribution: true
```

The check doesn't run, so no `pr-policy / attribution` status is posted, and
the Action skips reading the commits' co-authors. The default, `false`, keeps it.

A repo whose agents leave other marks adds them, one per line:

```yaml
- uses: rmartz/pr-policy-action@<sha> # vX.Y.Z
  with:
    pr: ${{ github.event.pull_request.number }}
    agent-emails: |
      bot@example.com
    agent-branch-prefixes: |
      agent/
      codex/
    agent-names: |
      Codex
```

| Input                   | Marks a PR as agent-made when               | pr-policy's defaults    |
| ----------------------- | ------------------------------------------- | ----------------------- |
| `agent-emails`          | a commit has a co-author with this email    | `noreply@anthropic.com` |
| `agent-branch-prefixes` | its head branch starts with this prefix     | `claude/`               |
| `agent-names`           | a footer line names this agent as its maker | `Claude`, `Copilot`     |

An agent name also lets a footer line without a leading 🤖 count, such as
`Created by Codex`. Each entry is trimmed and a blank line is dropped. YAML has
no comments inside a `|` block, so a `#` line there is an entry too. The
entries add to the defaults and never replace them, so an empty input (the
default) runs the check exactly as pr-policy ships it. Like `skip-uat`, set
these in the caller workflow on the default branch, where a PR can't change
them.

### Dependabot linter bumps: `retitle-dependabot-ci`

pr-policy's title check blocks a version change to a CI-sensitive linter or
formatter (`eslint`, `prettier`, `black`, `ruff`, `pylint`) unless the title is
typed `ci` or a release type, because every in-flight PR must re-test against
the new tool. Dependabot titles those bumps `chore(deps-dev): …` or
`build(deps): …`, and its `commit-message.prefix` is per ecosystem, not per
group, so config can't fix it. Opt in to have the Action retitle them:

```yaml
- uses: rmartz/pr-policy-action@<sha> # vX.Y.Z
  with:
    pr: ${{ github.event.pull_request.number }}
    retitle-dependabot-ci: true
```

When the PR's author is `dependabot[bot]` and it bumps one of those tools, the
Action rewrites the type to `ci` and keeps the scope and subject
(`chore(deps-dev): bump prettier …` → `ci(deps-dev): bump prettier …`), then
evaluates the new title.

- **Never a release type.** A `feat`/`fix`/`perf`/`revert` title is left alone:
  demoting it would cancel a release. So is a title already typed `ci`, a PR
  with no sensitive bump, and any PR not opened by Dependabot.
- **Same detection as the check.** It calls the title check's own
  `sensitiveBumps`, so the retitle and the block always agree.
- **Runs on every event.** Dependabot may rewrite the title when it updates a
  grouped PR in place, so `synchronize` retitles again. The edit is idempotent.
- **Needs `pull-requests: write`**, which the caller already grants. If the edit
  fails, the Action warns and evaluates the title the PR still has.

The default, `false`, never touches a title.

### Why these event types

- `synchronize` keeps the verdict on the current head.
- `edited` re-evaluates when the title changes.
- `labeled` / `unlabeled` let a human's sign-off label (`CI change approved`,
  `UAT passed`, `no UAT needed`) clear its finding.
- `auto_merge_enabled` / `auto_merge_disabled` let the `auto-merge` check
  (added to pr-policy in rmartz/pr-policy#139) record which head auto-merge was
  armed on, in a marker PR comment. It trusts that marker only if its poster
  also posted the `pr-policy` commit status, so it relies on the
  `pull-requests: write` and `statuses: write` the caller above already grants.

### Why `pull_request_target`

Under `pull_request`, fork PRs and every Dependabot PR get a read-only token, so
the check-run and label could not be written on exactly the PRs that most often
touch workflow files. `pull_request_target` runs with a base-context write token.
That is safe here only because nothing checks out or runs the PR's code.

## 2. Make `pr-policy` required

Add a required status check named exactly **`pr-policy`** to the default-branch
ruleset. That name is a frozen contract
([rmartz/pr-policy check-run contract](https://github.com/rmartz/pr-policy/blob/main/docs/check-run-contract.md)).
The check-run and the commit status both satisfy it, and both come from the
GitHub Actions app, so a rule that pins the source to GitHub Actions still
matches.

## 3. Seed the labels

`CI approval needed` and `CI change approved` must exist. `ai-ensure-labels` (or
`~/.claude/scripts/ensure-labels.py`) seeds them with the standard roster.

## 4. Keep the pin current

Pin the Action by commit SHA with a `# vX.Y.Z` comment, and make sure
`.github/dependabot.yml` has a `github-actions` entry. Dependabot bumps the pin,
and a new CLI version reaches you as an ordinary PR.

## Upgrading to v2

v2 pins `@rmartz/pr-policy` 3, which dropped its dependency on the retired PR
automation (the `pr-lifecycle/sign-off` status and the `uat-label` check). In
every caller workflow:

1. **Remove the `sign-off-status-creators` input.** pr-policy no longer reads
   the sign-off status, so there is nothing to trust.
2. **Remove the `require-uat-label` input.** The check it turned on is gone.
3. **Remove the `status` trigger and its job filter,**
   `if: github.event_name != 'status' || github.event.context == 'pr-lifecycle/sign-off'`.
4. **Remove the `workflow_run` trigger on that automation's workflow**
   (`workflows: [pr-lifecycle]`, `types: [completed]`).
5. **Drop the `github.event.sha` and `github.event.workflow_run.head_sha`
   fallbacks** from the `concurrency` group, leaving
   `pr-policy-${{ github.event.pull_request.number }}`. They only served the two
   removed triggers.
6. **Drop a `node-version` below 26**, if the caller passes one. The CLI needs
   Node.js 26.

The result is the caller in [step 1](#1-add-the-caller-workflow).

A caller that misses a step doesn't break the gate. GitHub warns about an
unexpected input and ignores it. A leftover `status` or `workflow_run` run is
skipped with a warning that names the trigger to remove, so it doesn't go red
on every status posted to the repo.

pr-policy 3 stopped counting `tested` as `UAT passed`. Apply `UAT passed` on the
current head, or `no UAT needed`, instead. `escalation needed` was briefly
ignored too, but is honored again as a hold from v2.0.3: like `do not merge`,
`dnm` and `blocked`, it holds the merge while the PR carries it.
