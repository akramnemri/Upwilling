import { ACADEMY_ITEMS } from "./academy";
import { CAREER_BOOST_ITEMS } from "./career-boost";
import { ONLINE_COURSE } from "./course";
import type { SampleItem } from "./loader";

/**
 * Everything the command adds, in order: what others need comes first. A key never changes, or a second run would add
 * its content again.
 */
export const SAMPLE_ITEMS: readonly SampleItem[] = [
  ...ACADEMY_ITEMS,
  ONLINE_COURSE,
  ...CAREER_BOOST_ITEMS,
];
