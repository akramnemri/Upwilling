// More would be a page nobody reads to the end, and a payload the preview redraws at every save.
const MAX_BLOCKS = 30;

/** Ids the page frame already uses (components/SiteLayout.tsx, components/PageContent.tsx). */
const RESERVED_ANCHORS = new Set(["contenu", "titre-page"]);

/**
 * Rules over the whole list of blocks, checked when the page is published. Returns the message for the editor, or
 * null. The page needs exactly one main title: the hero's when it opens the page, the page's own title otherwise.
 */
export function layoutProblem(value: unknown): string | null {
  const blocks = Array.isArray(value) ? (value as { blockType?: unknown; anchor?: unknown }[]) : [];
  if (blocks.length > MAX_BLOCKS) {
    return `${MAX_BLOCKS} blocs au maximum par page.`;
  }
  if (blocks.some((block, index) => block.blockType === "hero" && index > 0)) {
    return "Le bandeau d'ouverture doit être le premier bloc de la page, et il ne peut y en avoir qu'un.";
  }
  const anchors = blocks
    .map((block) => block.anchor)
    .filter((anchor): anchor is string => typeof anchor === "string" && anchor !== "");
  const problem = anchors.find(
    (anchor, index) => RESERVED_ANCHORS.has(anchor) || anchors.indexOf(anchor) !== index,
  );
  return problem === undefined
    ? null
    : `L'ancre « ${problem} » est déjà utilisée sur cette page. Choisissez un autre mot.`;
}
