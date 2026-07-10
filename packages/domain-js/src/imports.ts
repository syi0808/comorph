import type { AstAdapter, SourceIndex } from "@comorph/ast";
import {
  getCurrentEditSession,
  ReviewEditSignal,
  type EditSession,
  type ReplaceSourceCommand,
} from "@comorph/edit";
import type {
  BindingReference,
  Diagnostic,
  NodeCapture,
  NodeInput,
  PatchRange,
  ReferenceCapture,
  ReplaceImportInput,
  SourceFile,
  Span,
} from "@comorph/types";
import type { PathFailure, ValueResult } from "./object-result.js";
import { createPathFailure } from "./object-result.js";

interface ImportRuntime {
  file: SourceFile;
  adapter: AstAdapter;
  sourceIndex: SourceIndex;
}

interface NamedImport {
  imported: string;
  local: string;
  typeOnly: boolean;
  node?: unknown;
}

interface ImportRecord {
  node?: unknown;
  source: string;
  range?: PatchRange;
  defaultLocal?: string;
  defaultNode?: unknown;
  namespaceLocal?: string;
  namespaceNode?: unknown;
  named: NamedImport[];
  sideEffectOnly: boolean;
  declarationTypeOnly: boolean;
  commentSensitive: boolean;
}

export interface ImportManager {
  addDefault(local: string, source: string): void;
  addNamed(imported: string, source: string, localOrOptions?: string | NamedImportOptions): void;
  removeNamed(imported: string, source: string, options?: { typeOnly?: boolean }): void;
  moveNamed(options: MoveNamedImportOptions): void;
  renameNamed(options: RenameNamedImportOptions): void;
  changeSource(options: ChangeImportSourceOptions): void;
  findNamed(
    imported: string,
    source: string,
    options?: FindNamedImportOptions,
  ): ImportBindingResult;
  findDefault(source: string): ImportBindingResult;
  findNamespace(source: string): ImportBindingResult;
  removeDeclaration(source: string): void;
}

export interface NamedImportOptions {
  local?: string;
  typeOnly?: boolean;
}

export interface MoveNamedImportOptions {
  imported: string;
  from: string;
  to: string;
  newImported?: string;
  typeOnly?: boolean;
}

export interface RenameNamedImportOptions {
  imported: string;
  source: string;
  newImported: string;
}

export interface ChangeImportSourceOptions {
  from: string;
  to: string;
}

export interface FindNamedImportOptions {
  typeOnly?: boolean;
}

export type ImportBindingResult = ValueResult<ImportBindingHandle, "value"> | PathFailure;

export interface ImportBindingHandle {
  imported(): string | "default" | "*";
  local(): string;
  source(): string;
  kind(): "named" | "default" | "namespace";
  typeOnly(): boolean;
  remove(): ValueResult<void, "ok">;
  renameImported(name: string): ValueResult<void, "ok">;
  moveToSource(source: string): ValueResult<void, "ok">;
  references(): readonly ReferenceCapture[];
}

interface ImportBindingDescriptor {
  kind: "named" | "default" | "namespace";
  imported: string | "default" | "*";
  local: string;
  typeOnly: boolean;
  node?: unknown;
  named?: NamedImport;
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
  private readonly runtime: ImportRuntime;

  constructor(
    private readonly session: EditSession,
    runtime: ImportRuntime,
  ) {
    this.runtime = runtime;
    this.records = collectImports(runtime);
  }

