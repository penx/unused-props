---
"unused-props": minor
---

Two improvements based on user feedback:

**Spread triage.** Findings now expose `nonSpreadCallers` alongside the
existing `spreadCallers`. When some real callers wrote attributes
explicitly *without* the unused prop, the human-readable output leans
toward "likely dead" instead of just "may be passed through":

```
src/Icon.tsx:6  Icon
  2 caller(s), 1 with {...spread}
    - size  (optional)
  Note: 1 caller(s) wrote attributes without these props (likely dead);
        1 caller(s) use {...spread} (may pass them through).
```

When *every* real caller uses spread, the warning still flags genuine
ambiguity.

**Namespaced JSX tags (`<Card.Title>`).** The scanner now resolves
`PropertyAccessExpression` tag names. Subcomponents declared as top-level
variables and attached via `export const Card = { Title, Body }` (the
shorthand-property pattern) are recognised as real callers, so their own
props are correctly analysed. Previously these usages were silently
ignored.
