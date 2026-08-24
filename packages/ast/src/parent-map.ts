import type { AstAdapter } from "./adapter.js";

export interface ParentMap<RawNode> {
  parentOf(node: RawNode): RawNode | undefined;
  childrenOf(node: RawNode): readonly RawNode[];
}

export function createParentMap<RawNode>(
  root: RawNode,
  adapter: AstAdapter<RawNode>,
): ParentMap<RawNode> {
  const parents = new Map<RawNode, RawNode>();
  const children = new Map<RawNode, RawNode[]>();
  const visited = new Set<RawNode>();
  const stack = [root];

  while (stack.length > 0) {
    const node = stack.pop();
    if (node === undefined || visited.has(node)) continue;
    visited.add(node);

    const directChildren = [...adapter.children(node)];
    children.set(node, directChildren);
    for (let index = directChildren.length - 1; index >= 0; index -= 1) {
      const child = directChildren[index];
      if (child === undefined) continue;
      if (!parents.has(child)) parents.set(child, node);
      stack.push(child);
    }
  }

  return {
    parentOf(node) {
      return parents.get(node);
    },
    childrenOf(node) {
      return children.get(node) ?? [];
    },
  };
}
