// @vitest-environment node
import {build, type UserConfig} from 'tsdown'
import {beforeAll, describe, expect, test} from 'vitest'

import config from '../tsdown.config'

async function bundle(options: UserConfig): Promise<Map<string, string>> {
  const {bundles} = await build({
    ...options,
    // Leave `dist` and `package.json` alone
    clean: false,
    config: false,
    dts: false,
    exports: false,
    logLevel: 'silent',
    publint: false,
    write: false,
  })

  return new Map(
    bundles
      .flatMap(({chunks}) => chunks)
      .flatMap((chunk) => (chunk.type === 'chunk' ? [[chunk.fileName, chunk.code] as const] : [])),
  )
}

describe('published builds', () => {
  let defaultBuild: Map<string, string>
  let reactServerBuild: Map<string, string>

  beforeAll(async () => {
    const [defaultConfig, reactServerConfig] = await config
    if (!defaultConfig || !reactServerConfig) throw new Error('Expected two build configs')

    defaultBuild = await bundle(defaultConfig)
    reactServerBuild = await bundle(reactServerConfig)
  }, 30_000)

  test('every entry has a `react-server` build', () => {
    expect(defaultBuild.size).toBeGreaterThan(1)
    expect([...reactServerBuild.keys()].toSorted()).toEqual(
      [...defaultBuild.keys()].map((name) => name.replace(/\.js$/, '.react-server.js')).toSorted(),
    )
  })

  test('the `react-server` build has no refs and never loads the compiler runtime', () => {
    for (const [name, code] of reactServerBuild) {
      expect(code, name).toContain('data-sanity-icon')
      expect(code, name).not.toMatch(/\b(forwardRef|ref)\b/)
      expect(code, name).not.toContain('compiler-runtime')
    }
  })

  test('the `react-server` root entry loads the `react-server` icons', () => {
    expect(reactServerBuild.get('index.react-server.js')).toContain(
      'import("./Rocket.react-server.js")',
    )
  })

  // React 18 has neither ref-as-prop nor `react/compiler-runtime`.
  test('the default build supports React 18', () => {
    for (const [name, code] of defaultBuild) {
      expect(code, name).toContain('forwardRef(')
      expect(code, name).not.toContain('compiler-runtime')
    }
  })
})
