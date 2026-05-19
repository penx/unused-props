import type { Finding, ScanResult } from "./types.js";

export interface ReportContext {
  reportPath: string | undefined;
  includeIgnored: boolean;
}

export function formatJson(result: ScanResult): string {
  return JSON.stringify(
    {
      generatedAt: new Date().toISOString(),
      includeIgnored: result.options.includeIgnored,
      ignoreCallerPatterns: result.options.ignoreCallerPatterns,
      componentsScanned: result.componentsScanned,
      componentsWithUnusedProps: result.findings.length,
      findings: result.findings,
    },
    null,
    2,
  );
}

export function formatHuman(result: ScanResult, ctx: ReportContext): string {
  const { findings, componentsScanned } = result;
  const lines: string[] = [];

  lines.push("");
  lines.push(`Scanned ${componentsScanned} components with declared own props.`);
  lines.push(
    `Found ${findings.length} component(s) with at least one prop never passed by a caller${
      ctx.includeIgnored ? " (including ignored callers)" : " (excluding ignored callers)"
    }.`,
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
      lines.push(
        `  Warning: ${f.spreadCallers} caller(s) use {...spread} — listed props may be passed through.`,
      );
    }
    lines.push("");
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

export function anyFindingHasSpread(result: ScanResult): boolean {
  return result.findings.some((f) => f.spreadCallers > 0);
}
