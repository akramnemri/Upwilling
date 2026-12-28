/**
 * The icons an editor may pick for a block's items, with their French names. The drawings are in
 * components/block-icons.ts: this file is read by the Payload configuration, which must not load React components.
 */
export const BLOCK_ICON_LABELS = {
  award: "Récompense",
  book: "Livre",
  calendar: "Calendrier",
  check: "Validation",
  clock: "Horloge",
  compass: "Boussole",
  cpu: "Processeur",
  flask: "Expérience",
  git: "Branche Git",
  graduation: "Diplôme",
  handshake: "Poignée de main",
  heart: "Main et cœur",
  help: "Aide",
  lightbulb: "Idée",
  mapPin: "Lieu",
  message: "Question",
  puzzle: "Puzzle",
  target: "Objectif",
  terminal: "Terminal",
  users: "Groupe",
} as const;

export type BlockIconName = keyof typeof BLOCK_ICON_LABELS;

export const BLOCK_ICON_NAMES = Object.keys(BLOCK_ICON_LABELS) as readonly BlockIconName[];
