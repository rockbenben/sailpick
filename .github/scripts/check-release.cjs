const { execFileSync } = require('node:child_process')

function api(...args) {
  return JSON.parse(
    execFileSync('gh', ['api', ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'inherit'],
      maxBuffer: 64 * 1024 * 1024,
    }),
  )
}

function checkRelease(
  { GH_REPO, GITHUB_REF_NAME: tag, BUILD_COMMIT: commit },
  request = api,
) {
  if (!GH_REPO || !tag || !/^[0-9a-f]{40}$/.test(commit))
    throw Error('Missing repository, tag or build commit')

  const repo = 'repos/' + GH_REPO
  // The write token can see drafts. Only a complete, successful listing proves absence.
  const pages = request(
    repo + '/releases?per_page=100',
    '--paginate',
    '--slurp',
  )
  if (!Array.isArray(pages) || !pages.length || !pages.every(Array.isArray))
    throw Error('Invalid release listing')
  for (const page of pages) {
    for (const release of page) {
      if (!release?.tag_name) throw Error('Missing release tag')
      if (release.tag_name === tag)
        throw Error(
          'Release already exists. Preserve the existing draft or published assets.',
        )
    }
  }

  const git = repo + '/git/'
  let { object } = request(git + 'ref/tags/' + encodeURIComponent(tag))
  // Annotated tags point at tag objects, which may themselves wrap another tag.
  while (object.type === 'tag') {
    object = request(git + 'tags/' + object.sha).object
  }
  if (object.type !== 'commit' || object.sha !== commit)
    throw Error(
      `Remote ${tag} points to ${object.sha}, expected build commit ${commit}`,
    )
}

if (require.main === module) checkRelease(process.env)
module.exports = { checkRelease }
