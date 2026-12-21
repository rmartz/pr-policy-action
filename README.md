# pr-policy-action

A composite GitHub Action that runs the
[`@rmartz/pr-policy`](https://github.com/rmartz/pr-policy) checks on a pull request
and posts the single blocking **`pr-policy`** verdict, as a check-run and a
matching commit status. Each check is a read-only classifier of the PR's own
content; the list lives in
[rmartz/pr-policy's docs](https://github.com/rmartz/pr-policy/blob/main/docs/checks/index.md).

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
  checks: write
  pull-requests: write
  contents: read
  statuses: write # the pr-policy commit status, plus one per policy check
concurrency:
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

Then require the `pr-policy` status on your default branch. Each policy check
also gets its own informational status (`pr-policy / title`,
`pr-policy / ci-change`, …) that shows whether it failed, is holding the
merge, or passed, so a reader sees which check is stopping the PR without opening
the check-run.

Every input is listed in [the inputs table](docs/overview.md#inputs) and
explained in the [consumer guide](docs/consuming.md).

## The attribution check

The release that pins `@rmartz/pr-policy` 3.9.0 turns on its `attribution`
check, which blocks an agent-made PR whose description doesn't end with one
attribution footer. A repo without that convention sets `skip-attribution: true`
([consumer guide](docs/consuming.md#agent-made-prs-the-attribution-check)).

## Upgrading to v2

v2 pins `@rmartz/pr-policy` 3, which dropped its dependency on the retired PR
automation, and needs Node.js 26. Its inputs and triggers for that automation
are gone; what a caller removes is in
[upgrading to v2](docs/consuming.md#upgrading-to-v2).

The full setup, and why this runs on `pull_request_target`, is in the
[consumer guide](docs/consuming.md).

The policy logic lives in `@rmartz/pr-policy`. This repo pins that CLI, wraps it
in [`action.yml`](action.yml), and re-releases itself whenever Dependabot bumps
the pin. See the [documentation](docs/index.md).

---

🤖 Created by Claude Opus 5.5
