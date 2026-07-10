import { captureRuntime, getCaptureRuntime, type RuntimeCaptureCarrier } from "@comorph/ast";
import { getCurrentEditSession, ReviewEditSignal } from "@comorph/edit";
import type {
  Diagnostic,
  ExpressionCapture,
  NodeCapture,
  NodeInput,
  ObjectLikeCapture,
  ObjectPropertyCapture,
  PropertyEditResult,
  SourceFile,
  Span,
  StaticPathResult,
} from "@comorph/types";
import type { ObjectPathInput } from "./object-path.js";
import { parseObjectPath, stringifyObjectPath } from "./object-path.js";
import type { ObjectPolicyInput } from "./object-policy.js";
import {
  createPathFailure,
  createTakenValue,
  type PathTakeResult,
  type PathFailureKind,
  type PathOrigin,
  type TakenValue,
  type ValueResult,
} from "./object-result.js";
import { resolveObjectPath } from "./object-resolver.js";

export type AssignableValue =
  | TakenValue
  | ExpressionCapture
  | NodeCapture
  | NodeInput
  | string
  | number
  | boolean
  | null;

export interface ObjectSetOptions {
  overwrite?: boolean;
  insert?: "preserve-order" | "first" | "last";
  createParents?: boolean;
}

export type PathSetResult =
  | { kind: "ok" }
  | { kind: "target-exists"; review(message?: string): never }
  | { kind: "unsupported"; review(message?: string): never };

export type PathRemoveResult = { kind: "ok" } | { kind: "missing" } | { kind: "unsupported" };

export type PathHasResult = { kind: "yes" } | { kind: "no" } | { kind: "unknown" };

export interface ObjectEntry {
  readonly key: string;
  readonly value: ExpressionCapture;
  readonly property: ObjectPropertyCapture;
}

export type ObjectEntriesResult =
  | ValueResult<readonly ObjectEntry[], "value">
  | import("./object-result.js").PathFailure;

export type ObjectRenameResult = ValueResult<void, "ok"> | import("./object-result.js").PathFailure;

export interface ObjectEditor {
  get(path: ObjectPathInput): PathTakeResult;
  take(path: ObjectPathInput): PathTakeResult;
  set(path: ObjectPathInput, value: AssignableValue, options?: ObjectSetOptions): void;
  trySet(path: ObjectPathInput, value: AssignableValue, options?: ObjectSetOptions): PathSetResult;
  remove(path: ObjectPathInput): PathRemoveResult;
  move(from: ObjectPathInput, to: ObjectPathInput): PathTakeResult;
  movePaths(paths: Readonly<Record<string, ObjectPathInput>>): void;
  has(path: ObjectPathInput): PathHasResult;
  rename(path: ObjectPathInput, newKey: string): ObjectRenameResult;
  entries(path?: ObjectPathInput): ObjectEntriesResult;
  takeEntries(path: ObjectPathInput): ObjectEntriesResult;
  raw(): unknown;
}

export class ObjectEditorImpl implements ObjectEditor {
  constructor(
    private readonly input: ObjectLikeCapture | ExpressionCapture | NodeCapture,
    private readonly policy?: ObjectPolicyInput,
  ) {}

  get(path: ObjectPathInput): PathTakeResult {
    return this.resolvePath(path, false);
  }

  take(path: ObjectPathInput): PathTakeResult {
    return this.resolvePath(path, true);
  }

  set(path: ObjectPathInput, value: AssignableValue, options?: ObjectSetOptions): void {
    const result = this.trySet(path, value, options);
    if (result.kind !== "ok") result.review();
  }

