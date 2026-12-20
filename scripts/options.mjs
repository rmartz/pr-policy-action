// The `selectChecks` options from the Action's inputs (INPUT_* env vars set by
// action.yml). The caller workflow sets these, never the PR: a
// pull_request_target caller runs from the base branch, so a PR can't loosen a
// gate it would wait on.
//
// - skip-uat: only the literal 'true' drops the UAT gate; anything else keeps it.
// - stale-uat: passed through as given. action.yml defaults it to 'standard',
//   and the library throws on an unknown or empty value, so a typo fails the
//   run instead of quietly running a different gate.
export function policyOptions(env) {
  return {
    skipUat: env.INPUT_SKIP_UAT === 'true',
    staleUat: env.INPUT_STALE_UAT,
  };
}
