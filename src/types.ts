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
  /** Treat ignored callers as real callers. */
  includeIgnored: boolean;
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
  /** Callers excluded by `ignoreCallerPatterns` (unless includeIgnored). */
  ignoredCallers: number;
  /** Real callers using `{...spread}` — listed props may be passed via the spread. */
  spreadCallers: number;
  notes: string[];
}

export interface ScanResult {
  /** Number of components inspected (had at least one own prop). */
  componentsScanned: number;
  findings: Finding[];
  /** Echo of the relevant options, useful for serialising into reports. */
  options: {
    includeIgnored: boolean;
    ignoreCallerPatterns: string[];
  };
}
