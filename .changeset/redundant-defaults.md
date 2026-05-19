---
"unused-props": minor
---

Add redundant-defaults analysis.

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