  trySet(
    path: ObjectPathInput,
    value: AssignableValue,
    options: ObjectSetOptions = {},
  ): PathSetResult {
    const runtime = getCaptureRuntime<unknown>(this.input);
    if (runtime === undefined) return unsupportedSetResult(path);
    const root = this.resolveRoot(runtime);
    if (root.kind === "failure") return unsupportedSetResult(path);

    const segments = parseObjectPath(path);
    const pathText = stringifyObjectPath(path);
    const pending = this.pendingCommand(pathText);
    const existing = resolveObjectPath(runtime.adapter, root.node, segments);
    if (
      (pending?.kind === "object.set-property" ||
        (existing.kind === "found" && !this.isPendingRemoved(pathText))) &&
      options.overwrite !== true
    ) {
      return targetExistsResult(path);
    }
    if (
      existing.kind === "failure" &&
      existing.failure !== "missing" &&
      existing.failure !== "from-spread"
    ) {
      return unsupportedSetResult(path);
    }
    if (existing.kind === "failure" && existing.failure === "from-spread") {
      return unsupportedSetResult(path);
    }

    let targetObject: unknown = root.node;
    let propertyPath: readonly string[] | undefined;
    if (segments.length > 1) {
      const parent = resolveObjectPath(runtime.adapter, root.node, segments.slice(0, -1));
      if (parent.kind === "found" && runtime.adapter.isObjectExpression(parent.value)) {
        targetObject = parent.value;
      } else if (options.createParents === false) {
        return unsupportedSetResult(path);
      } else {
        const target = this.resolveDeepestSetTarget(runtime, root.node, segments);
        if (target === undefined) return unsupportedSetResult(path);
        targetObject = target.object;
        propertyPath = target.propertyPath;
      }
    }

    getCurrentEditSession().addCommand({
      kind: "object.set-property",
      path: pathText,
      ...(propertyPath === undefined ? {} : { propertyPath }),
      value,
      target: this.input,
      insert: options.insert ?? "preserve-order",
      targetObject,
      ...(existing.kind === "found" ? { existingTrace: existing.trace } : {}),
    });
    if (pending?.kind === "object.remove-property") {
      const commands = getCurrentEditSession().commands;
      const removalIndex = commands.lastIndexOf(pending);
      if (removalIndex >= 0) commands.splice(removalIndex, 1);
    }
    return { kind: "ok" };
  }

  remove(path: ObjectPathInput): PathRemoveResult {
    const pathText = stringifyObjectPath(path);
    const session = getCurrentEditSession();
    const pending = this.pendingCommand(pathText);
    if (pending?.kind === "object.set-property") {
      const index = session.commands.lastIndexOf(pending);
      if (index >= 0) session.commands.splice(index, 1);
      if (pending.existingTrace !== undefined) {
        session.addCommand({
          kind: "object.remove-property",
          path: pathText,
          target: this.input,
          trace: pending.existingTrace,
        });
      }
      return { kind: "ok" };
    }
    if (this.isPendingRemoved(pathText)) return { kind: "missing" };
    const runtime = getCaptureRuntime<unknown>(this.input);
    if (runtime === undefined) return { kind: "unsupported" };
    const root = this.resolveRoot(runtime);
    if (root.kind === "failure") {
      return root.failure === "missing" ? { kind: "missing" } : { kind: "unsupported" };
    }
    const result = resolveObjectPath(runtime.adapter, root.node, parseObjectPath(path));
    if (result.kind === "failure") {
      return result.failure === "missing" ? { kind: "missing" } : { kind: "unsupported" };
    }
    getCurrentEditSession().addCommand({
      kind: "object.remove-property",
      path: pathText,
      target: this.input,
      trace: result.trace,
    });
    return { kind: "ok" };
  }

  move(from: ObjectPathInput, to: ObjectPathInput): PathTakeResult {
    const value = this.take(from);
    if (value.kind === "value") this.set(to, value);
    return value;
  }

  movePaths(paths: Readonly<Record<string, ObjectPathInput>>): void {
    for (const [from, to] of Object.entries(paths)) {
      this.move(from, to).valueOrSkip();
    }
  }

  has(path: ObjectPathInput): PathHasResult {
    const result = this.get(path);
    if (result.kind === "value") return { kind: "yes" };
    if (result.kind === "missing") return { kind: "no" };
    return { kind: "unknown" };
  }

