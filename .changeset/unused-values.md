---
"unused-props": minor
---

Add unused prop values analysis.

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
