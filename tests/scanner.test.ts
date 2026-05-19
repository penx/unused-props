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
    includeIgnored: false,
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

  it("spread: reports an unused prop and flags spreadCallers > 0", () => {
    const result = scanFixture("spread");
    expect(result.findings).toHaveLength(1);
    const finding = result.findings[0]!;
    expect(finding.component).toBe("Icon");
    expect(finding.unusedProps.map((p) => p.name)).toEqual(["size"]);
    expect(finding.spreadCallers).toBe(1);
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

  it("stories-tests: --include-ignored counts story callers as real", () => {
    const result = scanFixture("stories-tests", { includeIgnored: true });
    expect(result.findings).toHaveLength(0);
  });

  it("stories-tests: a custom ignore pattern can include stories as real callers", () => {
    // Empty ignore list = nothing is ignored.
    const result = scanFixture("stories-tests", { ignoreCallerPatterns: [] });
    expect(result.findings).toHaveLength(0);
  });
});
