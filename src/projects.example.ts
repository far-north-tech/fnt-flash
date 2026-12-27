// Placeholder boards, for the tests. The boards the site offers are in src/boards.ts.

import type { Project } from "./projects";

const KiB = 1024;

export const EXAMPLE_PROJECTS: Project[] = [
  {
    id: "example-a",
    name: "Example A",
    repo: "owner/example-a",
    tagPrefix: "firmware-v",
    chip: { part: "STM32L432", flashStart: 0x0800_0000, flashSize: 256 * KiB },
    flashAddress: 0x0800_0000,
    variants: [
      {
        id: "dev-kit",
        label: "Development kit",
        assetSuffix: "_devkit",
      },
      {
        id: "board",
        label: "Stand-alone board",
        assetSuffix: "_board",
        // ST's default USB serial (CDC) IDs, as STM32CubeMX generates them.
        console: { filters: [{ usbVendorId: 0x0483, usbProductId: 0x5740 }] },
      },
    ],
    warnings: ["Example warning: shown next to the Flash button."],
  },
  {
    id: "example-b",
    formerIds: ["old-example-b"],
    name: "Example B",
    repo: "owner/example-b",
    tagPrefix: "firmware-v",
    chip: { part: "STM32F072", flashStart: 0x0800_0000, flashSize: 128 * KiB },
    flashAddress: 0x0800_0000,
    variants: [
      {
        id: "default",
        label: "Example B",
      },
    ],
  },
];
