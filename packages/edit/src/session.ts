import type { Diagnostic } from "@comorph/types";
import type { EditCommand } from "./command.js";

let currentSession: EditSession | undefined;

export function getCurrentEditSession(): EditSession {
  if (!currentSession) {
    throw new Error("No active comorph edit session.");
  }
  return currentSession;
}

export function withEditSession<T>(session: EditSession, callback: () => T): T {
  const previous = currentSession;
  currentSession = session;
  try {
    return callback();
  } finally {
    currentSession = previous;
  }
}

export class EditSession {
  readonly commands: EditCommand[] = [];
  readonly diagnostics: Diagnostic[] = [];

  constructor(readonly context?: unknown) {}

  addCommand(command: EditCommand): void {
    this.commands.push(command);
  }

  addDiagnostic(diagnostic: Diagnostic): void {
    this.diagnostics.push(diagnostic);
  }

  rollback(): void {
    this.commands.length = 0;
  }

  commit(): readonly EditCommand[] {
    return [...this.commands];
  }
}