  addDefault(local: string, source: string): void {
    assertIdentifier(local);
    const record = this.valueRecord(source, false) ?? this.newRecord(source);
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

  addNamed(
    imported: string,
    source: string,
    localOrOptions: string | NamedImportOptions = {},
  ): void {
    const options = typeof localOrOptions === "string" ? { local: localOrOptions } : localOrOptions;
    const local = options.local ?? imported;
    const typeOnly = options.typeOnly === true;
    assertIdentifier(imported);
    assertIdentifier(local);
    const record = this.valueRecord(source, typeOnly) ?? this.newRecord(source);
    this.assertEditable(record);
    if (
      record.named.some(
        (item) => item.typeOnly === typeOnly && item.imported === imported && item.local === local,
      )
    ) {
      return;
    }
    record.named.push({ imported, local, typeOnly });
    record.sideEffectOnly = false;
    this.flush(record);
  }

  removeNamed(imported: string, source: string, options: { typeOnly?: boolean } = {}): void {
    const record = this.valueRecord(source, options.typeOnly);
    if (record === undefined) return;
    this.assertEditable(record);
    const originalLength = record.named.length;
    record.named = record.named.filter(
      (item) =>
        item.imported !== imported ||
        (options.typeOnly !== undefined && item.typeOnly !== options.typeOnly),
    );
    if (record.named.length === originalLength) return;
    this.flush(record);
  }

  moveNamed(options: MoveNamedImportOptions): void {
    const source = this.records.find((record) => record.source === options.from);
    const existing = source?.named.find(
      (item) =>
        item.imported === options.imported &&
        (options.typeOnly === undefined || item.typeOnly === options.typeOnly),
    );
    const imported = options.newImported ?? options.imported;
    const local =
      options.newImported !== undefined && existing?.local === options.imported
        ? options.newImported
        : (existing?.local ?? imported);
    const typeOnly = options.typeOnly ?? existing?.typeOnly ?? false;
    this.removeNamed(
      options.imported,
      options.from,
      options.typeOnly === undefined ? {} : { typeOnly: options.typeOnly },
    );
    this.addNamed(imported, options.to, { local, typeOnly });
  }

  renameNamed(options: RenameNamedImportOptions): void {
    const record = this.records.find((item) => item.source === options.source);
    if (record === undefined) return;
    this.assertEditable(record);
    const item = record.named.find((named) => named.imported === options.imported);
    if (item === undefined) return;
    item.imported = options.newImported;
    this.flush(record);
  }

  changeSource(options: ChangeImportSourceOptions): void {
    for (const record of this.records.filter((item) => item.source === options.from)) {
      this.assertEditable(record);
      record.source = options.to;
      this.flush(record);
    }
  }

  findNamed(
    imported: string,
    source: string,
    options: FindNamedImportOptions = {},
  ): ImportBindingResult {
    const record = this.records.find((item) => item.source === source);
    const item = record?.named.find(
      (candidate) =>
        candidate.imported === imported &&
        (options.typeOnly === undefined || candidate.typeOnly === options.typeOnly),
    );
    if (record === undefined || item === undefined) {
      return createPathFailure("missing", `import:${source}:${imported}`);
    }
    return successfulResult(
      "value",
      new ImportBindingHandleImpl(this, record, {
        kind: "named",
        imported: item.imported,
        local: item.local,
        typeOnly: item.typeOnly,
        node: item.node,
        named: item,
      }),
    );
  }

  findDefault(source: string): ImportBindingResult {
    const record = this.records.find(
      (candidate) => candidate.source === source && candidate.defaultLocal !== undefined,
    );
    if (record?.defaultLocal === undefined) {
      return createPathFailure("missing", `import:${source}:default`);
    }
    return successfulResult(
      "value",
      new ImportBindingHandleImpl(this, record, {
        kind: "default",
        imported: "default",
        local: record.defaultLocal,
        typeOnly: record.declarationTypeOnly,
        node: record.defaultNode,
      }),
    );
  }

  findNamespace(source: string): ImportBindingResult {
    const record = this.records.find(
      (candidate) => candidate.source === source && candidate.namespaceLocal !== undefined,
    );
    if (record?.namespaceLocal === undefined) {
      return createPathFailure("missing", `import:${source}:*`);
    }
    return successfulResult(
      "value",
      new ImportBindingHandleImpl(this, record, {
        kind: "namespace",
        imported: "*",
        local: record.namespaceLocal,
        typeOnly: record.declarationTypeOnly,
        node: record.namespaceNode,
      }),
    );
  }

  removeDeclaration(source: string): void {
    for (const record of this.records.filter((candidate) => candidate.source === source)) {
      this.assertEditable(record);
      delete record.defaultLocal;
      delete record.namespaceLocal;
      record.named = [];
      record.sideEffectOnly = false;
      this.flush(record);
    }
  }

  removeBinding(record: ImportRecord, binding: ImportBindingDescriptor): ValueResult<void, "ok"> {
    this.assertEditable(record);
    if (binding.kind === "named" && binding.named !== undefined) {
      record.named = record.named.filter((candidate) => candidate !== binding.named);
    } else if (binding.kind === "default") {
      delete record.defaultLocal;
    } else if (binding.kind === "namespace") {
      delete record.namespaceLocal;
    }
    record.sideEffectOnly = false;
    this.flush(record);
    return successfulResult("ok", undefined);
  }

  renameImported(
    record: ImportRecord,
    binding: ImportBindingDescriptor,
    name: string,
  ): ValueResult<void, "ok"> {
    if (binding.kind !== "named" || binding.named === undefined) {
      throw new TypeError("Only named import bindings have an imported name that can be renamed.");
    }
    assertIdentifier(name);
    this.assertEditable(record);
    const item = binding.named;
    const previousImported = item.imported;
    item.imported = name;
    if (item.local === previousImported) item.local = name;
    this.flush(record);
    return successfulResult("ok", undefined);
  }

  moveToSource(
    record: ImportRecord,
    binding: ImportBindingDescriptor,
    source: string,
  ): ValueResult<void, "ok"> {
    this.assertEditable(record);
    this.removeBinding(record, binding);
    if (binding.kind === "named") {
      this.addNamed(binding.imported, source, {
        local: binding.local,
        typeOnly: binding.typeOnly,
      });
    } else if (binding.kind === "default") {
      this.addDefault(binding.local, source);
    } else {
      const target = this.valueRecord(source, binding.typeOnly) ?? this.newRecord(source);
      this.assertEditable(target);
      if (target.namespaceLocal !== undefined && target.namespaceLocal !== binding.local) {
        throw review(
          "import.target-exists",
          `A namespace import from "${source}" already exists as "${target.namespaceLocal}".`,
        );
      }
      target.namespaceLocal = binding.local;
      target.sideEffectOnly = false;
      this.flush(target);
    }
    return successfulResult("ok", undefined);
  }

  referencesFor(
    binding: ImportBindingDescriptor,
    originalLocal: string,
  ): readonly ReferenceCapture[] {
    const references: ReferenceCapture[] = [];
    for (const node of walk(this.runtime.file.ast, this.runtime.adapter)) {
      if (!this.runtime.adapter.isIdentifier(node)) continue;
      if (this.runtime.adapter.identifierName(node) !== originalLocal) continue;
      if (node === binding.node) continue;
      if (insideImportDeclaration(node, this.runtime.adapter, this.runtime.file.ast)) continue;
      if (isBindingIdentifier(node)) continue;
      if (isShadowedReference(node, originalLocal, this.runtime.adapter, this.runtime.file.ast)) {
        continue;
      }
      references.push(new ImportReferenceCapture(node, this.runtime, originalLocal));
    }
    return references;
  }

  private valueRecord(source: string, typeOnly?: boolean): ImportRecord | undefined {
    return this.records.find(
      (record) =>
        record.source === source &&
        record.node !== undefined &&
        (typeOnly === undefined || record.declarationTypeOnly === typeOnly),
    );
  }

  private newRecord(source: string): ImportRecord {
    const record: ImportRecord = {
      source,
      named: [],
      sideEffectOnly: false,
      declarationTypeOnly: false,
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
    const lineEnd = runtime.file.source.indexOf("\n", range.end);
    const trailingText = runtime.file.source.slice(
      range.end,
      lineEnd < 0 ? runtime.file.source.length : lineEnd,
    );
    const record: ImportRecord = {
      node,
      source,
      range,
      named: [],
      sideEffectOnly: runtime.adapter.importSpecifiers(node).length === 0,
      declarationTypeOnly: runtime.adapter.importDeclarationKind?.(node) === "type",
      commentSensitive: /\/\/|\/\*/.test(text) || /\/\/|\/\*/.test(trailingText),
    };
    for (const specifier of runtime.adapter.importSpecifiers(node)) {
      const kind = runtime.adapter.importSpecifierKind?.(specifier);
      const local = runtime.adapter.importSpecifierLocalName?.(specifier);
      if (kind === undefined || local === undefined) continue;
      if (kind === "default") {
        record.defaultLocal = local;
        record.defaultNode = specifier;
      }
      if (kind === "namespace") {
        record.namespaceLocal = local;
        record.namespaceNode = specifier;
      }
      if (kind === "named") {
        const imported = runtime.adapter.importSpecifierImportedName?.(specifier);
        if (imported !== undefined) {
          record.named.push({
            imported,
            local,
            typeOnly:
              record.declarationTypeOnly ||
              runtime.adapter.importSpecifierIsTypeOnly?.(specifier) === true,
            node: specifier,
          });
        }
      }
    }
    records.push(record);
  }
  return records;
}

class ImportBindingHandleImpl implements ImportBindingHandle {
  private readonly originalLocal: string;

  constructor(
    private readonly manager: ImportManagerImpl,
    private readonly record: ImportRecord,
    private readonly binding: ImportBindingDescriptor,
  ) {
    this.originalLocal = binding.local;
  }

  imported(): string | "default" | "*" {
    return this.binding.named?.imported ?? this.binding.imported;
  }

  local(): string {
    return this.originalLocal;
  }

  source(): string {
    return this.record.source;
  }

  kind(): "named" | "default" | "namespace" {
    return this.binding.kind;
  }

  typeOnly(): boolean {
    return this.binding.typeOnly;
  }

  remove(): ValueResult<void, "ok"> {
    return this.manager.removeBinding(this.record, this.binding);
  }

  renameImported(name: string): ValueResult<void, "ok"> {
    return this.manager.renameImported(this.record, this.binding, name);
  }

  moveToSource(source: string): ValueResult<void, "ok"> {
    return this.manager.moveToSource(this.record, this.binding, source);
  }

  references(): readonly ReferenceCapture[] {
    return this.manager.referencesFor(this.binding, this.originalLocal);
  }
}

class ImportReferenceCapture implements ReferenceCapture {
  readonly referenceBrand = true as const;

  constructor(
    readonly node: unknown,
    readonly runtime: ImportRuntime,
    private readonly referenceName: string,
  ) {}

  get file(): SourceFile {
    return this.runtime.file;
  }

  kind(): string {
    return this.runtime.adapter.kind(this.node);
  }

  language(): string {
    return /\.(?:mts|cts|ts|tsx)$/.test(this.file.path) ? "typescript" : "javascript";
  }

  raw(): unknown {
    return this.node;
  }

  span(): Span | undefined {
    return this.runtime.adapter.span(this.node);
  }

  text(): string {
    const span = this.span();
    if (span === undefined) return "";
    return this.runtime.sourceIndex.text(this.runtime.sourceIndex.toPatchRange(span));
  }

  parent(): undefined {
    return undefined;
  }

  ancestors(): NodeCapture[] {
    return [];
  }

  children(): NodeCapture[] {
    return [];
  }

  is(kind: string): boolean {
    return this.kind() === kind;
  }

  as<T extends NodeCapture>(kind: string): T | undefined {
    return this.is(kind) ? (this as unknown as T) : undefined;
  }

  replaceWith(_value: NodeInput): void {
    throw new TypeError("Import references only support name replacement.");
  }

  remove(): void {
    throw new TypeError("Import references cannot be removed directly.");
  }

  before(_value: NodeInput): void {
    throw new TypeError("Import references cannot insert siblings.");
  }

  after(_value: NodeInput): void {
    throw new TypeError("Import references cannot insert siblings.");
  }

  structurallyEquals(other: NodeCapture): boolean {
    return this.raw() === other.raw();
  }

  name(): string {
    return this.referenceName;
  }

  rename(name: string): void {
    this.replaceName(name);
  }

  replaceName(name: string): void {
    assertIdentifier(name);
    const span = this.span();
    if (span === undefined) throw new TypeError("Reference has no source range.");
    getCurrentEditSession().addCommand({
      kind: "source.replace",
      range: this.runtime.sourceIndex.toPatchRange(span),
      replacement: name,
    });
  }

  replaceImport(_input: ReplaceImportInput): void {
    throw new TypeError("Import binding references do not support replaceImport().");
  }

  binding(): BindingReference | undefined {
    return undefined;
  }

  importedFrom(): boolean {
    return false;
  }

  importedAsDefaultFrom(): boolean {
    return false;
  }

  importedAsNamespaceFrom(): boolean {
    return false;
  }

  isLocalBinding(): boolean {
    return true;
  }

  isGlobal(): boolean {
    return false;
  }

  isShadowed(): boolean {
    return false;
  }

  declaration(): undefined {
    return undefined;
  }

  references(): readonly ReferenceCapture[] {
    return [];
  }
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
        return item.typeOnly && !record.declarationTypeOnly ? `type ${name}` : name;
      })
      .join(", ");
    bindings.push(`{ ${named} }`);
  }
  if (bindings.length === 0) {
    return record.sideEffectOnly ? `import ${JSON.stringify(record.source)};` : "";
  }
  return `import${record.declarationTypeOnly ? " type" : ""} ${bindings.join(", ")} from ${JSON.stringify(record.source)};`;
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

