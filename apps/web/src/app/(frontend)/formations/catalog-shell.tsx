import type { BreadcrumbLink } from "@upwilling/design-system/react";

import { CATALOG_PATH } from "../../../modules/catalog";

/** The frame of every catalogue page (Task 6.1). */
export { BreadcrumbLayout as CatalogShell } from "../../../modules/content/server";

export const CATALOG_PARENT: BreadcrumbLink = { label: "Formations", href: CATALOG_PATH };
