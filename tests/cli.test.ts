import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const CLI = path.resolve(ROOT, "src/index.ts");
const TSX = path.resolve(ROOT, "node_modules/.bin/tsx");

let tmp: string;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "unused-props-test-"));
});
afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

function runCli(fixtureName: string, extraArgs: string[] = []) {
  const fixture = path.resolve(__dirname, "fixtures", fixtureName);
  const reportPath = path.join(tmp, "report.json");
  const res = spawnSync(
    TSX,
    [
      CLI,
      "./src",
      "--tsconfig",
      "./tsconfig.json",
      "--report",
      reportPath,
      "--json-only",
      ...extraArgs,
    ],
    {
      cwd: fixture,
      encoding: "utf8",
    },
  );
  return {
    status: res.status,
    stdout: res.stdout,
    stderr: res.stderr,
    reportPath,
    report: fs.existsSync(reportPath)
      ? (JSON.parse(fs.readFileSync(reportPath, "utf8")) as Record<string, unknown>)
      : undefined,
  };
}

describe("cli", () => {
  it("exits 1 and writes report when findings exist", () => {
    const res = runCli("basic");
    expect(res.status).toBe(1);
    expect(res.report).toBeDefined();
    expect(res.report!.componentsWithUnusedProps).toBe(1);
  });

  it("exits 2 with --error-on-spread when a finding has spread callers", () => {
    const res = runCli("spread", ["--error-on-spread"]);
    expect(res.status).toBe(2);
  });

  it("exits 1 without --error-on-spread even when spread callers exist", () => {
    const res = runCli("spread");
    expect(res.status).toBe(1);
  });

  it("--no-report skips writing the report file", () => {
    const fixture = path.resolve(__dirname, "fixtures", "basic");
    const res = spawnSync(
      TSX,
      [CLI, "./src", "--tsconfig", "./tsconfig.json", "--no-report", "--json-only"],
      { cwd: fixture, encoding: "utf8" },
    );
    expect(res.status).toBe(1);
    // JSON should be emitted on stdout when --no-report + --json-only.
    const parsed = JSON.parse(res.stdout) as Record<string, unknown>;
    expect(parsed.componentsWithUnusedProps).toBe(1);
  });

  it("errors with helpful message on a missing src-dir", () => {
    const res = spawnSync(
      TSX,
      [CLI, "./does-not-exist", "--tsconfig", "./tsconfig.json"],
      { cwd: path.resolve(__dirname, "fixtures", "basic"), encoding: "utf8" },
    );
    expect(res.status).toBe(2);
    expect(res.stderr).toContain("src-dir not found");
  });

  it("unused values are reported but do not change exit code by default", () => {
    const res = runCli("string-union");
    expect(res.status).toBe(0);
    expect(res.report!.componentsWithUnusedProps).toBe(0);
    expect(res.report!.componentsWithUnusedValues).toBe(1);
  });

  it("--error-on-unused-values escalates exit code to 1", () => {
    const res = runCli("string-union", ["--error-on-unused-values"]);
    expect(res.status).toBe(1);
  });

  it("--error-on-redundant-defaults escalates exit code to 1", () => {
    const res = runCli("redundant-default", ["--error-on-redundant-defaults"]);
    expect(res.status).toBe(1);
  });

  it("redundant defaults are reported but do not change exit code by default", () => {
    const res = runCli("redundant-default");
    expect(res.status).toBe(0);
    expect(res.report!.componentsWithRedundantDefaults).toBe(1);
  });
});