  rename(path: ObjectPathInput, newKey: string): ObjectRenameResult {
    assertPropertyKey(newKey);
    const pathText = stringifyObjectPath(path);
    const runtime = getCaptureRuntime<unknown>(this.input);
    if (runtime === undefined) return createPathFailure("unsupported", pathText);
    const root = this.resolveRoot(runtime);
    if (root.kind === "failure") return createPathFailure(root.failure, pathText);
    const result = resolveObjectPath(runtime.adapter, root.node, parseObjectPath(path));
    if (result.kind === "failure") return createPathFailure(result.failure, pathText);
    const segment = result.trace.segments.at(-1);
    if (segment === undefined) return createPathFailure("unsupported", pathText);
    const member = runtime.adapter
      .objectMembers(segment.object)
      .find((candidate) => candidate.node === segment.property);
    if (member?.kind !== "property") return createPathFailure("unsupported", pathText);
    const keySpan = runtime.adapter.span(member.key);
    const propertySpan = runtime.adapter.span(member.node);
    if (keySpan === undefined || propertySpan === undefined) {
      return createPathFailure("unsupported", pathText);
    }
    if (member.shorthand) {
      getCurrentEditSession().addCommand({
        kind: "source.replace",
        range: runtime.sourceIndex.toPatchRange(propertySpan),
        replacement: `${formatKeyLike(newKey, "")}: ${runtime.sourceIndex.text(
          runtime.sourceIndex.toPatchRange(keySpan),
        )}`,
      });
    } else {
      const range = runtime.sourceIndex.toPatchRange(keySpan);
      getCurrentEditSession().addCommand({
        kind: "source.replace",
        range,
        replacement: formatKeyLike(newKey, runtime.sourceIndex.text(range)),
      });
    }
    return successfulResult("ok", undefined);
  }

  entries(path?: ObjectPathInput): ObjectEntriesResult {
    const pathText = path === undefined ? "" : stringifyObjectPath(path);
    const runtime = getCaptureRuntime<unknown>(this.input);
    if (runtime === undefined) return createPathFailure("unsupported", pathText);
    const root = this.resolveRoot(runtime);
    if (root.kind === "failure") return createPathFailure(root.failure, pathText);
    let node = root.node;
    if (path !== undefined) {
      const result = resolveObjectPath(runtime.adapter, root.node, parseObjectPath(path));
      if (result.kind === "failure") return createPathFailure(result.failure, pathText);
      node = result.value;
    }
    if (!runtime.adapter.isObjectExpression(node)) {
      return createPathFailure("unsupported", pathText);
    }
    const entries: ObjectEntry[] = [];
    for (const member of runtime.adapter.objectMembers(node)) {
      if (member.kind === "spread") return createPathFailure("from-spread", pathText);
      const key = staticPropertyKey(runtime, member.key, member.computed);
      if (key === undefined) return createPathFailure("dynamic", pathText);
      entries.push({
        key,
        value: new ResolvedExpressionCapture(member.value, this.input.file, runtime),
        property: new ResolvedObjectPropertyCapture(member.node, this.input.file, runtime),
      });
    }
    return successfulResult("value", entries);
  }

  takeEntries(path: ObjectPathInput): ObjectEntriesResult {
    const entries = this.entries(path);
    if (entries.kind === "value") this.remove(path);
    return entries;
  }

  raw(): unknown {
    return this.input.raw();
  }

  private resolvePath(path: ObjectPathInput, take: boolean): PathTakeResult {
    const pathText = stringifyObjectPath(path);
    const pending = this.pendingCommand(pathText);
    if (pending?.kind === "object.set-property") {
      const expression = expressionForAssignable(pending.value as AssignableValue, this.input);
      if (take) {
        const commands = getCurrentEditSession().commands;
        const index = commands.lastIndexOf(pending);
        if (index >= 0) commands.splice(index, 1);
      }
      return createTakenValue({
        expression,
        origin: { kind: "direct-property" },
      });
    }
    if (this.isPendingRemoved(pathText)) {
      return createPathFailure("missing", pathText);
    }
    const runtime = getCaptureRuntime<unknown>(this.input);
    if (runtime === undefined) return createPathFailure("unsupported", pathText);
    const root = this.resolveRoot(runtime);
    if (root.kind === "failure") {
      return createPathFailure(root.failure, pathText);
    }

    const segments = parseObjectPath(path);
    if (this.policy?.maxDepth !== undefined && segments.length > this.policy.maxDepth) {
      return createPathFailure("unsupported", pathText);
    }

    const result = resolveObjectPath(runtime.adapter, root.node, segments);
    if (result.kind === "failure") {
      return createPathFailure(result.failure, pathText);
    }

    const expression = new ResolvedExpressionCapture(result.value, this.input.file, runtime);

    if (take) {
      getCurrentEditSession().addCommand({
        kind: "object.remove-property",
        path: pathText,
        target: this.input,
        trace: result.trace,
      });
    }

    return createTakenValue({
      expression,
      origin: root.origin ?? result.origin,
    });
  }

