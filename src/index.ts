#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

import { Command, Option } from "commander";

import {
  anyFindingHasSpread,
  formatHuman,
  formatJson,
  hasRedundantDefaults,
  hasUnusedValues,
} from "./reporter.js";
import { scan } from "./scanner.js";

interface CliOptions {
  tsconfig: string;
  report: string | false;
  ignoreCallers: string[];
  jsonOnly: boolean;
  errorOnSpread: boolean;
  errorOnUnusedValues: boolean;
  errorOnRedundantDefaults: boolean;
}

const DEFAULT_IGNORE_PATTERNS = [
  "**/*.stories.{ts,tsx}",
  "**/*.test.{ts,tsx}",
  "**/*.spec.{ts,tsx}",
];

const program = new Command();

program
  .name("unused-props")
  .description("Find React components whose declared props no caller passes")
  .version("0.1.0")
  .argument("<src-dir>", "source directory to scan (e.g. ./src)")
  .option("-t, --tsconfig <path>", "path to tsconfig.json", "tsconfig.json")
  .addOption(
    new Option("-r, --report <path>", "write JSON report to path").default(
      "unused-props.report.json",
    ),
  )
  .option("--no-report", "do not write a JSON report file")
  .option(
    "--ignore-callers <glob...>",
    "glob(s) for files whose JSX usages should NOT count as real callers",
    DEFAULT_IGNORE_PATTERNS,
  )
  .option(
    "--json-only",
    "suppress human-readable stdout output",
    false,
  )
  .option(
    "--error-on-spread",
    "exit with code 2 if any finding has callers using {...spread}",
    false,
  )
  .option(
    "--error-on-unused-values",
    "exit non-zero if any prop has unused values (default: log only)",
    false,
  )
  .option(
    "--error-on-redundant-defaults",
    "exit non-zero if any prop has a redundant default value (default: log only)",
    false,
  )
  .action((srcDirArg: string, raw: CliOptions) => {
    const projectRoot = process.cwd();
    const srcDir = path.resolve(projectRoot, srcDirArg);
    const tsconfigPath = path.resolve(projectRoot, raw.tsconfig);

    if (!fs.existsSync(srcDir) || !fs.statSync(srcDir).isDirectory()) {
      process.stderr.write(`error: src-dir not found: ${srcDir}\n`);
      process.exit(2);
    }
    if (!fs.existsSync(tsconfigPath)) {
      process.stderr.write(`error: tsconfig not found: ${tsconfigPath}\n`);
      process.exit(2);
    }

    const result = scan({
      projectRoot,
      srcDir,
      tsconfigPath,
      ignoreCallerPatterns: raw.ignoreCallers,
    });

    let reportRelativePath: string | undefined;
    if (raw.report !== false) {
      const absReport = path.resolve(projectRoot, raw.report);
      fs.mkdirSync(path.dirname(absReport), { recursive: true });
      fs.writeFileSync(absReport, formatJson(result));
      reportRelativePath = path.relative(projectRoot, absReport);
    }

    if (!raw.jsonOnly) {
      process.stdout.write(
        formatHuman(result, { reportPath: reportRelativePath }) + "\n",
      );
    } else if (raw.report === false) {
      // No file, --json-only: emit JSON to stdout so callers can pipe it.
      process.stdout.write(formatJson(result) + "\n");
    }

    if (raw.errorOnSpread && anyFindingHasSpread(result)) {
      process.exit(2);
    }
    if (result.findings.length > 0) {
      process.exit(1);
    }
    if (raw.errorOnUnusedValues && hasUnusedValues(result)) {
      process.exit(1);
    }
    if (raw.errorOnRedundantDefaults && hasRedundantDefaults(result)) {
      process.exit(1);
    }
    process.exit(0);
  });

program.parseAsync(process.argv).catch((err: unknown) => {
  process.stderr.write(`unused-props: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(2);
});
