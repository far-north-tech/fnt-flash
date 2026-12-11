// Chip-level board detection (MVP): every STM32 ROM bootloader enumerates as 0483:df11, but the flash layout it
// reports tells the parts apart. It cannot tell boards or variants on the same part apart; detecting from
// the running firmware is #3.

import type { FlashLayout } from "./dfu/layout";
import { PROJECTS, type Project } from "./projects";

export function matchProjects(layout: FlashLayout, projects: Project[] = PROJECTS): Project[] {
  return projects.filter((p) => p.chip.flashStart === layout.start && p.chip.flashSize === layout.size);
}

export type Compatibility =
  | { kind: "match" }
  /** The connected chip belongs to a different known project. */
  | { kind: "mismatch"; detected: Project[] }
  /** No known project uses this chip. */
  | { kind: "unknown" };

/** How the connected device relates to the project the user picked. */
export function compatibility(
  selected: Project | undefined,
  layout: FlashLayout,
  projects: Project[] = PROJECTS,
): Compatibility {
  const detected = matchProjects(layout, projects);
  if (selected && detected.some((p) => p.id === selected.id)) return { kind: "match" };
  if (detected.length > 0) return { kind: "mismatch", detected };
  return { kind: "unknown" };
}
