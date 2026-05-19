import path from "node:path";

import picomatch from "picomatch";
import { Node, Project, Symbol as TsmSymbol, SyntaxKind } from "ts-morph";

import type {
  Finding,
  LiteralValue,
  RedundantDefaultFinding,
  ScanOptions,
  ScanResult,
  UnusedProp,
  UnusedValuesFinding,
} from "./types.js";

interface Component {
  name: string;
  filePath: string;
  line: number;
  decl: Node;
  ownProps: Map<string, OwnPropInfo>;
  /** Destructuring defaults from `({ priority = "primary" })` — keyed by prop name. */
  defaults: Map<string, CandidateValue>;
  notes: string[];
}

const DYNAMIC: unique symbol = Symbol("dynamic");
type AttrValue = string | number | boolean | null | undefined | typeof DYNAMIC;

type CandidateValue = string | number | boolean | null | undefined;

interface ValueBearingType {
  kind: "literal-union" | "boolean" | "enum";
  candidates: CandidateValue[];
}

interface OwnPropInfo {
  optional: boolean;
  valueType?: ValueBearingType;
  declType?: string;
}

interface Usage {
  filePath: string;
  line: number;
  attributes: Map<string, AttrValue[]>;
  hasSpread: boolean;
  hasChildren: boolean;
  isIgnored: boolean;
}

