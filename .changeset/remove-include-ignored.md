---
"unused-props": major
---

Remove `--include-ignored` flag (CLI + `ScanOptions.includeIgnored`).

The flag was redundant with `--ignore-callers ""` (or any unsatisfiable
override) — both produce identical findings. `--ignore-callers` is now the
single mechanism for controlling which callers count.

**Breaking changes:**

- CLI: `--include-ignored` removed. To count every caller as real, pass an
  unsatisfiable glob, e.g. `--ignore-callers __never__`.
- `ScanOptions`: `includeIgnored` field removed.
- `ScanResult.options`: `includeIgnored` field removed.
- JSON report: `includeIgnored` field removed.
