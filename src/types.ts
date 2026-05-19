export interface ScanOptions {
  /** Project root. Report paths are emitted relative to this. */
  projectRoot: string;
  /** Absolute path to the source directory whose components and types we own. */
  srcDir: string;
  /** Absolute path to the tsconfig used to resolve the program. */
  tsconfigPath: string;
  /**
   * Globs (picomatch syntax) for files whose JSX usages should NOT count as
   * real callers. Matched against the path relative to `srcDir`.
   * Defaults applied at the CLI layer, not here.
   */
  ignoreCallerPatterns: string[];
}

export interface UnusedProp {
  name: string;
  optional: boolean;
  /** True when the prop is passed somewhere, but only by ignored callers. */
  passedOnlyInIgnoredCallers: boolean;
}

export interface Finding {
  component: string;
  /** Path relative to `projectRoot`. */
  filePath: string;
  line: number;
  unusedProps: UnusedProp[];
  /** Real callers considered when computing unused-ness. */
  totalCallers: number;
  /**
   * Real callers who did NOT use `{...spread}`. These callers wrote attributes
   * explicitly, so their omission of the unused props is strong evidence
   * that those props are dead.
   */
  nonSpreadCallers: number;
  /** Real callers using `{...spread}` — listed props may be passed via the spread. */
  spreadCallers: number;
  /** Callers excluded by `ignoreCallerPatterns`. */
  ignoredCallers: number;
  notes: string[];
}

/**
 * A literal value declared for or passed to a value-bearing prop. `undefined`
 * is tracked via separate boolean flags on the finding because
 * `JSON.stringify` drops `undefined` from arrays.
 */
export type LiteralValue = string | number | boolean | null;

export interface UnusedValuesFinding {
  component: string;
  /** Path relative to `projectRoot`. */
  filePath: string;
  line: number;
  prop: string;
  /** Declared type text, e.g. `'"primary" | "secondary"'`. */
  declType: string;
  typeKind: "literal-union" | "boolean" | "enum";
  /** Candidate values from the type (excludes undefined; see flag below). */
  declared: LiteralValue[];
  /** Subset of `declared` that no real caller passes. */
  unused: LiteralValue[];
  /** True when `undefined` is one of the candidate values for this prop. */
  hasUndefinedCandidate: boolean;
  /** True when `undefined` is among the unused candidates. */
  hasUnusedUndefined: boolean;
  /** Destructuring default for this prop, if any. */
  defaultValue?: LiteralValue;
  /** Any real caller passed an unresolvable expression (`{x}`) for this prop. */
  hasDynamicCallers: boolean;
  /** Any real caller used {...spread} on this component. */
  hasSpreadCallers: boolean;
}

export interface RedundantDefaultFinding {
  component: string;
  /** Path relative to `projectRoot`. */
  filePath: string;
  line: number;
  prop: string;
  /** The literal value the destructuring default provides. */
  defaultValue: LiteralValue;
  /** Total real (non-ignored) callers of the component. */
  totalCallers: number;
  /** Callers who omit this prop entirely (default kicks in). */
  callersOmitting: number;
  /**
   * Callers who pass this prop but with a value equal to the default
   * (redundant — the default would produce the same result).
   */
  callersPassingDefault: number;
  /** Any real caller passed an unresolvable expression for this prop. */
  hasDynamicCallers: boolean;
  /** Any real caller used {...spread} on this component. */
  hasSpreadCallers: boolean;
}

export interface ScanResult {
  /** Number of components inspected (had at least one own prop). */
  componentsScanned: number;
  findings: Finding[];
  /** Per-prop findings for value-bearing prop types with unused values. */
  unusedValues: UnusedValuesFinding[];
  /**
   * Per-prop findings for destructuring defaults that no real caller overrides
   * (every caller omits the prop or passes its default value).
   */
  redundantDefaults: RedundantDefaultFinding[];
  /** Echo of the relevant options, useful for serialising into reports. */
  options: {
    ignoreCallerPatterns: string[];
  };
}
