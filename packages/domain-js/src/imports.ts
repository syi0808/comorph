import type { AstAdapter, SourceIndex } from "@comorph/ast";
import {
  getCurrentEditSession,
  ReviewEditSignal,
  type EditSession,
  type ReplaceSourceCommand,
} from "@comorph/edit";
import type { Diagnostic, PatchRange, SourceFile } from "@comorph/types";

interface ImportRuntime {
  file: SourceFile;
  adapter: AstAdapter;
  sourceIndex: SourceIndex;
}

interface NamedImport {
  imported: string;
  local: string;
  typeOnly: boolean;
}

interface ImportRecord {
  node?: unknown;
  source: string;
  range?: PatchRange;
  defaultLocal?: string;
  namespaceLocal?: string;
  named: NamedImport[];
  sideEffectOnly: boolean;
  commentSensitive: boolean;
}

export interface ImportManager {
  addDefault(local: string, source: string): void;
  addNamed(imported: string, source: string, local?: string): void;
  removeNamed(imported: string, source: string): void;
}

const managers = new WeakMap<EditSession, ImportManagerImpl>();

export function imports(): ImportManager {
  const session = getCurrentEditSession();
  const existing = managers.get(session);
  if (existing !== undefined) return existing;
  const context = session.context as ImportRuntime | undefined;
  if (context === undefined) {
    throw new Error("Import management requires an active source edit context.");
  }
  const manager = new ImportManagerImpl(session, context);
  managers.set(session, manager);
  return manager;
}

class ImportManagerImpl implements ImportManager {
  private readonly records: ImportRecord[];
  private readonly additions: ImportRecord[] = [];

  constructor(
    private readonly session: EditSession,
    runtime: ImportRuntime,
  ) {
    this.records = collectImports(runtime);
  }

  addDefault(local: string, source: string): void {
    assertIdentifier(local);
    const record = this.valueRecord(source) ?? this.newRecord(source);
    this.assertEditable(record);
    if (record.defaultLocal === local) return;
    if (record.defaultLocal !== undefined) {
      throw review(
        "import.target-exists",
        `A default import from "${source}" already exists as "${record.defaultLocal}".`,
      );
    }
    record.defaultLocal = local;
    record.sideEffectOnly = false;
    this.flush(record);
  }

  addNamed(imported: string, source: string, local = imported): void {
    assertIdentifier(imported);
    assertIdentifier(local);
    const record = this.valueRecord(source) ?? this.newRecord(source);
    this.assertEditable(record);
    if (
      record.named.some(
        (item) => !item.typeOnly && item.imported === imported && item.local === local,
      )
    ) {
      return;
    }
    record.named.push({ imported, local, typeOnly: false });
    record.sideEffectOnly = false;
    this.flush(record);
  }

  removeNamed(imported: string, source: string): void {
    const record = this.valueRecord(source);
    if (record === undefined) return;
    this.assertEditable(record);
    const originalLength = record.named.length;
    record.named = record.named.filter((item) => item.typeOnly || item.imported !== imported);
    if (record.named.length === originalLength) return;
    this.flush(record);
  }

  private valueRecord(source: string): ImportRecord | undefined {
    return this.records.find((record) => record.source === source && record.node !== undefined);
  }

  private newRecord(source: string): ImportRecord {
    const record: ImportRecord = {
      source,
      named: [],
      sideEffectOnly: false,
      commentSensitive: false,
    };
    this.records.push(record);
    this.additions.push(record);
    return record;
  }

  private assertEditable(record: ImportRecord): void {
    if (record.commentSensitive) {
      throw review(
        "patch.comment-sensitive",
        `Import from "${record.source}" has attached comments and was not changed.`,
      );
    }
  }

  private flush(record: ImportRecord): void {
    if (record.range === undefined) {
      this.flushAdditions();
      return;
    }
    const replacement = renderImport(record);
    const existing = this.session.commands.find(
      (command): command is ReplaceSourceCommand =>
        command.kind === "source.replace" &&
        command.range.start === record.range?.start &&
        command.range.end === record.range.end,
    );
    if (existing !== undefined) {
      existing.replacement = replacement;
    } else {
      this.session.addCommand({
        kind: "source.replace",
        range: record.range,
        replacement,
      });
    }
  }

