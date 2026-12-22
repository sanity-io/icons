import {defineConfig} from '@sanity/tsdown-config'
import type {UserConfig} from 'tsdown'

type Plugins = UserConfig['plugins']

/**
 * The React Compiler's SSR output removes `ref` from DOM elements but keeps the `forwardRef` call
 * around the component. Server Components have no refs, so this unwraps `forwardRef(function …)`
 * to a plain function without the `ref` parameter, and removes every `ref={ref}` that read it.
 *
 * Code is blanked out rather than removed, so every position stays valid without a source map.
 */
function unwrapForwardRef(): Plugins {
  return {
    name: 'sanity-icons:unwrap-forward-ref',
    transform: {
      filter: {id: /\.tsx$/, code: 'forwardRef('},
      handler(code) {
        let result = code
        const blank = (start: number, end: number) => {
          result = result.slice(0, start) + ' '.repeat(end - start) + result.slice(end)
        }

        for (const node of this.parse(code, {lang: 'tsx'}).body) {
          if (node.type !== 'ExportNamedDeclaration') continue
          if (node.declaration?.type !== 'VariableDeclaration') continue

          for (const {init} of node.declaration.declarations) {
            if (init?.type !== 'CallExpression') continue
            if (init.callee.type !== 'Identifier' || init.callee.name !== 'forwardRef') continue
            const [render] = init.arguments
            if (render?.type !== 'FunctionExpression') continue

            blank(init.start, render.start)
            blank(render.end, init.end)
            const [props, ref] = render.params
            if (props && ref) blank(props.end, ref.end)
            for (const {index, 0: attribute} of code
              .slice(render.start, render.end)
              .matchAll(/\bref=\{ref\}/g)) {
              blank(render.start + index, render.start + index + attribute.length)
            }
          }
        }

        return {code: result, map: null}
      },
    },
  }
}

/**
 * Compiled client output imports `react/compiler-runtime`, which React 18 doesn't have, and the
 * `react` peer range spans both majors. So only the `react-server` build runs the compiler.
 */
function withoutReactCompiler(plugins: Plugins): Plugins {
  return [plugins]
    .flat()
    .filter((plugin) => !(plugin && 'name' in plugin && plugin.name === 'vite:react-compiler'))
}

async function resolveConfig(): Promise<UserConfig[]> {
  const [defaultConfig, reactServerConfig] = await defineConfig({
    tsconfig: './tsconfig.dist.json',
    entry: ['./src/index.ts', {'*': './src/exports/*.tsx'}],
    reactCompiler: {reactServer: true, experimentalSsrTransform: true},
  })

  return [
    {...defaultConfig, plugins: withoutReactCompiler(defaultConfig?.plugins)},
    {...reactServerConfig, plugins: [unwrapForwardRef(), reactServerConfig?.plugins]},
  ]
}

const config: Promise<UserConfig[]> = resolveConfig()

export default config
