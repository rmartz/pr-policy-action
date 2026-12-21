---
type: Reference
title: What pr-policy-action is
description: The composite Action that installs a pinned @rmartz/pr-policy CLI, evaluates one PR, and posts the blocking pr-policy verdict (a check-run and a matching commit status), one informational status per check, and the labels the CLI owns — its inputs and what it never does.
tags: [pr-policy, action, overview]
---

# What pr-policy-action is

A composite GitHub Action. It installs the `@rmartz/pr-policy` CLI version pinned
in this repo's lockfile, then evaluates one PR through its library API (what
`pr-policy evaluate` does). A run from a `status` or `workflow_run` trigger,
which v1 callers used for the retired PR automation, is skipped with a warning
([consuming.md](consuming.md#upgrading-to-v2)). It:

1. reads the PR's title, labels, changed files, and both sides of every changed
   `.github/workflows/**` file through the API;
2. runs every registered policy check, minus the UAT gate when `skip-uat` is
   set and the attribution check when `skip-attribution` is, with the UAT
   sign-off strictness `stale-uat` sets and any extra agent signals the
   `agent-*` inputs add (the list lives in
   [rmartz/pr-policy's docs](https://github.com/rmartz/pr-policy/blob/main/docs/checks/index.md));
3. posts the `pr-policy` verdict on the PR head, as a check-run and a matching
   commit status: `failure` on a finding the author can fix, a merge hold
   while the PR waits on something else, such as a human sign-off, otherwise
   `success`. [The check-run contract](https://github.com/rmartz/pr-policy/blob/main/docs/check-run-contract.md)
   says what a hold looks like.
   The status keeps the gate working when GitHub supersedes the check-run's
   check suite ([consuming.md](consuming.md#the-pr-policy-verdict-a-check-run-and-a-commit-status));
4. writes the labels its checks own outright (`CI approval needed`,
   `UAT needed`), and removes a `UAT passed` or `no UAT needed` that has
   [gone stale](consuming.md#when-a-sign-off-goes-stale-stale-uat), when it
   can tell from GitHub's recorded times. It never
   applies either sign-off. The removal needs no permission beyond
   `pull-requests: write`;
5. posts one commit status per check, `pr-policy / <check>`: `failure` on a
   blocking finding, a merge hold while that check waits, otherwise `success`.
   pr-policy derives the state and the description, which carries the finding
   that decided it. These statuses
   are informational; `pr-policy` stays the one required gate.

It never checks out or executes the PR's code, and never applies
`CI change approved`: that is the human sign-off the CI gate exists to require.
Besides those labels, the one thing it may change on the PR is the title of a Dependabot
linter/formatter bump, and only with `retitle-dependabot-ci`
([consuming.md](consuming.md#dependabot-linter-bumps-retitle-dependabot-ci)).

## Inputs

| Input                   | Default               | Meaning                                                                            |
| ----------------------- | --------------------- | ---------------------------------------------------------------------------------- |
| `pr`                    | _(none)_              | The PR number (`github.event.pull_request.number`).                                |
| `token`                 | `${{ github.token }}` | Installs the CLI, reads the PR, posts the check-run and statuses, writes labels.   |
| `node-version`          | `'26'`                | Node.js version the CLI runs under (current LTS, and the CLI's minimum).           |
| `statuses`              | `'true'`              | Post one commit status per check. `'false'` turns it off.                          |
| `status-context`        | `'pr-policy'`         | Status name prefix: `<prefix> / <check>`.                                          |
| `skip-uat`              | `'false'`             | `'true'` drops the UAT gate, for a repo that skips UAT by choice.                  |
| `stale-uat`             | `'standard'`          | When a push makes a UAT sign-off stale: `disabled`, `standard`, or `strict`.       |
| `skip-attribution`      | `'false'`             | `'true'` drops the attribution-footer check, for a repo with no footer convention. |
| `agent-emails`          | `''`                  | More co-author emails that mark a PR as agent-made, one per line.                  |
| `agent-branch-prefixes` | `''`                  | More head-branch prefixes that mark a PR as agent-made, one per line.              |
| `agent-names`           | `''`                  | More agent names a footer line may name, one per line.                             |
| `retitle-dependabot-ci` | `'false'`             | `'true'` retitles a Dependabot linter/formatter bump to `ci` before evaluating.    |

The `agent-*` lists add to pr-policy's defaults and never replace them
([consuming.md](consuming.md#agent-made-prs-the-attribution-check)).

There is no `version` input. The CLI version is the one pinned in this Action's
lockfile, so an Action ref is a reproducible policy.
