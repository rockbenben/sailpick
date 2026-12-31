const test = require('node:test')
const assert = require('node:assert/strict')
const { checkRelease } = require('./.github/scripts/check-release.cjs')

const env = {
  GH_REPO: 'owner/project',
  GITHUB_REF_NAME: 'v1.0.0',
  BUILD_COMMIT: 'a'.repeat(40),
}
const repo = 'repos/owner/project'
const list = [repo + '/releases?per_page=100', '--paginate', '--slurp']
const ref = [repo + '/git/ref/tags/v1.0.0']
const commit = { type: 'commit', sha: env.BUILD_COMMIT }
const tag = { type: 'tag', sha: 'b'.repeat(40) }

function run(...responses) {
  checkRelease(env, (...args) => {
    const [expected, response] = responses.shift()
    assert.deepEqual(args, expected)
    if (response instanceof Error) throw response
    return response
  })
  assert.equal(responses.length, 0)
}

test('允许无 Release 且轻量标签指向构建提交', () => {
  run([list, [[]]], [ref, { object: commit }])
})

test('跳过其他版本并解析附注标签', () => {
  run(
    [list, [[{ tag_name: 'v0.9.0' }]]],
    [ref, { object: tag }],
    [[repo + '/git/tags/' + tag.sha], { object: commit }],
  )
})

test('分页查询失败或结果不完整时中止', () => {
  assert.throws(() => run([list, Error('HTTP 403')]), /HTTP 403/)
  for (const result of [[], [null], [[{}]]])
    assert.throws(() => run([list, result]), /Invalid release|Missing release/)
})

test('保护后续分页中的空草稿、人工正文草稿和正式发布', () => {
  for (const [draft, body] of [
    [true, ''],
    [true, '人工说明'],
    [false, '正式版'],
  ]) {
    const release = { tag_name: env.GITHUB_REF_NAME, draft, body }
    const pages = [[{ tag_name: 'v0.9.0' }], [release]]
    assert.throws(() => run([list, pages]), /Release already exists/)
    assert.equal(release.body, body)
  }
})

test('远程标签删除、移动或指向非提交对象时中止', () => {
  assert.throws(() => run([list, [[]]], [ref, Error('HTTP 404')]), /HTTP 404/)
  for (const object of [
    { ...commit, sha: 'c'.repeat(40) },
    { ...commit, type: 'tree' },
  ])
    assert.throws(
      () => run([list, [[]]], [ref, { object }]),
      /expected build commit/,
    )
})
