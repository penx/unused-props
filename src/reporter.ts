import type {
  Finding,
  LiteralValue,
  RedundantDefaultFinding,
  ScanResult,
  UnusedValuesFinding,
} from "./types.js";

export interface ReportContext {
  reportPath: string | undefined;
}

export function formatJson(result: ScanResult): string {
  const componentsWithUnusedValues = new Set(
    result.unusedValues.map((u) => `${u.filePath}:${u.line}`),
  ).size;
  const componentsWithRedundantDefaults = new Set(
    result.redundantDefaults.map((r) => `${r.filePath}:${r.line}`),
  ).size;
  return JSON.stringify(
    {
      generatedAt: new Date().toISOString(),
      ignoreCallerPatterns: result.options.ignoreCallerPatterns,
      componentsScanned: result.componentsScanned,
      componentsWithUnusedProps: result.findings.length,
      componentsWithUnusedValues,
      componentsWithRedundantDefaults,
      findings: result.findings,
      unusedValues: result.unusedValues,
      redundantDefaults: result.redundantDefaults,
    },
    null,
    2,
  );
}

export function formatHuman(result: ScanResult, ctx: ReportContext): string {
  const { findings, unusedValues, componentsScanned } = result;
  const lines: string[] = [];

  lines.push("");
  lines.push(`Scanned ${componentsScanned} components with declared own props.`);
  lines.push(
    `Found ${findings.length} component(s) with at least one prop never passed by a caller (excluding ignored callers).`,
  );
  lines.push("");

  for (const f of findings) {
    lines.push(`${f.filePath}:${f.line}  ${f.component}`);
    lines.push(`  ${describeCallers(f)}`);
    for (const prop of f.unusedProps) {
      const marks: string[] = [];
      if (prop.optional) marks.push("optional");
      if (prop.passedOnlyInIgnoredCallers) marks.push("passed only in ignored callers");
      lines.push(`    - ${prop.name}${marks.length ? `  (${marks.join(", ")})` : ""}`);
    }
    if (f.spreadCallers > 0) {
      if (f.nonSpreadCallers === 0) {
        lines.push(
          `  Warning: all ${f.spreadCallers} real caller(s) use {...spread} — cannot determine from explicit attributes whether these props are passed.`,
        );
      } else {
        lines.push(
          `  Note: ${f.nonSpreadCallers} caller(s) wrote attributes without these props (likely dead); ${f.spreadCallers} caller(s) use {...spread} (may pass them through).`,
        );
      }
    }
    lines.push("");
  }

  if (unusedValues.length > 0) {
    lines.push("");
    lines.push(`Unused prop values (informational by default):`);
    lines.push("");
    for (const v of unusedValues) {
      lines.push(`${v.filePath}:${v.line}  ${v.component}`);
      lines.push(`  prop "${v.prop}": ${v.declType}`);
      lines.push(`    unused: ${formatValueList(v.unused, v.hasUnusedUndefined)}`);
      if (v.defaultValue !== undefined) {
        lines.push(`    (default ${formatValue(v.defaultValue)} treated as passed)`);
      }
      if (v.hasDynamicCallers) {
        lines.push(
          `    Warning: caller(s) pass dynamic expressions for this prop — listed values may be passed.`,
        );
      }
      if (v.hasSpreadCallers) {
        lines.push(
          `    Warning: caller(s) use {...spread} on this component — values may be passed through.`,
        );
      }
      lines.push("");
    }
  }

  if (result.redundantDefaults.length > 0) {
    lines.push("");
    lines.push("Redundant prop defaults (informational by default):");
    lines.push("");
    for (const r of result.redundantDefaults) {
      lines.push(`${r.filePath}:${r.line}  ${r.component}`);
      lines.push(`  prop "${r.prop}": default ${formatValue(r.defaultValue)}`);
      lines.push(`    ${describeRedundantDefault(r)}`);
      if (r.hasDynamicCallers) {
        lines.push(
          `    Warning: caller(s) pass dynamic expressions — the default may be overridden in ways we can't detect.`,
        );
      }
      if (r.hasSpreadCallers) {
        lines.push(
          `    Warning: caller(s) use {...spread} — the default may be overridden via the spread.`,
        );
      }
      lines.push("");
    }
  }

  if (ctx.reportPath) {
    lines.push(`Full JSON report: ${ctx.reportPath}`);
  }

  return lines.join("\n");
}

function describeCallers(f: Finding): string {
  const parts: string[] = [`${f.totalCallers} caller(s)`];
  if (f.spreadCallers > 0) parts.push(`${f.spreadCallers} with {...spread}`);
  if (f.ignoredCallers > 0) parts.push(`${f.ignoredCallers} ignored`);
  if (f.notes.length > 0) parts.push(f.notes.join("; "));
  return parts.join(", ");
}

function formatValue(v: LiteralValue): string {
  if (v === null) return "null";
  if (typeof v === "string") return JSON.stringify(v);
  return String(v);
}

function formatValueList(values: LiteralValue[], includeUndefined: boolean): string {
  const parts = values.map(formatValue);
  if (includeUndefined) parts.push("undefined");
  return parts.join(", ");
}

function describeRedundantDefault(r: RedundantDefaultFinding): string {
  const parts: string[] = [`${r.totalCallers} caller(s)`];
  if (r.callersOmitting > 0) parts.push(`${r.callersOmitting} omit`);
  if (r.callersPassingDefault > 0) {
    parts.push(`${r.callersPassingDefault} pass the default explicitly`);
  }
  return parts.join(", ") + ". Consider removing the prop or its default.";
}

export function anyFindingHasSpread(result: ScanResult): boolean {
  return result.findings.some((f) => f.spreadCallers > 0);
}

export function hasUnusedValues(result: ScanResult): boolean {
  return result.unusedValues.length > 0;
}

export function hasRedundantDefaults(result: ScanResult): boolean {
  return result.redundantDefaults.length > 0;
}

export type { RedundantDefaultFinding, UnusedValuesFinding };
