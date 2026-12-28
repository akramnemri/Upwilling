import { CatalogueGrid, type CatalogueItem } from "@upwilling/design-system/react";

import {
  CATALOG_PATH,
  FORMATS,
  formatDuration,
  formatPrice,
  labelOf,
  LEVELS,
  THEMES,
} from "../../../modules/catalog";
import type { TrainingCard } from "../../../modules/catalog/server";

function toItem(training: TrainingCard): CatalogueItem {
  return {
    title: training.title,
    href: `${CATALOG_PATH}/${training.slug}`,
    summary: training.summary,
    badge: labelOf(LEVELS, training.level),
    chips: [labelOf(THEMES, training.theme)],
    facts: [labelOf(FORMATS, training.format), formatDuration(training.durationHours)],
    price: formatPrice(training.price),
  };
}

/** Training cards with a title (h2), on the catalogue and on a trainer's page. */
export function TrainingGrid({
  title,
  lead,
  trainings,
}: Readonly<{ title: string; lead?: string; trainings: readonly TrainingCard[] }>) {
  return (
    <CatalogueGrid
      title={title}
      {...(lead === undefined ? {} : { lead })}
      // One category: the design system shows the grid without tabs.
      tabsLabel="Formations"
      categories={[{ value: "formations", label: "Formations", items: trainings.map(toItem) }]}
    />
  );
}
