---
"unused-props": minor
---

Resolve more JSX expressions to literal values, reducing false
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