function extractAttrValues(attr: Node): AttrValue[] {
  if (!attr.isKind(SyntaxKind.JsxAttribute)) return [DYNAMIC];
  const initializer = attr.getInitializer();
  // Shorthand <Foo bar /> — no initializer means `bar={true}`.
  if (!initializer) return [true];
  if (initializer.isKind(SyntaxKind.StringLiteral)) {
    return [initializer.getLiteralValue()];
  }
  if (initializer.isKind(SyntaxKind.JsxExpression)) {
    return literalsFromExpression(initializer.getExpression());
  }
  return [DYNAMIC];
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

function classifyPropType(
  typeNode: Node,
  optional: boolean,
): ValueBearingType | undefined {
  const type = typeNode.getType();
  const members = type.isUnion() ? type.getUnionTypes() : [type];

  const candidates: CandidateValue[] = [];
  const seen = new Set<CandidateValue>();
  const push = (v: CandidateValue) => {
    if (!seen.has(v)) {
      seen.add(v);
      candidates.push(v);
    }
  };

  let isEnum = false;
  let hasNonBoolean = false;

  for (const m of members) {
    if (m.isEnumLiteral()) {
      isEnum = true;
      const value = m.getLiteralValue();
      if (typeof value === "string" || typeof value === "number") {
        push(value);
      } else {
        return undefined;
      }
      hasNonBoolean = true;
    } else if (m.isStringLiteral()) {
      push(m.getLiteralValue() as string);
      hasNonBoolean = true;
    } else if (m.isNumberLiteral()) {
      push(m.getLiteralValue() as number);
      hasNonBoolean = true;
    } else if (m.isBooleanLiteral()) {
      push(m.getText() === "true");
    } else if (m.isBoolean()) {
      push(false);
      push(true);
    } else if (m.isUndefined()) {
      push(undefined);
      hasNonBoolean = true;
    } else if (m.isNull()) {
      push(null);
      hasNonBoolean = true;
    } else {
      return undefined;
    }
  }

  if (optional && !seen.has(undefined)) push(undefined);
  if (candidates.length === 0) return undefined;

  let kind: ValueBearingType["kind"];
  if (isEnum) {
    kind = "enum";
  } else if (!hasNonBoolean) {
    // Only true/false (and possibly undefined via `?`) → boolean.
    kind = "boolean";
  } else {
    kind = "literal-union";
  }

  return { kind, candidates };
}

function buildOwnProp(member: Node): OwnPropInfo {
  const optional = isMemberOptional(member);
  let valueType: ValueBearingType | undefined;
  let declType: string | undefined;
  if (member.isKind(SyntaxKind.PropertySignature)) {
    const tn = member.getTypeNode();
    if (tn) {
      declType = tn.getText();
      valueType = classifyPropType(tn, optional);
    }
  }
  return { optional, valueType, declType };
}

function literalFromExpression(node: Node | undefined): CandidateValue | typeof DYNAMIC {
  if (!node) return DYNAMIC;
  if (node.isKind(SyntaxKind.StringLiteral)) return node.getLiteralValue();
  if (node.isKind(SyntaxKind.NoSubstitutionTemplateLiteral)) {
    return node.getLiteralValue();
  }
  if (node.isKind(SyntaxKind.NumericLiteral)) return Number(node.getLiteralValue());
  if (node.isKind(SyntaxKind.TrueKeyword)) return true;
  if (node.isKind(SyntaxKind.FalseKeyword)) return false;
  if (node.isKind(SyntaxKind.NullKeyword)) return null;
  if (node.isKind(SyntaxKind.Identifier) && node.getText() === "undefined") {
    return undefined;
  }
  if (node.isKind(SyntaxKind.PrefixUnaryExpression)) {
    const operand = node.getOperand();
    if (
      node.getOperatorToken() === SyntaxKind.MinusToken &&
      operand.isKind(SyntaxKind.NumericLiteral)
    ) {
      return -Number(operand.getLiteralValue());
    }
  }
  // Fall back to the type checker: an expression like `Size.S` or
  // `"primary" as const` resolves to a single literal type.
  try {
    const type = node.getType();
    if (type.isLiteral()) {
      if (type.isBooleanLiteral()) {
        return type.getText() === "true";
      }
      const v = type.getLiteralValue();
      if (typeof v === "string" || typeof v === "number") return v;
    }
  } catch {
    // Type resolution can throw on some malformed AST nodes; ignore.
  }
  return DYNAMIC;
}

/**
 * Resolves a JSX-expression to the set of possible runtime literal values.
 *
 * Returns at most one value for direct literals (handled by
 * `literalFromExpression`). For ternaries, `||`, and `??`, recurses into
 * each branch and unions the results. For an expression whose type is a
 * union of literal/null/undefined members (e.g. a variable typed
 * `"a" | "b"`), returns every member of the union — runtime value could be
 * any of them, so for unused-value analysis we treat all as "possibly
 * passed."
 *
 * Returns `[DYNAMIC]` when the expression cannot be statically narrowed.
 * The `visited` set guards against recursion through circular references.
 */
function literalsFromExpression(
  node: Node | undefined,
  visited: Set<Node> = new Set(),
): AttrValue[] {
  if (!node) return [DYNAMIC];
  if (visited.has(node)) return [DYNAMIC];
  visited.add(node);

  // Try the single-value path first (covers direct literals, Size.S,
  // `"x" as const`, and most const-with-narrow-type cases).
  const single = literalFromExpression(node);
  if (single !== DYNAMIC) return [single];

  // Ternary: `cond ? a : b`
  if (node.isKind(SyntaxKind.ConditionalExpression)) {
    return [
      ...literalsFromExpression(node.getWhenTrue(), visited),
      ...literalsFromExpression(node.getWhenFalse(), visited),
    ];
  }

  // `||` and `??` — value is either left or right.
  if (node.isKind(SyntaxKind.BinaryExpression)) {
    const op = node.getOperatorToken().getKind();
    if (op === SyntaxKind.BarBarToken || op === SyntaxKind.QuestionQuestionToken) {
      return [
        ...literalsFromExpression(node.getLeft(), visited),
        ...literalsFromExpression(node.getRight(), visited),
      ];
    }
  }

  // Fall back: if the expression's type is a union of literal/null/undefined
  // members, return each as a possible value. Catches `<Foo prop={x} />`
  // where `x: "a" | "b"`.
  try {
    const type = node.getType();
    if (type.isUnion()) {
      const values: AttrValue[] = [];
      let anyNonLiteral = false;
      for (const m of type.getUnionTypes()) {
        if (m.isStringLiteral() || m.isNumberLiteral()) {
          values.push(m.getLiteralValue() as string | number);
        } else if (m.isBooleanLiteral()) {
          values.push(m.getText() === "true");
        } else if (m.isUndefined()) {
          values.push(undefined);
        } else if (m.isNull()) {
          values.push(null);
        } else {
          anyNonLiteral = true;
          break;
        }
      }
      if (!anyNonLiteral && values.length > 0) return values;
    }
  } catch {
    // ignore
  }

  return [DYNAMIC];
}

function extractDefaultsFromFunction(fn: Node): Map<string, CandidateValue> {
  const defaults = new Map<string, CandidateValue>();
  if (
    !fn.isKind(SyntaxKind.ArrowFunction) &&
    !fn.isKind(SyntaxKind.FunctionExpression) &&
    !fn.isKind(SyntaxKind.FunctionDeclaration)
  ) {
    return defaults;
  }
  const param = fn.getParameters()[0];
  if (!param) return defaults;
  const binding = param.getNameNode();
  if (!binding.isKind(SyntaxKind.ObjectBindingPattern)) return defaults;
  for (const element of binding.getElements()) {
    const propertyNameNode = element.getPropertyNameNode();
    const bindingNameNode = element.getNameNode();
    const name = propertyNameNode
      ? propertyNameNode.getText()
      : bindingNameNode.getText();
    const initializer = element.getInitializer();
    if (!initializer) continue;
    const v = literalFromExpression(initializer);
    if (v !== DYNAMIC) defaults.set(name, v);
  }
  return defaults;
}

function extractDefaultsForComponent(decl: Node, initializer: Node | undefined): Map<string, CandidateValue> {
  // Function declaration component: walk its first param.
  if (decl.isKind(SyntaxKind.FunctionDeclaration)) {
    return extractDefaultsFromFunction(decl);
  }
  // Variable-declared component: walk its initializer (arrow/function/forwardRef).
  if (!initializer) return new Map();
  if (
    initializer.isKind(SyntaxKind.ArrowFunction) ||
    initializer.isKind(SyntaxKind.FunctionExpression)
  ) {
    return extractDefaultsFromFunction(initializer);
  }
  // forwardRef(...) call — the inner function is the first argument.
  if (initializer.isKind(SyntaxKind.CallExpression)) {
    const inner = initializer.getArguments()[0];
    if (
      inner &&
      (inner.isKind(SyntaxKind.ArrowFunction) ||
        inner.isKind(SyntaxKind.FunctionExpression))
    ) {
      return extractDefaultsFromFunction(inner);
    }
  }
  return new Map();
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
    initializer?: Node;
    notes?: string[];
  }): void {
    const { name, decl, typeNode, initializer, notes = [] } = args;
    const ownProps = new Map<string, OwnPropInfo>();
    if (typeNode) {
      collectOwnProps(typeNode, ownProps);
    } else {
      notes.push("could not resolve props type");
    }
    const defaults = extractDefaultsForComponent(decl, initializer);
    const sourceFile = decl.getSourceFile();
    const component: Component = {
      name,
      filePath: sourceFile.getFilePath(),
      line: decl.getStartLineNumber(),
      decl,
      ownProps,
      defaults,
      notes,
    };
    components.push(component);
    componentsByDeclKey.set(declKey(decl), component);
    // Also register under the initializer's key. For `const Title = (props) => ...`,
    // a JSX usage like `<Card.Title>` resolves through the function value's
    // type symbol, which points at the ArrowFunction rather than at the
    // outer VariableDeclaration. For forwardRef wrappers, register both
    // the outer CallExpression and its inner function argument.
    if (initializer && initializer !== decl) {
      componentsByDeclKey.set(declKey(initializer), component);
      if (initializer.isKind(SyntaxKind.CallExpression)) {
        const inner = initializer.getArguments()[0];
        if (inner) componentsByDeclKey.set(declKey(inner), component);
      }
    }
  }

  function collectOwnProps(
    typeNode: Node | undefined,
    out: Map<string, OwnPropInfo>,
    visited: Set<Node> = new Set(),
  ): void {
    if (!typeNode) return;

    if (typeNode.isKind(SyntaxKind.TypeLiteral)) {
      for (const member of typeNode.getMembers()) {
        const name = getMemberName(member);
        if (name) out.set(name, buildOwnProp(member));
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
            if (name) out.set(name, buildOwnProp(member));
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
            initializer,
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
          registerComponent({ name, decl: variableDecl, typeNode, initializer });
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
  // drop the others from the lookup map so JSX scanning skips them. The map
  // may have multiple keys per Component (initializer aliases), so filter
  // by Component identity, not by primary decl key.
  const candidates = components.filter((c) => c.ownProps.size > 0);
  const candidateSet = new Set<Component>(candidates);
  for (const [key, comp] of [...componentsByDeclKey.entries()]) {
    if (!candidateSet.has(comp)) componentsByDeclKey.delete(key);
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
      // For `<Foo>` the tag symbol points directly at the Foo variable.
      // For `<Card.Title>` the tag symbol is the synthetic `Title` property
      // on the Card object — which doesn't point back to the original
      // `const Title = ...` declaration. Also resolve via the tag's *type*
      // symbol, which DOES resolve back through the shorthand assignment.
      const tagSymbol = tagNode.getSymbol();
      let typeSymbol: TsmSymbol | undefined;
      try {
        typeSymbol = tagNode.getType().getSymbol();
      } catch {
        // getType() can throw on some malformed nodes; ignore.
      }
      const candidateSymbols = [tagSymbol, typeSymbol].filter(
        (s): s is TsmSymbol => s !== undefined,
      );
      if (candidateSymbols.length === 0) return;

      let matched: Component | undefined;
      outer: for (const candidate of candidateSymbols) {
        for (const sym of collectSymbolChain(candidate)) {
          for (const decl of sym.getDeclarations()) {
            const c = componentsByDeclKey.get(declKey(decl));
            if (c) {
              matched = c;
              break outer;
            }
          }
        }
      }
      if (!matched) return;

      const attributes = new Map<string, AttrValue[]>();
      let hasSpread = false;
      for (const attr of node.getAttributes()) {
        if (attr.isKind(SyntaxKind.JsxSpreadAttribute)) {
          hasSpread = true;
        } else if (attr.isKind(SyntaxKind.JsxAttribute)) {
          const name = attr.getNameNode().getText();
          const values = extractAttrValues(attr);
          const existing = attributes.get(name);
          if (existing) existing.push(...values);
          else attributes.set(name, [...values]);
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
        attributes,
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
    const consideredUsages = allUsages.filter((u) => !u.isIgnored);

    if (consideredUsages.length === 0) {
      // Component is unused (or only used by ignored callers). Skip — knip
      // and similar tools cover the unused-component case.
      continue;
    }

    const unused: UnusedProp[] = [];

    for (const [propName, { optional }] of component.ownProps) {
      if (propName === "children") {
        const anyCallerHasChildren = consideredUsages.some(
          (u) => u.hasChildren || u.attributes.has("children"),
        );
        if (!anyCallerHasChildren) {
          const passedInIgnored = allUsages.some(
            (u) => u.isIgnored && (u.hasChildren || u.attributes.has("children")),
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
        u.attributes.has(propName),
      );
      if (passedByAnyCaller) continue;

      const passedInIgnored = allUsages.some(
        (u) => u.isIgnored && u.attributes.has(propName),
      );
      unused.push({
        name: propName,
        optional,
        passedOnlyInIgnoredCallers: passedInIgnored,
      });
    }

    if (unused.length === 0) continue;

    const spreadCallers = consideredUsages.filter((u) => u.hasSpread).length;
    const nonSpreadCallers = consideredUsages.length - spreadCallers;
    const ignoredCallers = allUsages.filter((u) => u.isIgnored).length;

    findings.push({
      component: component.name,
      filePath: path.relative(projectRoot, component.filePath),
      line: component.line,
      unusedProps: unused,
      totalCallers: consideredUsages.length,
      nonSpreadCallers,
      spreadCallers,
      ignoredCallers,
      notes: component.notes,
    });
  }

  findings.sort((a, b) => {
    if (a.filePath !== b.filePath) return a.filePath.localeCompare(b.filePath);
    return a.line - b.line;
  });

  // ---- Pass 4: compute unused values for value-bearing prop types ----

  const unusedValues: UnusedValuesFinding[] = [];

  for (const component of candidates) {
    const allUsages = usagesByComponent.get(component) ?? [];
    const consideredUsages = allUsages.filter((u) => !u.isIgnored);
    if (consideredUsages.length === 0) continue;

    // Props already reported as unused are skipped — listing all their values
    // as unused would be redundant noise.
    const componentFinding = findings.find(
      (f) => f.component === component.name && f.line === component.line,
    );
    const fullyUnusedProps = new Set<string>(
      componentFinding?.unusedProps.map((p) => p.name) ?? [],
    );

    for (const [propName, info] of component.ownProps) {
      if (!info.valueType) continue;
      if (fullyUnusedProps.has(propName)) continue;
      if (propName === "children") continue;

      const candidateValues = info.valueType.candidates.slice();
      const defaultValue = component.defaults.get(propName);

      // If a destructuring default exists, undefined is unreachable inside
      // the component — drop it from candidates.
      if (defaultValue !== undefined) {
        const idx = candidateValues.indexOf(undefined);
        if (idx >= 0) candidateValues.splice(idx, 1);
      }

      const hasUndefinedCandidate = candidateValues.includes(undefined);
      const passed = new Set<CandidateValue>();
      let hasDynamic = false;
      let hasSpread = false;
      let anyOmission = false;

      for (const usage of consideredUsages) {
        if (usage.hasSpread) hasSpread = true;
        const values = usage.attributes.get(propName);
        if (values === undefined) {
          anyOmission = true;
          continue;
        }
        for (const v of values) {
          if (v === DYNAMIC) hasDynamic = true;
          else passed.add(v);
        }
      }

      if (anyOmission && hasUndefinedCandidate) passed.add(undefined);
      if (defaultValue !== undefined) passed.add(defaultValue);

      const unused = candidateValues.filter((v) => !passed.has(v));
      if (unused.length === 0) continue;

      const declared = candidateValues.filter(
        (v): v is LiteralValue => v !== undefined,
      );
      const unusedNonUndefined = unused.filter(
        (v): v is LiteralValue => v !== undefined,
      );
      const hasUnusedUndefined = unused.includes(undefined);

      const finding: UnusedValuesFinding = {
        component: component.name,
        filePath: path.relative(projectRoot, component.filePath),
        line: component.line,
        prop: propName,
        declType: info.declType ?? "",
        typeKind: info.valueType.kind,
        declared,
        unused: unusedNonUndefined,
        hasUndefinedCandidate,
        hasUnusedUndefined,
        hasDynamicCallers: hasDynamic,
        hasSpreadCallers: hasSpread,
      };
      if (defaultValue !== undefined && defaultValue !== null) {
        finding.defaultValue = defaultValue as LiteralValue;
      } else if (defaultValue === null) {
        finding.defaultValue = null;
      }
      unusedValues.push(finding);
    }
  }

  unusedValues.sort((a, b) => {
    if (a.filePath !== b.filePath) return a.filePath.localeCompare(b.filePath);
    if (a.line !== b.line) return a.line - b.line;
    return a.prop.localeCompare(b.prop);
  });

  // ---- Pass 5: detect redundant destructuring defaults ----
  //
  // A prop's destructuring default is "redundant" when no real caller ever
  // overrides it: every caller either omits the prop or passes the default
  // value explicitly. Suggests the prop could be removed or its default
  // dropped.

  const redundantDefaults: RedundantDefaultFinding[] = [];

  for (const component of candidates) {
    const allUsages = usagesByComponent.get(component) ?? [];
    const consideredUsages = allUsages.filter((u) => !u.isIgnored);
    if (consideredUsages.length === 0) continue;

    // Skip props that already appear in unused-prop findings — listing
    // their defaults as redundant would be noise.
    const componentFinding = findings.find(
      (f) => f.component === component.name && f.line === component.line,
    );
    const fullyUnusedProps = new Set<string>(
      componentFinding?.unusedProps.map((p) => p.name) ?? [],
    );

    for (const [propName, defaultValue] of component.defaults) {
      if (propName === "children") continue;
      if (defaultValue === undefined) continue;
      if (fullyUnusedProps.has(propName)) continue;

      let omits = 0;
      let passesDefault = 0;
      let passesNonDefault = false;
      let hasDynamic = false;
      let hasSpread = false;

      for (const usage of consideredUsages) {
        if (usage.hasSpread) hasSpread = true;
        const values = usage.attributes.get(propName);
        if (values === undefined) {
          omits++;
          continue;
        }
        let anyMatchesDefault = false;
        let anyNonDefault = false;
        for (const v of values) {
          if (v === DYNAMIC) {
            hasDynamic = true;
          } else if (v === defaultValue) {
            anyMatchesDefault = true;
          } else {
            anyNonDefault = true;
          }
        }
        if (anyNonDefault) passesNonDefault = true;
        else if (anyMatchesDefault) passesDefault++;
        // (If only DYNAMIC: hasDynamic is set but the caller is not
        // categorised as default/non-default. We don't claim "all callers
        // match the default" in that case.)
      }

      if (passesNonDefault) continue;
      if (omits + passesDefault === 0) continue;

      redundantDefaults.push({
        component: component.name,
        filePath: path.relative(projectRoot, component.filePath),
        line: component.line,
        prop: propName,
        defaultValue: defaultValue as LiteralValue,
        totalCallers: consideredUsages.length,
        callersOmitting: omits,
        callersPassingDefault: passesDefault,
        hasDynamicCallers: hasDynamic,
        hasSpreadCallers: hasSpread,
      });
    }
  }

  redundantDefaults.sort((a, b) => {
    if (a.filePath !== b.filePath) return a.filePath.localeCompare(b.filePath);
    if (a.line !== b.line) return a.line - b.line;
    return a.prop.localeCompare(b.prop);
  });

  return {
    componentsScanned: candidates.length,
    findings,
    unusedValues,
    redundantDefaults,
    options: {
      ignoreCallerPatterns: opts.ignoreCallerPatterns,
    },
  };
}