  private pendingCommand(path: string) {
    return [...getCurrentEditSession().commands]
      .reverse()
      .find(
        (command) =>
          (command.kind === "object.set-property" || command.kind === "object.remove-property") &&
          command.target === this.input &&
          command.path === path,
      );
  }

  private isPendingRemoved(path: string): boolean {
    const commands = getCurrentEditSession().commands;
    for (let index = commands.length - 1; index >= 0; index -= 1) {
      const command = commands[index];
      if (
        command !== undefined &&
        (command.kind === "object.set-property" || command.kind === "object.remove-property") &&
        command.target === this.input
      ) {
        if (command.path === path) return command.kind === "object.remove-property";
        if (command.kind === "object.remove-property" && path.startsWith(`${command.path}.`)) {
          return true;
        }
      }
    }
    return false;
  }

  private resolveRoot(
    runtime: RuntimeCaptureCarrier<unknown>[typeof captureRuntime],
  ):
    | { kind: "found"; node: unknown; origin?: PathOrigin }
    | { kind: "failure"; failure: PathFailureKind } {
    if (runtime.adapter.isObjectExpression(this.input.node)) {
      return { kind: "found", node: this.input.node };
    }
    if (this.policy?.followConst !== true || !runtime.adapter.isIdentifier(this.input.node)) {
      return { kind: "failure", failure: "unsupported" };
    }
    const name = runtime.adapter.identifierName(this.input.node);
    if (name === undefined || runtime.parentMap === undefined) {
      return { kind: "failure", failure: "unsupported" };
    }

    const declarators: unknown[] = [];
    const stack = [this.input.file.ast];
    while (stack.length > 0) {
      const node = stack.pop();
      if (node === undefined) continue;
      if (runtime.adapter.isVariableDeclarator?.(node) === true) {
        const id = runtime.adapter.variableDeclaratorId?.(node);
        if (
          id !== undefined &&
          runtime.adapter.isIdentifier(id) &&
          runtime.adapter.identifierName(id) === name
        ) {
          declarators.push(node);
        }
      }
      stack.push(...runtime.adapter.children(node));
    }
    if (declarators.length !== 1) {
      return { kind: "failure", failure: "unsupported" };
    }
    const declarator = declarators[0];
    if (declarator === undefined) {
      return { kind: "failure", failure: "unsupported" };
    }
    const declaration = runtime.parentMap.parentOf(declarator);
    if (
      declaration === undefined ||
      runtime.adapter.variableDeclarationKind?.(declaration) !== "const"
    ) {
      return { kind: "failure", failure: "unsupported" };
    }
    const initializer = runtime.adapter.variableDeclaratorInit?.(declarator);
    if (initializer === undefined || !runtime.adapter.isObjectExpression(initializer)) {
      return { kind: "failure", failure: "unsupported" };
    }
    if (this.policy.requireSingleConsumer !== false) {
      const declarationId = runtime.adapter.variableDeclaratorId?.(declarator);
      let references = 0;
      const nodes = [this.input.file.ast];
      while (nodes.length > 0) {
        const node = nodes.pop();
        if (node === undefined) continue;
        if (
          node !== declarationId &&
          runtime.adapter.isIdentifier(node) &&
          runtime.adapter.identifierName(node) === name
        ) {
          references += 1;
        }
        nodes.push(...runtime.adapter.children(node));
      }
      if (references !== 1) {
        return { kind: "failure", failure: "multiple-consumers" };
      }
    }
    return {
      kind: "found",
      node: initializer,
      origin: { kind: "const-object" },
    };
  }

