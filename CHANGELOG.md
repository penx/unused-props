# unused-props

## 0.3.0

### Minor Changes

- 5942a4b: Resolve more JSX expressions to literal values, reducing false
  `hasDynamicCallers` flags on common React patterns.

  Previously the scanner only resolved single-literal expressions (`"a"`,
  `Size.S`, `"x" as const`). Now it also handles:

  - **Ternary**: `<Foo prop={cond ? "a" : "b"} />` — both branches count
    as passed.
  - **Nullish coalescing and logical OR**: `<Foo prop={x ?? "default"} />`
    and `<Foo prop={x || "default"} />` — both sides count as passed.
  - **Variables typed as union of literals**: `<Foo prop={x} />` where
    `x: "a" | "b"` — every member of the union counts as passed.

  Concretely, for a prop typed `"info" | "warn" | "error"`, a caller doing
  `<Foo tone={isErr ? "error" : "info"} />` will only leave `"warn"` as
  unused — previously every value would be reported with a "dynamic"
  warning. Truly unresolvable expressions (function calls returning
  `string`, `any` casts) still mark the finding as dynamic.

- 28a8f8e: Add redundant-defaults analysis.

  For each component prop with a destructuring default (`{ prefix =
"Hello, " }`), the scanner now reports the default as redundant when no
  real caller overrides it — every caller either omits the prop or passes
  the default value explicitly. Suggests the prop can be removed or its
  default dropped.

  The analysis only fires when at least one caller exercises the default
  (omits or passes it); fully unused props are already covered by the
  existing analysis and are skipped here to avoid duplication.

  New API:

  - `ScanResult.redundantDefaults: RedundantDefaultFinding[]`
  - JSON report gains `redundantDefaults` and `componentsWithRedundantDefaults`
  - CLI flag `--error-on-redundant-defaults` escalates exit code to 1 when
    any are found (default: informational only)

## 0.2.0

### Major Changes

- 3c99f87: Remove `--include-ignored` flag (CLI + `ScanOptions.includeIgnored`).

  The flag was redundant with `--ignore-callers ""` (or any unsatisfiable
  override) — both produce identical findings. `--ignore-callers` is now the
  single mechanism for controlling which callers count.

  **Breaking changes:**

  - CLI: `--include-ignored` removed. To count every caller as real, pass an
    unsatisfiable glob, e.g. `--ignore-callers __never__`.
  - `ScanOptions`: `includeIgnored` field removed.
  - `ScanResult.options`: `includeIgnored` field removed.
  - JSON report: `includeIgnored` field removed.

### Minor Changes

- 1d938f1: Two improvements based on user feedback:

  **Spread triage.** Findings now expose `nonSpreadCallers` alongside the
  existing `spreadCallers`. When some real callers wrote attributes
  explicitly _without_ the unused prop, the human-readable output leans
  toward "likely dead" instead of just "may be passed through":

  ```
  src/Icon.tsx:6  Icon
    2 caller(s), 1 with {...spread}
      - size  (optional)
    Note: 1 caller(s) wrote attributes without these props (likely dead);
          1 caller(s) use {...spread} (may pass them through).
  ```

  When _every_ real caller uses spread, the warning still flags genuine
  ambiguity.

  **Namespaced JSX tags (`<Card.Title>`).** The scanner now resolves
  `PropertyAccessExpression` tag names. Subcomponents declared as top-level
  variables and attached via `export const Card = { Title, Body }` (the
  shorthand-property pattern) are recognised as real callers, so their own
  props are correctly analysed. Previously these usages were silently
  ignored.

- c95214c: Add unused prop values analysis.

  For every prop whose type is a string/number literal union, `boolean`, or
  a TS enum, the scanner now reports declared values that no real caller
  passes. `null` and `undefined` count as first-class candidates when they
  appear in the union; optional props (`prop?: T`) implicitly include
  `undefined`. Destructuring defaults (`({ priority = "primary" }) => …`)
  count as passing the default value; for optional props with no default, a
  caller that omits the prop satisfies `undefined`.

  `Size.S`-style enum-member references and `"x" as const` expressions
  resolve via the type checker to specific values. Variables whose type is
  the full union are treated as dynamic — the finding is still emitted but
  annotated with a warning that listed "unused" values may actually be
  passed.

  By default these findings are informational and don't change the exit
  code. The new `--error-on-unused-values` flag escalates to a non-zero
  exit, suitable for CI use.

  `ScanResult` gains an `unusedValues: UnusedValuesFinding[]` field; the
  JSON report gains `unusedValues` and `componentsWithUnusedValues`.
