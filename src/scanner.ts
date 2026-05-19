import path from "node:path";

import picomatch from "picomatch";
import { Node, Project, Symbol as TsmSymbol, SyntaxKind } from "ts-morph";

import type { Finding, ScanOptions, ScanResult, UnusedProp } from "./types.js";

interface Component {
  name: string;
  filePath: string;
  line: number;
  decl: Node;
  ownProps: Map<string, { optional: boolean }>;
  notes: string[];
}

interface Usage {
  filePath: string;
  line: number;
  attributeNames: Set<string>;
  hasSpread: boolean;
  hasChildren: boolean;
  isIgnored: boolean;
}

const declKey = (decl: Node): string =>
  `${decl.getSourceFile().getFilePath()}:${decl.getStart()}`;

const startsWithUppercase = (name: string): boolean => /^[A-Z]/.test(name);

function getMemberName(member: Node): string | undefined {
  if (
    member.isKind(SyntaxKind.PropertySignature) ||
    member.isKind(SyntaxKind.MethodSignature)
  ) {
    return member.getNameNode().getText();
  }
  return undefined;
}

function isMemberOptional(member: Node): boolean {
  if (member.isKind(SyntaxKind.PropertySignature)) {
    return member.hasQuestionToken();
  }
  return false;
}

function collectSymbolChain(symbol: TsmSymbol | undefined): TsmSymbol[] {
  if (!symbol) return [];
  const chain: TsmSymbol[] = [symbol];
  const seen = new Set<TsmSymbol>([symbol]);
  let current: TsmSymbol = symbol;
  while (true) {
    const next = current.getAliasedSymbol();
    if (!next || seen.has(next)) break;
    chain.push(next);
    seen.add(next);
    current = next;
  }
  return chain;
}

function getForwardRefPropsTypeNode(initializer: Node): Node | undefined {
  if (!initializer.isKind(SyntaxKind.CallExpression)) return undefined;
  const exprText = initializer.getExpression().getText();
  if (exprText !== "React.forwardRef" && exprText !== "forwardRef") {
    return undefined;
  }
  const typeArgs = initializer.getTypeArguments();
  if (typeArgs.length < 2) return undefined;
  return typeArgs[1];
}

function getPropsTypeNodeFromFunction(fn: Node): Node | undefined {
  if (
    !fn.isKind(SyntaxKind.ArrowFunction) &&
    !fn.isKind(SyntaxKind.FunctionExpression) &&
    !fn.isKind(SyntaxKind.FunctionDeclaration)
  ) {
    return undefined;
  }
  return fn.getParameters()[0]?.getTypeNode();
}

