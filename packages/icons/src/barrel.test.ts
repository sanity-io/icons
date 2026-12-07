import {readdirSync} from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

// TypeScript 7's npm package no longer ships the JS compiler API (`ts.sys`,
// `ts.createLanguageService`, …), so the language service driving these probes
// comes from the official `@typescript/typescript6` compat package instead.
import ts from '@typescript/typescript6'
import {describe, expect, test} from 'vitest'

const SRC_PATH = path.dirname(fileURLToPath(import.meta.url))

const iconExportNames = readdirSync(path.join(SRC_PATH, 'exports'))
  .filter((file) => file.endsWith('.tsx'))
  .map((file) => file.slice(0, -'.tsx'.length))
  .toSorted()

// The root entry's real (runtime-backed) exports. Everything else on the barrel must be a
// generated `@deprecated` tombstone for a per-icon barrel export that was removed in v5.
const dynamicExportNames = [
  'Icon',
  'IconComponent',
  'IconImporter',
  'IconImports',
  'IconMap',
  'IconProps',
  'IconSymbol',
  'iconImports',
  'icons',
]

function tombstoneMessage(exportName: string) {
  return `\`${exportName}Icon\` was removed from the \`@sanity/icons\` root entry, import it from \`@sanity/icons/${exportName}\``
}

const barrelProbe = path.join(SRC_PATH, '__probe_barrel__.ts')
const movedIconProbe = path.join(SRC_PATH, '__probe_moved_barrel_icon__.ts')
const deletedIconProbe = path.join(SRC_PATH, '__probe_deleted_barrel_icon__.ts')
const subpathProbe = path.join(SRC_PATH, '__probe_subpath__.ts')

// One probe per way a moved icon gets used, each of which must fail type checking.
const movedIconUseProbes = {
  // e.g. the `icon` option of a Sanity schema type
  value: path.join(SRC_PATH, '__probe_moved_barrel_icon_value__.ts'),
  JSX: path.join(SRC_PATH, '__probe_moved_barrel_icon_jsx__.tsx'),
  call: path.join(SRC_PATH, '__probe_moved_barrel_icon_call__.ts'),
  type: path.join(SRC_PATH, '__probe_moved_barrel_icon_type__.ts'),
}

// In-memory consumer files probing the import styles against the source entry points
// (the same modules the published `exports` map points to in development).
const probes: Record<string, string> = {
  [barrelProbe]: [
    `import {Icon, iconImports, icons, type IconComponent, type IconImporter, type IconImports, type IconMap, type IconSymbol} from './index'`,
    `const rocket: IconComponent = icons['rocket' satisfies IconSymbol]`,
    `const loadRocket: IconImporter = iconImports['rocket' satisfies IconSymbol]`,
    `const imports: IconImports = iconImports`,
    `const map: IconMap = icons`,
    `console.log(Icon, rocket, loadRocket, imports, map)`,
    ``,
  ].join('\n'),
  [movedIconProbe]: [
    `import {AccessDeniedIcon} from './index'`,
    `console.log(AccessDeniedIcon)`,
    ``,
  ].join('\n'),
  [movedIconUseProbes.value]: [
    `import type {ComponentType, ReactNode} from 'react'`,
    `import {AccessDeniedIcon} from './index'`,
    `const schemaType: {icon?: ComponentType | ReactNode} = {icon: AccessDeniedIcon}`,
    `console.log(schemaType)`,
    ``,
  ].join('\n'),
  [movedIconUseProbes.JSX]: [
    `import {AccessDeniedIcon} from './index'`,
    `console.log(<AccessDeniedIcon />)`,
    ``,
  ].join('\n'),
  [movedIconUseProbes.call]: [
    `import {AccessDeniedIcon} from './index'`,
    `console.log(AccessDeniedIcon({}))`,
    ``,
  ].join('\n'),
  [movedIconUseProbes.type]: [
    `import type {ComponentProps} from 'react'`,
    `import {AccessDeniedIcon} from './index'`,
    `export type AccessDeniedIconProps = ComponentProps<typeof AccessDeniedIcon>`,
    ``,
  ].join('\n'),
  [deletedIconProbe]: [
    `import {ThisIconNeverExistedIcon} from './index'`,
    `console.log(ThisIconNeverExistedIcon)`,
    ``,
  ].join('\n'),
  [subpathProbe]: [
    `import {AccessDeniedIcon} from './exports/AccessDenied'`,
    `import LazyDefault from './exports/AccessDenied'`,
    `console.log(AccessDeniedIcon, LazyDefault)`,
    ``,
  ].join('\n'),
}

