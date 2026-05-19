import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { scan } from "../src/scanner.js";
import type { ScanOptions } from "../src/types.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const DEFAULT_IGNORES = ["**/*.stories.{ts,tsx}", "**/*.test.{ts,tsx}"];

function scanFixture(name: string, overrides: Partial<ScanOptions> = {}) {
  const root = path.resolve(__dirname, "fixtures", name);
  return scan({
    projectRoot: root,
    srcDir: path.join(root, "src"),
    tsconfigPath: path.join(root, "tsconfig.json"),
    ignoreCallerPatterns: DEFAULT_IGNORES,
    ...overrides,
  });
}

describe("scanner", () => {
  it("basic: reports a prop no real caller passes", () => {
    const result = scanFixture("basic");
    expect(result.findings).toHaveLength(1);
    const finding = result.findings[0]!;
    expect(finding.component).toBe("Button");
    expect(finding.unusedProps.map((p) => p.name)).toEqual(["unused"]);
    expect(finding.totalCallers).toBe(1);
    expect(finding.spreadCallers).toBe(0);
  });

  it("forward-ref: handles forwardRef wrapper props", () => {
    const result = scanFixture("forward-ref");
    expect(result.findings).toHaveLength(1);
    const finding = result.findings[0]!;
    expect(finding.component).toBe("Box");
    expect(finding.unusedProps.map((p) => p.name)).toEqual(["margin"]);
    expect(finding.notes).toContain("forwardRef");
  });

  it("extended-interface: does not report members inherited via `extends`", () => {
    const result = scanFixture("extended-interface");
    expect(result.findings).toHaveLength(1);
    const finding = result.findings[0]!;
    expect(finding.component).toBe("Card");
    // Only `subtitle` is reported. `className`/`id`/`style` come from
    // HTMLAttributes via `extends` and must not appear.
    expect(finding.unusedProps.map((p) => p.name)).toEqual(["subtitle"]);
    expect(finding.unusedProps.map((p) => p.name)).not.toContain("className");
    expect(finding.unusedProps.map((p) => p.name)).not.toContain("id");
  });

  it("intersection-type: keeps own props from type literal, skips referenced types", () => {
    const result = scanFixture("intersection-type");
    expect(result.findings).toHaveLength(1);
    const finding = result.findings[0]!;
    expect(finding.component).toBe("Pill");
    expect(finding.unusedProps.map((p) => p.name)).toEqual(["tone"]);
    expect(finding.unusedProps.map((p) => p.name)).not.toContain("className");
  });

  it("spread: reports an unused prop and splits spread vs non-spread callers", () => {
    const result = scanFixture("spread");
    expect(result.findings).toHaveLength(1);
    const finding = result.findings[0]!;
    expect(finding.component).toBe("Icon");
    expect(finding.unusedProps.map((p) => p.name)).toEqual(["size"]);
    expect(finding.totalCallers).toBe(2);
    expect(finding.spreadCallers).toBe(1);
    expect(finding.nonSpreadCallers).toBe(1);
  });

  it("children: treats children passed via JSX body as a real use", () => {
    const result = scanFixture("children");
    expect(result.findings).toHaveLength(1);
    const finding = result.findings[0]!;
    expect(finding.component).toBe("Wrapper");
    // `children` is used (JSX body); `title` is used; only `subtitle` left.
    expect(finding.unusedProps.map((p) => p.name)).toEqual(["subtitle"]);
    expect(finding.unusedProps.map((p) => p.name)).not.toContain("children");
  });

  it("re-export: resolves a component imported via a barrel", () => {
    const result = scanFixture("re-export");
    expect(result.findings).toHaveLength(1);
    const finding = result.findings[0]!;
    expect(finding.component).toBe("Tag");
    expect(finding.unusedProps.map((p) => p.name)).toEqual(["removable"]);
    expect(finding.totalCallers).toBe(1);
  });

  it("stories-tests: ignored callers don't satisfy a prop by default", () => {
    const result = scanFixture("stories-tests");
    expect(result.findings).toHaveLength(1);
    const finding = result.findings[0]!;
    expect(finding.component).toBe("Banner");
    const urgent = finding.unusedProps.find((p) => p.name === "urgent");
    expect(urgent).toBeDefined();
    expect(urgent!.passedOnlyInIgnoredCallers).toBe(true);
    expect(finding.ignoredCallers).toBe(1);
  });

  it("stories-tests: an empty ignore list makes stories real callers", () => {
    const result = scanFixture("stories-tests", { ignoreCallerPatterns: [] });
    expect(result.findings).toHaveLength(0);
  });

  it("namespaced-jsx: resolves <Card.Title> back to the Title subcomponent", () => {
    const result = scanFixture("namespaced-jsx");
    const titleFinding = result.findings.find((f) => f.component === "Title");
    const bodyFinding = result.findings.find((f) => f.component === "Body");
    expect(titleFinding, "Title should appear in findings").toBeDefined();
    expect(bodyFinding, "Body should appear in findings").toBeDefined();
    expect(titleFinding!.unusedProps.map((p) => p.name)).toEqual(["subtitle"]);
    expect(bodyFinding!.unusedProps.map((p) => p.name)).toEqual(["align"]);
    expect(titleFinding!.totalCallers).toBe(1);
    expect(bodyFinding!.totalCallers).toBe(1);
  });
});