function insideImportDeclaration(node: unknown, adapter: AstAdapter, root: unknown): boolean {
  let found = false;
  let inside = false;
  const visit = (current: unknown, inImport: boolean): void => {
    if (current === node) {
      found = true;
      inside = inImport;
      return;
    }
    for (const child of adapter.children(current)) {
      if (found) return;
      visit(child, inImport || adapter.isImportDeclaration(current));
    }
  };
  visit(root, false);
  return inside;
}

function isBindingIdentifier(node: unknown): boolean {
  const value = node as { type?: unknown; parent?: unknown };
  void value;
  return false;
}

function isShadowedReference(
  node: unknown,
  name: string,
  adapter: AstAdapter,
  root: unknown,
): boolean {
  const path = pathToNode(root, node, adapter);
  for (const ancestor of path.slice(0, -1)) {
    if (adapter.isProgram(ancestor)) continue;
    if (adapter.scopeBindings?.(ancestor)?.includes(name)) return true;
  }
  return false;
}

function pathToNode(root: unknown, target: unknown, adapter: AstAdapter): unknown[] {
  const path: unknown[] = [];
  const visit = (node: unknown): boolean => {
    path.push(node);
    if (node === target) return true;
    for (const child of adapter.children(node)) {
      if (visit(child)) return true;
    }
    path.pop();
    return false;
  };
  visit(root);
  return path;
}

function successfulResult<T, Kind extends string>(kind: Kind, value: T): ValueResult<T, Kind> {
  return {
    kind,
    valueOrSkip: () => value,
    valueOrReview: () => value,
    valueOrFail: () => value,
  };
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
