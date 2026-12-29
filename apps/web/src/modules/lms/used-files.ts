type Relation = number | { id: number } | null | undefined;

type FileBlock = { kind: "figure" | "resource"; file: number; label: string };

/** Blocks of a rich text that use a file, in order, at any depth; also of a text read in every language at once. */
export function fileBlocks(node: unknown, found: FileBlock[] = []): FileBlock[] {
  if (Array.isArray(node)) {
    node.forEach((child) => fileBlocks(child, found));
  } else if (typeof node === "object" && node !== null) {
    const { blockType, file, label } = node as {
      blockType?: unknown;
      file?: Relation;
      label?: unknown;
    };
    const id = typeof file === "object" ? file?.id : file;
    if ((blockType === "figure" || blockType === "resource") && id !== undefined) {
      found.push({ kind: blockType, file: id, label: typeof label === "string" ? label : "" });
    }
    Object.values(node).forEach((child) => fileBlocks(child, found));
  }
  return found;
}

export const usedFileIds = (node: unknown): Set<number> =>
  new Set(fileBlocks(node).map(({ file }) => file));