  private resolveDeepestSetTarget(
    runtime: RuntimeCaptureCarrier<unknown>[typeof captureRuntime],
    root: unknown,
    segments: readonly string[],
  ): { object: unknown; propertyPath: readonly string[] } | undefined {
    let object = root;
    let depth = 0;

    while (depth < segments.length - 1) {
      const prefix = segments.slice(0, depth + 1);
      const result = resolveObjectPath(runtime.adapter, root, prefix);
      if (result.kind === "failure") {
        return result.failure === "missing"
          ? { object, propertyPath: segments.slice(depth) }
          : undefined;
      }
      if (!runtime.adapter.isObjectExpression(result.value)) return undefined;
      object = result.value;
      depth += 1;
    }

    return { object, propertyPath: segments.slice(depth) };
  }
}

class ResolvedExpressionCapture implements ExpressionCapture, RuntimeCaptureCarrier<unknown> {
  readonly objectLikeBrand = true as const;
  readonly [captureRuntime]: RuntimeCaptureCarrier<unknown>[typeof captureRuntime];

  constructor(
    readonly node: unknown,
    readonly file: SourceFile<unknown>,
    runtime: RuntimeCaptureCarrier<unknown>[typeof captureRuntime],
  ) {
    this[captureRuntime] = runtime;
  }

  raw(): unknown {
    return this.node;
  }

  kind(): string {
    return this[captureRuntime].adapter.kind(this.node);
  }

  language(): string {
    return /\.(?:mts|cts|ts|tsx)$/.test(this.file.path) ? "typescript" : "javascript";
  }

  expression(): unknown {
    return this.node;
  }

  span(): Span | undefined {
    return this[captureRuntime].adapter.span(this.node);
  }

  text(): string {
    const span = this.span();
    if (span === undefined) return "";
    try {
      return this[captureRuntime].sourceIndex.text(
        this[captureRuntime].sourceIndex.toPatchRange(span),
      );
    } catch {
      return "";
    }
  }

  parent(): NodeCapture | undefined {
    const parent = this[captureRuntime].parentMap?.parentOf(this.node);
    return parent === undefined
      ? undefined
      : new ResolvedExpressionCapture(parent, this.file, this[captureRuntime]);
  }

  ancestors(): NodeCapture[] {
    const result: NodeCapture[] = [];
    let current = this.parent();
    while (current !== undefined) {
      result.push(current);
      current = current.parent();
    }
    return result;
  }

  children(): NodeCapture[] {
    const runtime = this[captureRuntime];
    const children = runtime.parentMap?.childrenOf(this.node) ?? [
      ...runtime.adapter.children(this.node),
    ];
    return children.map((node) => new ResolvedExpressionCapture(node, this.file, runtime));
  }

  is(kind: string): boolean {
    return this.kind() === kind;
  }

  as<T extends NodeCapture>(kind: string): T | undefined {
    return this.is(kind) ? (this as unknown as T) : undefined;
  }

  replaceWith(value: NodeInput): void {
    getCurrentEditSession().addCommand({
      kind: "node.replace",
      target: this,
      value,
    });
  }

  remove(): void {
    getCurrentEditSession().addCommand({
      kind: "node.remove",
      target: this,
    });
  }

  before(value: NodeInput): void {
    getCurrentEditSession().addCommand({
      kind: "node.insert-before",
      target: this,
      value,
    });
  }

  after(value: NodeInput): void {
    getCurrentEditSession().addCommand({
      kind: "node.insert-after",
      target: this,
      value,
    });
  }

  structurallyEquals(other: ExpressionCapture): boolean {
    const ownSpan = this.span();
    const otherSpan = other.span();
    if (ownSpan === undefined || otherSpan === undefined) {
      return this.raw() === other.raw();
    }
    const ownRange = this[captureRuntime].sourceIndex.toPatchRange(ownSpan);
    const otherRuntime = getCaptureRuntime<unknown>(other);
    if (otherRuntime === undefined) return false;
    const otherRange = otherRuntime.sourceIndex.toPatchRange(otherSpan);
    return (
      this[captureRuntime].sourceIndex.text(ownRange) === otherRuntime.sourceIndex.text(otherRange)
    );
  }
}

