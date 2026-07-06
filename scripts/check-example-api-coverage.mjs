import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import ts from "typescript";

const root = resolve(import.meta.dirname, "..");
const examplesRoot = join(root, "examples");
const modules = new Set(["comorph", "@comorph/runner", "@comorph/test-utils"]);
const runtimeExports = Object.fromEntries(
  [
    ["comorph", "packages/comorph/src/index.ts"],
    ["@comorph/runner", "packages/runner/src/index.ts"],
    ["@comorph/test-utils", "packages/test-utils/src/index.ts"],
  ].map(([moduleName, path]) => [moduleName, readRuntimeExports(join(root, path))]),
);
const publicMethods = [
  "addDefault",
  "addNamed",
  "addNamespace",
  "after",
  "ancestors",
  "append",
  "args",
  "as",
  "at",
  "before",
  "binding",
  "body",
  "callee",
  "children",
  "changeSource",
  "close",
  "computed",
  "declaration",
  "declarationKind",
  "declarators",
  "diagnostic",
  "edit",
  "entries",
  "element",
  "expression",
  "exportSpecifier",
  "fail",
  "filter",
  "find",
  "findAll",
  "findNode",
  "first",
  "forEach",
  "get",
  "has",
  "importBinding",
  "importSpecifier",
  "importedAsDefaultFrom",
  "importedAsNamespaceFrom",
  "importedFrom",
  "is",
  "isAsync",
  "isCalled",
  "isGenerator",
  "isGlobal",
  "isImport",
  "isLocalBinding",
  "isShadowed",
  "isShadowedAt",
  "js",
  "jsLike",
  "jsx",
  "jsxTag",
  "kind",
  "key",
  "language",
  "map",
  "mapString",
  "memberObject",
  "memberProperty",
  "move",
  "moveNamed",
  "movePaths",
  "name",
  "object",
  "origin",
  "parent",
  "parentObject",
  "params",
  "path",
  "prepend",
  "property",
  "raw",
  "reference",
  "references",
  "remove",
  "removeIfEmpty",
  "removeNamed",
  "renameNamed",
  "rename",
  "replaceImport",
  "replaceName",
  "replaceWith",
  "replaceAll",
  "review",
  "set",
  "setDefault",
  "setValue",
  "skip",
  "source",
  "span",
  "specifiers",
  "structurallyEquals",
  "rest",
  "take",
  "text",
  "trySet",
  "ts",
  "tsx",
  "use",
  "value",
  "valueForAssignment",
  "valueOrFail",
  "valueOrReview",
  "valueOrSkip",
  "where",
];

const files = sourceFiles(examplesRoot);
const config = ts.readConfigFile(join(root, "tsconfig.json"), (path) => readFileSync(path, "utf8"));
const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, root);
const program = ts.createProgram(files, parsed.options);
const checker = program.getTypeChecker();
const inventory = new Set([
  ...Object.entries(runtimeExports).flatMap(([moduleName, names]) =>
    names.map((name) => `export:${moduleName}:${name}`),
  ),
  ...publicMethods.map((name) => `method:${name}`),
]);
const covered = new Set();
const byExample = new Map();

for (const sourceFile of program.getSourceFiles()) {
  if (!sourceFile.fileName.startsWith(examplesRoot) || sourceFile.isDeclarationFile) continue;
  const example = relative(examplesRoot, sourceFile.fileName).split("/")[0];
  const own = byExample.get(example) ?? new Set();
  byExample.set(example, own);
  const imported = new Map();

  for (const statement of sourceFile.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) {
      continue;
    }
    const moduleName = statement.moduleSpecifier.text;
    if (!modules.has(moduleName) || statement.importClause?.namedBindings === undefined) continue;
    if (!ts.isNamedImports(statement.importClause.namedBindings)) continue;
    for (const element of statement.importClause.namedBindings.elements) {
      const importedName = element.propertyName?.text ?? element.name.text;
      const key = `export:${moduleName}:${importedName}`;
      if (inventory.has(key)) imported.set(element.name.text, key);
    }
  }

  const visit = (node) => {
    if (
      ts.isIdentifier(node) &&
      !ts.isImportSpecifier(node.parent) &&
      imported.has(node.text) &&
      checker.getSymbolAtLocation(node) !== undefined
    ) {
      mark(imported.get(node.text), own);
    }
    if (ts.isPropertyAccessExpression(node)) {
      const key = `method:${node.name.text}`;
      const symbol = checker.getSymbolAtLocation(node.name);
      const fromPublicPackage = symbol?.declarations?.some((declaration) =>
        declaration.getSourceFile().fileName.includes("/packages/"),
      );
      if (inventory.has(key) && fromPublicPackage) mark(key, own);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
}

const percentage = covered.size / inventory.size;
for (const [example, points] of [...byExample].sort()) {
  console.log(`${example}: ${points.size} API points`);
}
console.log(
  `Combined example API coverage: ${covered.size}/${inventory.size} (${(percentage * 100).toFixed(2)}%)`,
);
const uncovered = [...inventory].filter((key) => !covered.has(key)).sort();
if (uncovered.length > 0) console.log(`Uncovered: ${uncovered.join(", ")}`);
if (percentage < 0.98) process.exitCode = 1;

function mark(key, own) {
  covered.add(key);
  own.add(key);
}

function sourceFiles(directory) {
  const result = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "legacy-project" && entry.name !== "comorph-repros") {
        result.push(...sourceFiles(path));
      }
    } else if (/\.[cm]?tsx?$/u.test(entry.name) && !entry.name.endsWith(".d.ts")) {
      result.push(path);
    }
  }
  return result;
}

function readRuntimeExports(path) {
  const source = ts.createSourceFile(
    path,
    readFileSync(path, "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const names = [];
  for (const statement of source.statements) {
    if (
      !ts.isExportDeclaration(statement) ||
      statement.isTypeOnly ||
      statement.exportClause === undefined ||
      !ts.isNamedExports(statement.exportClause)
    ) {
      continue;
    }
    for (const element of statement.exportClause.elements) {
      if (!element.isTypeOnly) names.push(element.name.text);
    }
  }
  return [...new Set(names)].sort();
}
