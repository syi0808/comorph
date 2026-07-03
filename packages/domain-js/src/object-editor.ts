import { captureRuntime, getCaptureRuntime, type RuntimeCaptureCarrier } from "@comorph/ast";
import { getCurrentEditSession, ReviewEditSignal } from "@comorph/edit";
import type {
  Diagnostic,
  ExpressionCapture,
  NodeCapture,
  NodeInput,
  ObjectLikeCapture,
  SourceFile,
  Span,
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
} from "./object-result.js";
import { resolveObjectPath } from "./object-resolver.js";

export type AssignableValue =
  | TakenValue
  | ExpressionCapture
  | NodeCapture
  | string
  | number
  | boolean
  | null;

export interface ObjectSetOptions {
  overwrite?: boolean;
  insert?: "preserve-order" | "first" | "last";
}

export type PathSetResult =
  | { kind: "ok" }
  | { kind: "target-exists"; review(message?: string): never }
  | { kind: "unsupported"; review(message?: string): never };

export type PathRemoveResult = { kind: "ok" } | { kind: "missing" } | { kind: "unsupported" };

export type PathHasResult = { kind: "yes" } | { kind: "no" } | { kind: "unknown" };

export interface ObjectEditor {
  get(path: ObjectPathInput): PathTakeResult;
  take(path: ObjectPathInput): PathTakeResult;
  set(path: ObjectPathInput, value: AssignableValue, options?: ObjectSetOptions): void;
  trySet(path: ObjectPathInput, value: AssignableValue, options?: ObjectSetOptions): PathSetResult;
  remove(path: ObjectPathInput): PathRemoveResult;
  move(from: ObjectPathInput, to: ObjectPathInput): PathTakeResult;
  movePaths(paths: Readonly<Record<string, ObjectPathInput>>): void;
  has(path: ObjectPathInput): PathHasResult;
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
    const existing = resolveObjectPath(runtime.adapter, root.node, segments);
    if (existing.kind === "found" && options.overwrite !== true) {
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
    if (segments.length > 1) {
      const parent = resolveObjectPath(runtime.adapter, root.node, segments.slice(0, -1));
      if (parent.kind !== "found" || !runtime.adapter.isObjectExpression(parent.value)) {
        return unsupportedSetResult(path);
      }
      targetObject = parent.value;
    }

    getCurrentEditSession().addCommand({
      kind: "object.set-property",
      path: stringifyObjectPath(path),
      value,
      target: this.input,
      insert: options.insert ?? "preserve-order",
      targetObject,
      ...(existing.kind === "found" ? { existingTrace: existing.trace } : {}),
    });
    return { kind: "ok" };
  }

  remove(path: ObjectPathInput): PathRemoveResult {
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
      path: stringifyObjectPath(path),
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

  raw(): unknown {
    return this.input.raw();
  }

  private resolvePath(path: ObjectPathInput, take: boolean): PathTakeResult {
    const pathText = stringifyObjectPath(path);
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

export function object(
  input: ObjectLikeCapture | ExpressionCapture | NodeCapture,
  policy?: ObjectPolicyInput,
): ObjectEditor {
  return new ObjectEditorImpl(input, policy);
}
