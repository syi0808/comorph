import {
  EditSession,
  getCurrentEditSession,
  withEditSession
} from "@comorph/edit";
import { describe, expect, it } from "vitest";

describe("EditSession", () => {
  it("buffers and commits commands", () => {
    const session = new EditSession();
    withEditSession(session, () => {
      getCurrentEditSession().addCommand({
        kind: "object.remove-property",
        path: "old",
        target: {}
      });
    });
    expect(session.commit()).toHaveLength(1);
  });

  it("restores a nested session", () => {
    const outer = new EditSession();
    const inner = new EditSession();
    withEditSession(outer, () => {
      withEditSession(inner, () => {
        expect(getCurrentEditSession()).toBe(inner);
      });
      expect(getCurrentEditSession()).toBe(outer);
    });
  });

  it("rolls back all buffered commands", () => {
    const session = new EditSession();
    session.addCommand({
      kind: "object.remove-property",
      path: "old",
      target: {}
    });
    session.rollback();
    expect(session.commit()).toEqual([]);
  });

  it("rejects command access outside an edit callback", () => {
    expect(() => getCurrentEditSession()).toThrow(/No active/);
  });
});