export function scan(opts: ScanOptions): ScanResult {
  const srcDir = path.resolve(opts.srcDir);
  const projectRoot = path.resolve(opts.projectRoot);
  const tsconfigPath = path.resolve(opts.tsconfigPath);

  const inSrc = (filePath: string): boolean =>
    filePath === srcDir || filePath.startsWith(srcDir + path.sep);

  const ignoreMatchers = opts.ignoreCallerPatterns.map((pattern) =>
    picomatch(pattern, { dot: true }),
  );

  const isIgnoredCaller = (filePath: string): boolean => {
    if (filePath.endsWith(".d.ts")) return true;
    if (ignoreMatchers.length === 0) return false;
    const rel = path.relative(srcDir, filePath);
    // picomatch expects POSIX separators
    const posixRel = rel.split(path.sep).join("/");
    return ignoreMatchers.some((match) => match(posixRel));
  };

  const project = new Project({
    tsConfigFilePath: tsconfigPath,
    skipAddingFilesFromTsConfig: false,
  });

  const components: Component[] = [];
  const componentsByDeclKey = new Map<string, Component>();

  function registerComponent(args: {
    name: string;
    decl: Node;
    typeNode: Node | undefined;
    notes?: string[];
  }): void {
    const { name, decl, typeNode, notes = [] } = args;
    const ownProps = new Map<string, { optional: boolean }>();
    if (typeNode) {
      collectOwnProps(typeNode, ownProps);
    } else {
      notes.push("could not resolve props type");
    }
    const sourceFile = decl.getSourceFile();
    const component: Component = {
      name,
      filePath: sourceFile.getFilePath(),
      line: decl.getStartLineNumber(),
      decl,
      ownProps,
      notes,
    };
    components.push(component);
    componentsByDeclKey.set(declKey(decl), component);
  }

  function collectOwnProps(
    typeNode: Node | undefined,
    out: Map<string, { optional: boolean }>,
    visited: Set<Node> = new Set(),
  ): void {
    if (!typeNode) return;

    if (typeNode.isKind(SyntaxKind.TypeLiteral)) {
      for (const member of typeNode.getMembers()) {
        const name = getMemberName(member);
        if (name) out.set(name, { optional: isMemberOptional(member) });
      }
      return;
    }

    if (typeNode.isKind(SyntaxKind.IntersectionType)) {
      for (const t of typeNode.getTypeNodes()) {
        if (t.isKind(SyntaxKind.TypeLiteral)) {
          collectOwnProps(t, out, visited);
        }
        // TypeReferences inside an intersection are treated as "extended" —
        // their members are inherited, not own. Skip them.
      }
      return;
    }

    if (typeNode.isKind(SyntaxKind.TypeReference)) {
      const symbol = typeNode.getTypeName().getSymbol();
      if (!symbol) return;
      for (const decl of symbol.getDeclarations()) {
        if (visited.has(decl)) continue;
        visited.add(decl);

        // Only enumerate user-defined prop abstractions in this project's src/.
        // External declarations (React, MUI, etc.) are treated as inherited.
        if (!inSrc(decl.getSourceFile().getFilePath())) continue;

        if (decl.isKind(SyntaxKind.InterfaceDeclaration)) {
          // Only the interface's own members; ignore `extends`.
          for (const member of decl.getMembers()) {
            const name = getMemberName(member);
            if (name) out.set(name, { optional: isMemberOptional(member) });
          }
        } else if (decl.isKind(SyntaxKind.TypeAliasDeclaration)) {
          const aliasTypeNode = decl.getTypeNode();
          if (aliasTypeNode) collectOwnProps(aliasTypeNode, out, visited);
        }
      }
    }
  }

  // ---- Pass 1: discover components ----

  for (const sourceFile of project.getSourceFiles()) {
    const filePath = sourceFile.getFilePath();
    if (!inSrc(filePath)) continue;
    if (isIgnoredCaller(filePath)) continue;
    if (filePath.endsWith(".d.ts")) continue;

    for (const variableStatement of sourceFile.getVariableStatements()) {
      for (const variableDecl of variableStatement.getDeclarations()) {
        const name = variableDecl.getName();
        if (!startsWithUppercase(name)) continue;
        const initializer = variableDecl.getInitializer();
        if (!initializer) continue;

        const forwardRefProps = getForwardRefPropsTypeNode(initializer);
        if (forwardRefProps) {
          registerComponent({
            name,
            decl: variableDecl,
            typeNode: forwardRefProps,
            notes: ["forwardRef"],
          });
          continue;
        }

        if (
          initializer.isKind(SyntaxKind.ArrowFunction) ||
          initializer.isKind(SyntaxKind.FunctionExpression)
        ) {
          const typeNode = getPropsTypeNodeFromFunction(initializer);
          if (!typeNode) continue;
          registerComponent({ name, decl: variableDecl, typeNode });
        }
      }
    }

    for (const fnDecl of sourceFile.getFunctions()) {
      const name = fnDecl.getName();
      if (!name || !startsWithUppercase(name)) continue;
      const typeNode = getPropsTypeNodeFromFunction(fnDecl);
      if (!typeNode) continue;
      registerComponent({ name, decl: fnDecl, typeNode });
    }
  }

  // Filter to components that actually declare at least one own prop, and
  // drop the others from the lookup map so JSX scanning skips them.
  const candidates = components.filter((c) => c.ownProps.size > 0);
  const candidateKeys = new Set(candidates.map((c) => declKey(c.decl)));
  for (const key of [...componentsByDeclKey.keys()]) {
    if (!candidateKeys.has(key)) componentsByDeclKey.delete(key);
  }

  // ---- Pass 2: scan JSX usages ----

  const usagesByComponent = new Map<Component, Usage[]>();
  for (const c of candidates) usagesByComponent.set(c, []);

  for (const sourceFile of project.getSourceFiles()) {
    const filePath = sourceFile.getFilePath();
    if (!inSrc(filePath)) continue;
    const fileIsIgnored = isIgnoredCaller(filePath);

    sourceFile.forEachDescendant((node) => {
      if (
        !node.isKind(SyntaxKind.JsxOpeningElement) &&
        !node.isKind(SyntaxKind.JsxSelfClosingElement)
      ) {
        return;
      }

      const tagNode = node.getTagNameNode();
      const symbol = tagNode.getSymbol();
      if (!symbol) return;

      let matched: Component | undefined;
      for (const sym of collectSymbolChain(symbol)) {
        for (const decl of sym.getDeclarations()) {
          const c = componentsByDeclKey.get(declKey(decl));
          if (c) {
            matched = c;
            break;
          }
        }
        if (matched) break;
      }
      if (!matched) return;

      const attributeNames = new Set<string>();
      let hasSpread = false;
      for (const attr of node.getAttributes()) {
        if (attr.isKind(SyntaxKind.JsxSpreadAttribute)) {
          hasSpread = true;
        } else if (attr.isKind(SyntaxKind.JsxAttribute)) {
          attributeNames.add(attr.getNameNode().getText());
        }
      }

      let hasChildren = false;
      if (node.isKind(SyntaxKind.JsxOpeningElement)) {
        const parent = node.getParent();
        if (parent && parent.isKind(SyntaxKind.JsxElement)) {
          const jsxChildren = parent.getJsxChildren();
          hasChildren = jsxChildren.some((child) => {
            if (child.isKind(SyntaxKind.JsxText)) {
              return child.getText().trim().length > 0;
            }
            return true;
          });
        }
      }

      usagesByComponent.get(matched)!.push({
        filePath,
        line: node.getStartLineNumber(),
        attributeNames,
        hasSpread,
        hasChildren,
        isIgnored: fileIsIgnored,
      });
    });
  }

  // ---- Pass 3: compute unused props ----

  const findings: Finding[] = [];

  for (const component of candidates) {
    const allUsages = usagesByComponent.get(component) ?? [];
    const consideredUsages = opts.includeIgnored
      ? allUsages
      : allUsages.filter((u) => !u.isIgnored);

    if (consideredUsages.length === 0) {
      // Component is unused (or only used by ignored callers). Skip — knip
      // and similar tools cover the unused-component case.
      continue;
    }

    const unused: UnusedProp[] = [];

    for (const [propName, { optional }] of component.ownProps) {
      if (propName === "children") {
        const anyCallerHasChildren = consideredUsages.some(
          (u) => u.hasChildren || u.attributeNames.has("children"),
        );
        if (!anyCallerHasChildren) {
          const passedInIgnored = allUsages.some(
            (u) => u.isIgnored && (u.hasChildren || u.attributeNames.has("children")),
          );
          unused.push({
            name: propName,
            optional,
            passedOnlyInIgnoredCallers: passedInIgnored,
          });
        }
        continue;
      }

      const passedByAnyCaller = consideredUsages.some((u) =>
        u.attributeNames.has(propName),
      );
      if (passedByAnyCaller) continue;

      const passedInIgnored = allUsages.some(
        (u) => u.isIgnored && u.attributeNames.has(propName),
      );
      unused.push({
        name: propName,
        optional,
        passedOnlyInIgnoredCallers: passedInIgnored,
      });
    }

    if (unused.length === 0) continue;

    const spreadCallers = consideredUsages.filter((u) => u.hasSpread).length;
    const ignoredCallers = allUsages.filter((u) => u.isIgnored).length;

    findings.push({
      component: component.name,
      filePath: path.relative(projectRoot, component.filePath),
      line: component.line,
      unusedProps: unused,
      totalCallers: consideredUsages.length,
      ignoredCallers,
      spreadCallers,
      notes: component.notes,
    });
  }

  findings.sort((a, b) => {
    if (a.filePath !== b.filePath) return a.filePath.localeCompare(b.filePath);
    return a.line - b.line;
  });

  return {
    componentsScanned: candidates.length,
    findings,
    options: {
      includeIgnored: opts.includeIgnored,
      ignoreCallerPatterns: opts.ignoreCallerPatterns,
    },
  };
}
