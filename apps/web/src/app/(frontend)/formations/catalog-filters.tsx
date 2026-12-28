import { Button, ButtonLink, Field, Select } from "@upwilling/design-system/react";

import {
  CATALOG_PATH,
  catalogHref,
  FORMATS,
  hasFilters,
  LEVELS,
  THEMES,
  type CatalogFilters,
  type Choice,
} from "../../../modules/catalog";

/**
 * The catalogue's filters: a plain GET form, so it works without JavaScript and every result has its own address.
 * Submitting goes back to the first page, since the form does not send `page`.
 */
export function CatalogFiltersForm({ filters }: Readonly<{ filters: CatalogFilters }>) {
  return (
    <form
      // A new key per combination: after « Effacer les filtres » (client navigation), the lists show the new state.
      key={catalogHref(filters)}
      action={CATALOG_PATH}
      method="get"
      role="search"
      aria-label="Filtrer les formations"
      className="grid items-end gap-gap-md md:grid-cols-2 lg:grid-cols-4"
    >
      <FilterSelect
        label="Thème"
        name="theme"
        all="Tous les thèmes"
        choices={THEMES}
        selected={filters.theme}
      />
      <FilterSelect
        label="Niveau"
        name="niveau"
        all="Tous les niveaux"
        choices={LEVELS}
        selected={filters.level}
      />
      <FilterSelect
        label="Format"
        name="format"
        all="Tous les formats"
        choices={FORMATS}
        selected={filters.format}
      />
      <div className="flex flex-wrap gap-3">
        <Button type="submit">Filtrer</Button>
        {hasFilters(filters) && (
          <ButtonLink href={CATALOG_PATH} variant="ghost">
            Effacer les filtres
          </ButtonLink>
        )}
      </div>
    </form>
  );
}

function FilterSelect({
  label,
  name,
  all,
  choices,
  selected,
}: Readonly<{
  label: string;
  name: string;
  all: string;
  choices: readonly Choice[];
  selected: string | null;
}>) {
  const current = choices.find((choice) => choice.value === selected);
  return (
    <Field label={label} id={`filtre-${name}`}>
      {(control) => (
        <Select name={name} defaultValue={current?.urlValue ?? ""} {...control}>
          <option value="">{all}</option>
          {choices.map((choice) => (
            <option key={choice.value} value={choice.urlValue}>
              {choice.label}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}
