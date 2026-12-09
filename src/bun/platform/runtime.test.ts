import { describe, expect, test } from 'bun:test'
import { isAbsolute } from 'node:path'
import { devDataRootFrom } from './runtime'

describe('devDataRootFrom (CODICTATE_DATA_ROOT)', () => {
  test('is the root on a dev build', () => {
    expect(devDataRootFrom('/tmp/codictate-fresh', 'dev')).toBe(
      '/tmp/codictate-fresh'
    )
  })

  test('is never active on stable or canary, whatever the env says', () => {
    expect(devDataRootFrom('/tmp/codictate-fresh', 'stable')).toBeNull()
    expect(devDataRootFrom('/tmp/codictate-fresh', 'canary')).toBeNull()
  })

  test('unset or empty is no override', () => {
    expect(devDataRootFrom(undefined, 'dev')).toBeNull()
    expect(devDataRootFrom('', 'dev')).toBeNull()
    expect(devDataRootFrom('  ', 'dev')).toBeNull()
  })

  test('a relative root is made absolute', () => {
    const root = devDataRootFrom('fresh-data', 'dev')
    expect(root).not.toBeNull()
    expect(isAbsolute(root!)).toBe(true)
  })
})
