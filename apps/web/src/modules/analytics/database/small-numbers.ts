import { roundViews, SMALLEST_SHOWN } from "../report";

/**
 * How a number becomes safe to copy (Task 9.2, ADR-044), as pure functions: nothing exact about people leaves them. Free of Payload
 * and Next.js imports.
 */

/** Where the lines too small to be named are added up. */
export const OTHERS = "autres";

/** Tens only; null below ten, zero included: « nobody » also says something about each person. */
export const roundCount = roundViews;

const add = <Key extends string>(
  sums: Record<Key, number>,
  values: Readonly<Record<Key, number>>,
): void => {
  for (const key of Object.keys(values) as Key[]) {
    sums[key] += values[key];
  }
};

type Line<Key extends string> = {
  readonly month: string;
  /** Null for what has no public name: it always goes with the others. */
  readonly name: string | null;
  readonly values: Readonly<Record<Key, number>>;
};

function groupBy<Item>(items: readonly Item[], keyOf: (item: Item) => string): Item[][] {
  const groups = new Map<string, Item[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group === undefined) {
      groups.set(key, [item]);
    } else {
      group.push(item);
    }
  }
  return [...groups.values()];
}

function sumOf<Key extends string>(lines: readonly Line<Key>[]): Record<Key, number> {
  const [first, ...rest] = lines;
  if (first === undefined) {
    throw new Error("nothing to add up");
  }
  const sums: Record<Key, number> = { ...first.values };
  for (const { values } of rest) {
    add(sums, values);
  }
  return sums;
}

/** Splits a month into its lines big enough to be named, and all the others together. */
function nameLargeGroups<Key extends string, Item extends Line<Key>>(
  month: readonly Item[],
  isLarge: (group: readonly Item[]) => boolean,
): { name: string; lines: readonly Item[] }[] {
  const named: { name: string; lines: readonly Item[] }[] = [];
  const others: Item[] = [];
  for (const group of groupBy(month, ({ name }) => JSON.stringify(name))) {
    const name = group[0]?.name ?? null;
    if (name !== null && name !== OTHERS && isLarge(group)) {
      named.push({ name, lines: group });
    } else {
      others.push(...group);
    }
  }
  named.sort((a, b) => a.name.localeCompare(b.name, "fr"));
  return others.length === 0 ? named : [...named, { name: OTHERS, lines: others }];
}

const inOrder = <Item extends { month: string }>(lines: readonly Item[]): Item[] =>
  [...lines].sort((a, b) => a.month.localeCompare(b.month));

/** Numbers of actions: a line keeps its name when one of them reaches ten. */
export function publishCounts<Key extends string>(
  lines: readonly Line<Key>[],
): { month: string; name: string; values: Record<Key, number | null> }[] {
  return groupBy(inOrder(lines), ({ month }) => month).flatMap((month) =>
    nameLargeGroups<Key, Line<Key>>(month, (group) =>
      Object.values<number>(sumOf(group)).some((value) => value >= SMALLEST_SHOWN),
    ).map(({ name, lines: group }) => ({
      month: group[0]?.month ?? "",
      name,
      values: roundAll(sumOf(group)),
    })),
  );
}

export const roundAll = <Key extends string>(
  values: Readonly<Record<Key, number>>,
): Record<Key, number | null> =>
  Object.fromEntries(
    Object.entries<number>(values).map(([key, value]) => [key, roundCount(value)]),
  ) as Record<Key, number | null>;

/**
 * What one payer did in a month, for one training. `payer` is a number that means nothing outside the query it comes from; null for
 * those whose account or address was erased, together: they may be one person, or somebody counted already.
 */
export type PayerLine<Key extends string> = Line<Key | "cents"> & { readonly payer: number | null };

/**
 * Money: a line keeps its name from ten different payers, since ten orders may all come from one company. A number is left out when
 * one payer makes more than half of it: it would mostly be about them.
 */
export function publishPayments<Key extends string>(
  lines: readonly PayerLine<Key>[],
): { month: string; name: string; euros: number | null; values: Record<Key, number | null> }[] {
  type Item = PayerLine<Key>;
  const payersOf = (group: readonly Item[]) => groupBy(group, ({ payer }) => String(payer));
  // Nobody knows how many the erased ones are: they never help to reach ten.
  const hasEnoughPayers = (group: readonly Item[]) =>
    payersOf(group.filter(({ payer }) => payer !== null)).length >= SMALLEST_SHOWN;
  return groupBy(inOrder(lines), ({ month }) => month).flatMap((month) =>
    nameLargeGroups<Key | "cents", Item>(month, hasEnoughPayers).map(({ name, lines: group }) => {
      const payers = payersOf(group).map((own) => sumOf<Key | "cents">(own));
      const total = sumOf<Key | "cents">(group);
      const isSafe = (key: Key | "cents") =>
        hasEnoughPayers(group) && payers.every((own) => own[key] * 2 <= total[key]);
      const counts = (Object.keys(total) as (Key | "cents")[]).filter(
        (key): key is Key => key !== "cents",
      );
      return {
        month: group[0]?.month ?? "",
        name,
        euros: isSafe("cents") ? Math.round(total.cents / 10_000) * 100 : null,
        values: Object.fromEntries(
          counts.map((key) => [key, isSafe(key) ? roundCount(total[key]) : null]),
        ) as Record<Key, number | null>,
      };
    }),
  );
}
