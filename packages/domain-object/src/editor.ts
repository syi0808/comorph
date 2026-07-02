import {
  captureRuntime,
  getCaptureRuntime,
  type RuntimeCaptureCarrier
} from "@comorph/ast";
import {
  getCurrentEditSession,
  ReviewEditSignal
} from "@comorph/edit";
import type {
  Diagnostic,
  ExpressionCapture,
  NodeCapture,
  ObjectLikeCapture,
  SourceFile,
  Span
} from "@comorph/types";
import type { ObjectPathInput } from "./path.js";
import { parseObjectPath, stringifyObjectPath } from "./path.js";
import type { ObjectPolicyInput } from "./policy.js";
import {
  createPathFailure,
  createTakenValue,
  type PathTakeResult,
  type TakenValue
} from "./result.js";
import { resolveObjectPath } from "./resolver.js";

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

export type PathRemoveResult =
  | { kind: "ok" }
  | { kind: "missing" }
  | { kind: "unsupported" };

export type PathHasResult =
  | { kind: "yes" }
  | { kind: "no" }
  | { kind: "unknown" };

export interface ObjectEditor {
  get(path: ObjectPathInput): PathTakeResult;
  take(path: ObjectPathInput): PathTakeResult;
  set(
    path: ObjectPathInput,
    value: AssignableValue,
    options?: ObjectSetOptions,
  ): void;
  trySet(
    path: ObjectPathInput,
    value: AssignableValue,
    options?: ObjectSetOptions,
  ): PathSetResult;
  remove(path: ObjectPathInput): PathRemoveResult;
  has(path: ObjectPathInput): PathHasResult;
  raw(): unknown;
}

export class ObjectEditorImpl implements ObjectEditor {
  constructor(
    private readonly input:
      | ObjectLikeCapture
      | ExpressionCapture
      | NodeCapture,
    private readonly policy?: ObjectPolicyInput,
  ) {}

  get(path: ObjectPathInput): PathTakeResult {
    return this.resolvePath(path, false);
  }

  take(path: ObjectPathInput): PathTakeResult {
    return this.resolvePath(path, true);
  }

  set(
    path: ObjectPathInput,
    value: AssignableValue,
    options?: ObjectSetOptions,
  ): void {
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

    const segments = parseObjectPath(path);
    const existing = resolveObjectPath(runtime.adapter, this.input.node, segments);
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

    let targetObject: unknown = this.input.node;
    if (segments.length > 1) {
      const parent = resolveObjectPath(
        runtime.adapter,
        this.input.node,
        segments.slice(0, -1),
      );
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
      ...(existing.kind === "found" ? { existingTrace: existing.trace } : {})
    });
    return { kind: "ok" };
  }

  remove(path: ObjectPathInput): PathRemoveResult {
    const runtime = getCaptureRuntime<unknown>(this.input);
    if (runtime === undefined) return { kind: "unsupported" };
    const result = resolveObjectPath(
      runtime.adapter,
      this.input.node,
      parseObjectPath(path),
    );
    if (result.kind === "failure") {
      return result.failure === "missing"
        ? { kind: "missing" }
        : { kind: "unsupported" };
    }
    getCurrentEditSession().addCommand({
      kind: "object.remove-property",
      path: stringifyObjectPath(path),
      target: this.input,
      trace: result.trace
    });
    return { kind: "ok" };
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

    const segments = parseObjectPath(path);
    if (
      this.policy?.maxDepth !== undefined &&
      segments.length > this.policy.maxDepth
    ) {
      return createPathFailure("unsupported", pathText);
    }

    const result = resolveObjectPath(runtime.adapter, this.input.node, segments);
    if (result.kind === "failure") {
      return createPathFailure(result.failure, pathText);
    }

    const expression = new ResolvedExpressionCapture(
      result.value,
      this.input.file,
      runtime,
    );

    if (take) {
      getCurrentEditSession().addCommand({
        kind: "object.remove-property",
        path: pathText,
        target: this.input,
        trace: result.trace
      });
    }

    return createTakenValue({ expression, origin: result.origin });
  }
}

class ResolvedExpressionCapture
  implements ExpressionCapture, RuntimeCaptureCarrier<unknown>
{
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

  expression(): unknown {
    return this.node;
  }

  span(): Span | undefined {
    return this[captureRuntime].adapter.span(this.node);
  }

  replaceWith(value: unknown): void {
    getCurrentEditSession().addCommand({
      kind: "node.replace",
      target: this,
      value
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
      this[captureRuntime].sourceIndex.text(ownRange) ===
      otherRuntime.sourceIndex.text(otherRange)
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
    }
  };
}

function unsupportedSetResult(path: ObjectPathInput): PathSetResult {
  return {
    kind: "unsupported",
    review(message): never {
      throw new ReviewEditSignal(
        diagnostic(
          "path.unsupported",
          message ??
            `Object path "${stringifyObjectPath(path)}" cannot be set safely.`,
        ),
      );
    }
  };
}

function diagnostic(
  code: Diagnostic["code"],
  message: string,
): Diagnostic {
  return {
    code,
    severity: "review",
    message,
    confidence: "needs-review"
  };
}

export function object(
  input: ObjectLikeCapture | ExpressionCapture | NodeCapture,
  policy?: ObjectPolicyInput,
): ObjectEditor {
  return new ObjectEditorImpl(input, policy);
}
