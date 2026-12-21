// The `selectChecks` and `gatherFacts` options from the Action's inputs
// (INPUT_* env vars set by action.yml). The caller workflow sets these, never
// the PR: a pull_request_target caller runs from the base branch, so a PR can't
// loosen a gate it would wait on.
//
// - skip-uat, skip-attribution: only the literal 'true' drops the check;
//   anything else keeps it.
// - stale-uat: passed through as given. action.yml always sets it ('standard'
//   by default), and the library throws on any string that isn't a mode, the
//   empty one included, so a typo fails the run instead of quietly running a
//   different gate. Only an unset variable falls back to the library default.
// - agent-emails, agent-branch-prefixes, agent-names: one entry per line,
//   trimmed, blank lines dropped. They add to the library's default agent
//   signals, so an empty input leaves the defaults as they are.
export function policyOptions(env) {
  return {
    skipUat: env.INPUT_SKIP_UAT === 'true',
    staleUat: env.INPUT_STALE_UAT,
    skipAttribution: skipAttribution(env),
    agentSignals: {
      coAuthorEmails: lines(env.INPUT_AGENT_EMAILS),
      branchPrefixes: lines(env.INPUT_AGENT_BRANCH_PREFIXES),
      names: lines(env.INPUT_AGENT_NAMES),
    },
  };
}

// With the attribution check off, gatherFacts skips reading the commits'
// co-authors, as the CLI does under --skip-attribution.
export function gatherOptions(env) {
  return { skipAttribution: skipAttribution(env) };
}

function skipAttribution(env) {
  return env.INPUT_SKIP_ATTRIBUTION === 'true';
}

// A newline-separated list input, as a list: each line trimmed, blanks dropped.
export function lines(value) {
  return (value ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
}
