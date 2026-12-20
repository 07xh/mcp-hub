// Embed only non-sensitive build metadata. Do not copy the build environment.
const sha=process.env.GITHUB_SHA || process.env.CF_PAGES_COMMIT_SHA || '';
export const define={
  __CAMPUS_BUILD__: JSON.stringify({
    revision:/^[a-f0-9]{40}$/i.test(sha)?sha:'unknown',
    built_at:new Date().toISOString()
  })
};