class PendingExpressionCapture implements ExpressionCapture {
  readonly node = undefined;
  readonly nodeInputBrand = "template" as const;

  constructor(
    readonly file: SourceFile,
    readonly source: string,
  ) {}

  raw(): undefined {
    return undefined;
  }
  kind(): string {
    return "PendingExpression";
  }
  language(): string {
    return /\.(?:mts|cts|ts|tsx)$/.test(this.file.path) ? "typescript" : "javascript";
  }
  expression(): undefined {
    return undefined;
  }
  span(): undefined {
    return undefined;
  }
  text(): string {
    return this.source;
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
    return kind === "PendingExpression";
  }
  as<T extends NodeCapture>(kind: string): T | undefined {
    return this.is(kind) ? (this as unknown as T) : undefined;
  }
  replaceWith(): void {
    throw new TypeError("A pending expression cannot be edited directly.");
  }
  remove(): void {
    throw new TypeError("A pending expression cannot be edited directly.");
  }
  before(): void {
    throw new TypeError("A pending expression cannot be edited directly.");
  }
  after(): void {
    throw new TypeError("A pending expression cannot be edited directly.");
  }
  structurallyEquals(other: ExpressionCapture): boolean {
    return this.text() === other.text();
  }
}

class ResolvedObjectPropertyCapture
  extends ResolvedExpressionCapture
  implements ObjectPropertyCapture
{
  readonly objectPropertyBrand = true as const;

  key(): string | undefined {
    const runtime = this[captureRuntime];
    const key = runtime.adapter.propertyKey(this.node);
    return key === undefined
      ? undefined
      : staticPropertyKey(runtime, key, runtime.adapter.propertyComputed(this.node));
  }

  value(): ExpressionCapture {
    const runtime = this[captureRuntime];
    const value = runtime.adapter.propertyValue(this.node);
    if (value === undefined) throw new TypeError("The node is not an object property.");
    return new ResolvedExpressionCapture(value, this.file, runtime);
  }

  rename(newKey: string): PropertyEditResult {
    const parent = this.parentObject();
    const key = this.key();
    if (key === undefined) return reviewProperty("Computed object property keys are not safe.");
    const result = object(parent).rename([key], newKey);
    if (result.kind !== "ok") result.review();
    return propertyResult();
  }

  setValue(value: NodeInput): PropertyEditResult {
    if (this.key() === undefined)
      return reviewProperty("Computed object property keys are not safe.");
    this.value().replaceWith(value);
    return propertyResult();
  }

  override remove(): PropertyEditResult {
    const key = this.key();
    if (key === undefined) return reviewProperty("Computed object property keys are not safe.");
    const result = object(this.parentObject()).remove([key]);
    if (result.kind !== "ok") {
      return reviewProperty("Object property could not be removed safely.");
    }
    return propertyResult();
  }

  parentObject(): ObjectLikeCapture {
    const runtime = this[captureRuntime];
    const parent = runtime.parentMap?.parentOf(this.node);
    if (parent === undefined || !runtime.adapter.isObjectExpression(parent)) {
      throw new TypeError("Object property has no parent object.");
    }
    return new ResolvedExpressionCapture(parent, this.file, runtime);
  }

  staticPath(): StaticPathResult {
    const runtime = this[captureRuntime];
    const segments: string[] = [];
    let property = this.node;

    while (true) {
      if (!runtime.adapter.isProperty(property) || runtime.adapter.propertyComputed(property)) {
        return { kind: "unknown" };
      }
      const keyNode = runtime.adapter.propertyKey(property);
      const key =
        keyNode === undefined
          ? undefined
          : staticPropertyKey(runtime, keyNode, runtime.adapter.propertyComputed(property));
      if (key === undefined) return { kind: "unknown" };
      const parent = runtime.parentMap?.parentOf(property);
      if (parent === undefined || !runtime.adapter.isObjectExpression(parent)) {
        return { kind: "unknown" };
      }
      const members = runtime.adapter.objectMembers(parent);
      if (members.some((member) => member.kind === "spread")) return { kind: "unknown" };
      if (
        members.filter(
          (member) =>
            member.kind === "property" &&
            staticPropertyKey(runtime, member.key, member.computed) === key,
        ).length > 1
      ) {
        return { kind: "ambiguous" };
      }
      segments.unshift(key);
      const container = runtime.parentMap?.parentOf(parent);
      if (
        container === undefined ||
        !runtime.adapter.isProperty(container) ||
        runtime.adapter.propertyValue(container) !== parent
      ) {
        return { kind: "value", value: segments.join(".") };
      }
      property = container;
    }
  }
}

