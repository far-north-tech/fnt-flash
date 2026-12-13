// Placeholder boards, used when there is no src/projects.local.ts. Copy this file to src/projects.local.ts and
// describe your own boards there. Tests use these boards too.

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
        flashMode: {
          ordered: true,
          steps: [
            "Fit a jumper between BOOT0 and VDD, then press RESET.",
            "Connect the board's USB port to this computer.",
            "After flashing, remove the jumper so the board starts the firmware at the next reset.",
          ],
        },
      },
      {
        id: "board",
        label: "Stand-alone board",
        assetSuffix: "_board",
        flashMode: {
          ordered: true,
          steps: ["Hold BOOT, plug the USB cable into this computer, release BOOT."],
          notes: ["Example note: shown under the steps, e.g. what to do if the board doesn't show up."],
        },
        // ST's default USB serial (CDC) IDs, as STM32CubeMX generates them.
        console: { filters: [{ usbVendorId: 0x0483, usbProductId: 0x5740 }] },
      },
    ],
    warnings: ["Example warning: shown next to the Flash button."],
  },
  {
    id: "example-b",
    name: "Example B",
    repo: "owner/example-b",
    tagPrefix: "firmware-v",
    chip: { part: "STM32F072", flashStart: 0x0800_0000, flashSize: 128 * KiB },
    flashAddress: 0x0800_0000,
    variants: [
      {
        id: "default",
        label: "Example B",
        flashMode: {
          ordered: false,
          steps: [
            "New (blank) board: just plug it in. It starts in flash mode by itself.",
            "Running board: use the firmware's own command to enter the bootloader, if it has one.",
            "Otherwise: hold BOOT while plugging in the USB cable.",
          ],
        },
      },
    ],
  },
];