function createLanguageService() {
  const fileNames = Object.keys(probes)
  const options: ts.CompilerOptions = {
    strict: true,
    noEmit: true,
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    jsx: ts.JsxEmit.ReactJSX,
    skipLibCheck: true,
  }

  const host: ts.LanguageServiceHost = {
    getScriptFileNames: () => fileNames,
    getScriptVersion: () => '1',
    getScriptSnapshot: (fileName) => {
      const contents = probes[fileName] ?? ts.sys.readFile(fileName)
      return contents === undefined ? undefined : ts.ScriptSnapshot.fromString(contents)
    },
    getCurrentDirectory: () => SRC_PATH,
    getCompilationSettings: () => options,
    getDefaultLibFileName: (opts) => ts.getDefaultLibFilePath(opts),
    fileExists: (fileName) => fileName in probes || ts.sys.fileExists(fileName),
    readFile: (fileName) => probes[fileName] ?? ts.sys.readFile(fileName),
    directoryExists: (directoryName) => ts.sys.directoryExists(directoryName),
    getDirectories: (directoryName) => ts.sys.getDirectories(directoryName),
    realpath: (filePath) => (ts.sys.realpath ? ts.sys.realpath(filePath) : filePath),
  }

  return ts.createLanguageService(host, ts.createDocumentRegistry())
}

describe('root entry surface', () => {
  const languageService = createLanguageService()

  function getSemanticErrors(probe: string) {
    return languageService
      .getSemanticDiagnostics(probe)
      .filter((diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error)
  }

  function getDeprecations(probe: string) {
    return languageService
      .getSuggestionDiagnostics(probe)
      .filter((diagnostic) => diagnostic.reportsDeprecated)
  }

  test('the dynamic barrel exports type-check without deprecations', () => {
    expect(getSemanticErrors(barrelProbe)).toEqual([])
    expect(getDeprecations(barrelProbe)).toEqual([])
  })

  test('importing a moved icon from the barrel resolves to a deprecated tombstone', () => {
    // The import itself is not a hard type error, unlike an icon that never existed…
    expect(getSemanticErrors(movedIconProbe)).toEqual([])

    // …but every use of it is flagged as deprecated, which is what strikes the import through
    // in editors and surfaces the "import it from its subpath" guidance.
    const deprecations = getDeprecations(movedIconProbe)
    expect(deprecations.length).toBeGreaterThan(0)
    expect(
      deprecations.map((diagnostic) =>
        ts.flattenDiagnosticMessageText(diagnostic.messageText, ' '),
      ),
    ).toContain(`'AccessDeniedIcon' is deprecated.`)
  })

  test.each(Object.entries(movedIconUseProbes))(
    'using a moved icon in %s position fails type checking with a message naming its subpath',
    (_position, probe) => {
      const messages = getSemanticErrors(probe).map((diagnostic) =>
        ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'),
      )

      expect(messages.length).toBeGreaterThan(0)
      expect(messages.join('\n')).toContain(tombstoneMessage('AccessDenied'))
    },
  )

  test('importing an icon that never existed from the barrel is still a hard type error', () => {
    const errors = getSemanticErrors(deletedIconProbe)

    expect(errors.map((diagnostic) => diagnostic.code)).toContain(2305)
    expect(
      errors.map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, ' ')),
    ).toContain(`Module '"./index"' has no exported member 'ThisIconNeverExistedIcon'.`)
  })

  test('importing an icon from its subpath type-checks without deprecations', () => {
    expect(getSemanticErrors(subpathProbe)).toEqual([])
    expect(getDeprecations(subpathProbe)).toEqual([])
  })

  test('every icon has a `@deprecated` tombstone pointing at its subpath, and nothing more', () => {
    const program = languageService.getProgram()
    if (!program) throw new Error('no program')

    const checker = program.getTypeChecker()
    const barrelSourceFile = program.getSourceFile(path.join(SRC_PATH, 'index.ts'))
    if (!barrelSourceFile) throw new Error('no source file for the root entry')

    const moduleSymbol = checker.getSymbolAtLocation(barrelSourceFile)
    if (!moduleSymbol) throw new Error('no module symbol for the root entry')

    const exports = new Map(
      checker.getExportsOfModule(moduleSymbol).map((symbol) => [symbol.getName(), symbol]),
    )

    // The barrel exposes exactly the dynamic exports plus one tombstone per icon – no
    // tombstones for icons that no longer exist (those must stay hard errors), none missing.
    expect([...exports.keys()].toSorted()).toEqual(
      [...dynamicExportNames, ...iconExportNames.map((name) => `${name}Icon`)].toSorted(),
    )

    for (const exportName of iconExportNames) {
      const symbol = exports.get(`${exportName}Icon`)
      if (!symbol) throw new Error(`no tombstone for ${exportName}Icon`)

      const declaration = symbol.valueDeclaration
      if (!declaration) throw new Error(`no value declaration for ${exportName}Icon`)

      const type = checker.getTypeOfSymbolAtLocation(symbol, declaration)
      expect(checker.typeToString(type, undefined, ts.TypeFormatFlags.NoTruncation)).toBe(
        `Tombstone<"${tombstoneMessage(exportName)}">`,
      )

      const deprecated = symbol
        .getJsDocTags(checker)
        .find((jsDocTag) => jsDocTag.name === 'deprecated')
      const tagText = (deprecated?.text ?? []).map((part) => part.text).join('')
      expect(tagText).toContain(`import {${exportName}Icon} from '@sanity/icons/${exportName}'`)
    }
  })
})