describe("unused values", () => {
  it("string-union: reports unused literal values", () => {
    const result = scanFixture("string-union");
    expect(result.unusedValues).toHaveLength(1);
    const v = result.unusedValues[0]!;
    expect(v.component).toBe("Button");
    expect(v.prop).toBe("priority");
    expect(v.typeKind).toBe("literal-union");
    expect(v.declared).toEqual(["primary", "secondary"]);
    expect(v.unused).toEqual(["secondary"]);
    expect(v.hasDynamicCallers).toBe(false);
    expect(v.hasSpreadCallers).toBe(false);
  });

  it("number-union: reports unused number values", () => {
    const result = scanFixture("number-union");
    expect(result.unusedValues).toHaveLength(1);
    const v = result.unusedValues[0]!;
    expect(v.prop).toBe("elevation");
    expect(v.declared).toEqual([0, 1, 2]);
    expect(v.unused).toEqual([1, 2]);
  });

  it("boolean-prop: reports false as unused when callers only pass true", () => {
    const result = scanFixture("boolean-prop");
    expect(result.unusedValues).toHaveLength(1);
    const v = result.unusedValues[0]!;
    expect(v.prop).toBe("disabled");
    expect(v.typeKind).toBe("boolean");
    expect(new Set(v.declared)).toEqual(new Set([false, true]));
    expect(v.unused).toEqual([false]);
  });

  it("enum-prop: reports the unused enum value", () => {
    const result = scanFixture("enum-prop");
    expect(result.unusedValues).toHaveLength(1);
    const v = result.unusedValues[0]!;
    expect(v.prop).toBe("size");
    expect(v.typeKind).toBe("enum");
    expect(new Set(v.declared)).toEqual(new Set(["s", "m", "l"]));
    expect(v.unused).toEqual(["l"]);
  });

  it("default-value: destructuring default counts as passed", () => {
    const result = scanFixture("default-value");
    // priority's two literal values are both covered:
    //   "primary" by the default, "secondary" by an explicit caller.
    expect(result.unusedValues).toHaveLength(0);
  });

  it("dynamic-value: caller expression marks finding as dynamic", () => {
    const result = scanFixture("dynamic-value");
    expect(result.unusedValues).toHaveLength(1);
    const v = result.unusedValues[0]!;
    expect(v.prop).toBe("tone");
    expect(v.hasDynamicCallers).toBe(true);
    // Neither literal was seen by the scanner — both are reported unused.
    expect(new Set(v.unused)).toEqual(new Set(["info", "warn"]));
  });

  it("ternary-value: both branches of `cond ? a : b` count as passed", () => {
    const result = scanFixture("ternary-value");
    // Both "primary" and "secondary" resolved, neither is unused.
    expect(result.unusedValues).toHaveLength(0);
  });

  it("nullish-coalesce: both sides of `x ?? y` count as passed", () => {
    const result = scanFixture("nullish-coalesce");
    expect(result.unusedValues).toHaveLength(1);
    const v = result.unusedValues[0]!;
    expect(v.prop).toBe("tone");
    // "warn" from left side, "info" from right side; "error" remains unused.
    expect(v.unused).toEqual(["error"]);
    expect(v.hasDynamicCallers).toBe(false);
  });

  it("union-typed-variable: variable typed as union of literals resolves to all members", () => {
    const result = scanFixture("union-typed-variable");
    expect(result.unusedValues).toHaveLength(1);
    const v = result.unusedValues[0]!;
    expect(v.prop).toBe("variant");
    // `computed: "info" | "warn"` covers both; "error" remains unused.
    expect(v.unused).toEqual(["error"]);
    expect(v.hasDynamicCallers).toBe(false);
  });

  it("nullable-union: null and undefined are first-class candidates", () => {
    const result = scanFixture("nullable-union");
    expect(result.unusedValues).toHaveLength(1);
    const v = result.unusedValues[0]!;
    expect(v.prop).toBe("value");
    expect(new Set(v.declared)).toEqual(new Set([1, null, "example"]));
    expect(v.unused).toEqual([null]);
    expect(v.hasUndefinedCandidate).toBe(true);
    expect(v.hasUnusedUndefined).toBe(true);
  });

  it("optional-without-default: omission satisfies undefined", () => {
    const result = scanFixture("optional-without-default");
    expect(result.unusedValues).toHaveLength(1);
    const v = result.unusedValues[0]!;
    expect(v.prop).toBe("tone");
    expect(v.unused).toEqual(["warn"]);
    expect(v.hasUndefinedCandidate).toBe(true);
    expect(v.hasUnusedUndefined).toBe(false);
  });
});

describe("redundant defaults", () => {
  it("redundant-default: flags a default no caller overrides", () => {
    const result = scanFixture("redundant-default");
    expect(result.redundantDefaults).toHaveLength(1);
    const r = result.redundantDefaults[0]!;
    expect(r.component).toBe("Header");
    expect(r.prop).toBe("prefix");
    expect(r.defaultValue).toBe("Hello, ");
    expect(r.callersOmitting).toBe(1);
    expect(r.callersPassingDefault).toBe(1);
    expect(r.totalCallers).toBe(2);
    expect(r.hasDynamicCallers).toBe(false);
    expect(r.hasSpreadCallers).toBe(false);
  });

  it("default-value: does NOT flag a default that has a non-default caller", () => {
    const result = scanFixture("default-value");
    // `<Badge priority="secondary" />` overrides the default.
    expect(result.redundantDefaults).toHaveLength(0);
  });

  it("basic: no redundant-default findings when no component has a default", () => {
    const result = scanFixture("basic");
    expect(result.redundantDefaults).toHaveLength(0);
  });
});