  private flushAdditions(): void {
    const imports = this.additions
      .map(renderImport)
      .filter((value) => value.length > 0)
      .join("\n");
    const existing = this.session.commands.find(
      (command): command is ReplaceSourceCommand =>
        command.kind === "source.replace" && command.range.start === 0 && command.range.end === 0,
    );
    const replacement = imports.length === 0 ? "" : `${imports}\n`;
    if (existing !== undefined) {
      existing.replacement = replacement;
    } else {
      this.session.addCommand({
        kind: "source.replace",
        range: { start: 0, end: 0 },
        replacement,
      });
    }
  }
}

function collectImports(runtime: ImportRuntime): ImportRecord[] {
  const records: ImportRecord[] = [];
  for (const node of walk(runtime.file.ast, runtime.adapter)) {
    if (!runtime.adapter.isImportDeclaration(node)) continue;
    if (runtime.adapter.importDeclarationKind?.(node) === "type") continue;
    const source = runtime.adapter.importSource(node);
    const span = runtime.adapter.span(node);
    if (source === undefined || span === undefined) continue;
    let range: PatchRange;
    try {
      range = runtime.sourceIndex.toPatchRange(span);
    } catch {
      continue;
    }
    const text = runtime.sourceIndex.text(range);
    const record: ImportRecord = {
      node,
      source,
      range,
      named: [],
      sideEffectOnly: runtime.adapter.importSpecifiers(node).length === 0,
      commentSensitive: /\/\/|\/\*/.test(text),
    };
    for (const specifier of runtime.adapter.importSpecifiers(node)) {
      const kind = runtime.adapter.importSpecifierKind?.(specifier);
      const local = runtime.adapter.importSpecifierLocalName?.(specifier);
      if (kind === undefined || local === undefined) continue;
      if (kind === "default") record.defaultLocal = local;
      if (kind === "namespace") record.namespaceLocal = local;
      if (kind === "named") {
        const imported = runtime.adapter.importSpecifierImportedName?.(specifier);
        if (imported !== undefined) {
          record.named.push({
            imported,
            local,
            typeOnly: runtime.adapter.importSpecifierIsTypeOnly?.(specifier) === true,
          });
        }
      }
    }
    records.push(record);
  }
  return records;
}

function renderImport(record: ImportRecord): string {
  const bindings: string[] = [];
  if (record.defaultLocal !== undefined) bindings.push(record.defaultLocal);
  if (record.namespaceLocal !== undefined) {
    bindings.push(`* as ${record.namespaceLocal}`);
  }
  if (record.named.length > 0) {
    const named = record.named
      .map((item) => {
        const name =
          item.imported === item.local ? item.imported : `${item.imported} as ${item.local}`;
        return item.typeOnly ? `type ${name}` : name;
      })
      .join(", ");
    bindings.push(`{ ${named} }`);
  }
  if (bindings.length === 0) {
    return record.sideEffectOnly ? `import ${JSON.stringify(record.source)};` : "";
  }
  return `import ${bindings.join(", ")} from ${JSON.stringify(record.source)};`;
}

function* walk(root: unknown, adapter: AstAdapter): Iterable<unknown> {
  const stack = [root];
  while (stack.length > 0) {
    const node = stack.pop();
    if (node === undefined) continue;
    yield node;
    const children = [...adapter.children(node)];
    for (let index = children.length - 1; index >= 0; index -= 1) {
      const child = children[index];
      if (child !== undefined) stack.push(child);
    }
  }
}

function assertIdentifier(value: string): void {
  if (!/^[$_\p{ID_Start}][$_\u200C\u200D\p{ID_Continue}]*$/u.test(value)) {
    throw new TypeError(`Invalid JavaScript identifier: ${value}`);
  }
}

function review(code: Diagnostic["code"], message: string): ReviewEditSignal {
  return new ReviewEditSignal({
    code,
    severity: "review",
    message,
    confidence: "needs-review",
  });
}