function targetExistsResult(path: ObjectPathInput): PathSetResult {
  return {
    kind: "target-exists",
    review(message): never {
      throw new ReviewEditSignal(
        diagnostic(
          "path.target-exists",
          message ?? `Object path "${stringifyObjectPath(path)}" already exists.`,
        ),
      );
    },
  };
}

function unsupportedSetResult(path: ObjectPathInput): PathSetResult {
  return {
    kind: "unsupported",
    review(message): never {
      throw new ReviewEditSignal(
        diagnostic(
          "path.unsupported",
          message ?? `Object path "${stringifyObjectPath(path)}" cannot be set safely.`,
        ),
      );
    },
  };
}

function diagnostic(code: Diagnostic["code"], message: string): Diagnostic {
  return {
    code,
    severity: "review",
    message,
    confidence: "needs-review",
  };
}

function successfulResult<T, Kind extends string>(kind: Kind, value: T): ValueResult<T, Kind> {
  return {
    kind,
    valueOrSkip: () => value,
    valueOrReview: () => value,
    valueOrFail: () => value,
  };
}

function propertyResult(): PropertyEditResult {
  return {
    kind: "ok",
    valueOrSkip() {},
    valueOrReview() {},
    valueOrFail() {},
  };
}

function reviewProperty(message: string): never {
  throw new ReviewEditSignal(diagnostic("object.unsupported-property", message));
}

function assertPropertyKey(value: string): void {
  if (value.length === 0) throw new TypeError("Object property keys cannot be empty.");
}

function formatKeyLike(key: string, original: string): string {
  if (original.startsWith("'")) return `'${key.replaceAll("\\", "\\\\").replaceAll("'", "\\'")}'`;
  if (original.startsWith('"')) return JSON.stringify(key);
  return /^[$_\p{ID_Start}][$_\u200C\u200D\p{ID_Continue}]*$/u.test(key)
    ? key
    : JSON.stringify(key);
}

function staticPropertyKey(
  runtime: RuntimeCaptureCarrier<unknown>[typeof captureRuntime],
  keyNode: unknown,
  computed: boolean,
): string | undefined {
  if (runtime.adapter.isIdentifier(keyNode) && !computed) {
    return runtime.adapter.identifierName(keyNode);
  }
  return runtime.adapter.stringLiteralValue(keyNode);
}

function expressionForAssignable(
  value: AssignableValue,
  fallback: ObjectLikeCapture | ExpressionCapture | NodeCapture,
): ExpressionCapture {
  if (
    typeof value === "object" &&
    value !== null &&
    "kind" in value &&
    value.kind === "value" &&
    "value" in value
  ) {
    return (value as TakenValue).value();
  }
  if (typeof value === "object" && value !== null && "expression" in value) {
    return value as ExpressionCapture;
  }
  if (
    typeof value === "object" &&
    value !== null &&
    "nodeInputBrand" in value &&
    value.nodeInputBrand === "template"
  ) {
    return new PendingExpressionCapture(fallback.file, value.source);
  }
  const source =
    value === null ? "null" : typeof value === "string" ? JSON.stringify(value) : String(value);
  return new PendingExpressionCapture(fallback.file, source);
}

export function object(
  input: ObjectLikeCapture | ExpressionCapture | NodeCapture,
  policy?: ObjectPolicyInput,
): ObjectEditor {
  return new ObjectEditorImpl(input, policy);
}
