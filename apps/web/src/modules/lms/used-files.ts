type Relation = number | { id: number } | null | undefined;

/** Files used by the blocks of a rich text, at any depth; also of a text read in every language at once. */
export function usedFileIds(node: unknown, found = new Set<number>()): Set<number> {
  if (Array.isArray(node)) {
    node.forEach((child) => usedFileIds(child, found));
  } else if (typeof node === "object" && node !== null) {
    const { blockType, file } = node as { blockType?: unknown; file?: Relation };
    const id = typeof file === "object" ? file?.id : file;
    if ((blockType === "figure" || blockType === "resource") && id !== undefined) {
      found.add(id);
    }
    Object.values(node).forEach((child) => usedFileIds(child, found));
  }
  return found;
}
