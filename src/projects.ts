// The boards this site knows about: their types, and which configuration is used.

import { EXAMPLE_PROJECTS } from "./projects.example";

/** How the ROM DFU bootloader of the project's MCU describes its internal flash. */
export interface ChipSignature {
  /** Human-readable part name, shown to the user. */
  part: string;
  /** Start of internal flash as reported by the bootloader. */
  flashStart: number;
  /** Total internal flash the bootloader reports, in bytes. */
  flashSize: number;
}

/** How to put the board in its ROM USB bootloader. Text may use `code` spans. */
export interface FlashMode {
  /** True when the steps are done in order; false when they are alternatives. */
  ordered: boolean;
  steps: string[];
  /** Shown under the steps: what to do when the board doesn't show up, and similar. */
  notes?: string[];
}

/** The running firmware's serial console, for the Console view. */
export interface ConsoleConfig {
  /** USB IDs of the console port; one is enough. A product ID left out matches any product of the vendor. */
  filters: { usbVendorId: number; usbProductId?: number }[];
  /** Default 115200. USB consoles (CDC) ignore it; a UART behind a USB adapter needs the right one. */
  baudRate?: number;
}

export interface Variant {
  /** Also the `variant` the firmware reports over fnt-link, so a detected board selects its variant. */
  id: string;
  label: string;
  /** Suffix of the release file name for this variant (used once release firmware is served, see #1). */
  assetSuffix?: string;
  flashMode: FlashMode;
  /** The firmware's serial console, when it has one over USB. Also where the site looks for fnt-link (Detect board). */
  console?: ConsoleConfig;
}

export interface Project {
  /** Also the `project` the firmware reports over fnt-link, so a detected board selects its project. */
  id: string;
  name: string;
  /** GitHub repository releases come from (`owner/name`). */
  repo: string;
  /** Tag prefix of firmware releases, e.g. `firmware-v`. */
  tagPrefix: string;
  chip: ChipSignature;
  /** Address the application image is written to. */
  flashAddress: number;
  variants: Variant[];
  /** Shown next to the Flash button. */
  warnings?: string[];
}

// The boards come from src/projects.local.ts when it exists (not committed: see the README), otherwise from the
// placeholder boards in src/projects.example.ts.
const local = import.meta.glob<Project[]>("./projects.local.ts", { eager: true, import: "PROJECTS" });

export const PROJECTS: Project[] = Object.values(local)[0] ?? EXAMPLE_PROJECTS;

export const DEFAULT_FLASH_ADDRESS = 0x0800_0000;

export function findProject(id: string, projects: Project[] = PROJECTS): Project | undefined {
  return projects.find((p) => p.id === id);
}
