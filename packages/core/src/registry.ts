import type { Diagnostic, Pattern } from "@comorph/types";
import type { GuardResult, NodeSelector } from "./query.js";

export interface RegisteredTransform {
  readonly pattern?: Pattern;
  readonly selector?: NodeSelector;
  readonly policy?: unknown;
  readonly predicates: readonly ((context: any) => boolean | GuardResult)[];
  readonly transform: (context: any) => void;
  readonly acceptsPath: (path: string) => boolean;
}

export class TransformRegistry {
  readonly transforms: RegisteredTransform[] = [];
  readonly diagnostics: Diagnostic[] = [];

  addTransform(transform: RegisteredTransform): void {
    this.transforms.push(transform);
  }

  addDiagnostic(diagnostic: Diagnostic): void {
    this.diagnostics.push(diagnostic);
  }
}
