// The boards the site offers. Everything here is public: it ends up in the site's JavaScript.

import type { Project } from "./projects";

const KiB = 1024;
const MiB = 1024 * KiB;

export const PROJECTS: Project[] = [
  {
    id: "siphon",
    name: "Siphon",
    repo: "simonsben/siphon",
    tagPrefix: "firmware-v",
    chip: { part: "STM32H753", flashStart: 0x0800_0000, flashSize: 2 * MiB },
    flashAddress: 0x0800_0000,
    variants: [
      {
        id: "board",
        label: "Stand-alone board",
        assetSuffix: "_board",
        // "Siphon console" on the power USB-C (siphon_usb_console.c, USB_DEVICE/App/usbd_desc.c)
        console: { filters: [{ usbVendorId: 0x0483, usbProductId: 0x5740 }] },
      },
    ],
    warnings: [
      "Don't flash a board running a secure bootloader (SBSFU) build this way: writing at 0x08000000 overwrites the bootloader.",
    ],
  },
  {
    // Still "null-tether" in its firmware, repository and command: `id` must equal what the firmware reports.
    id: "null-tether",
    name: "Tether",
    repo: "simonsben/null-tether",
    tagPrefix: "firmware-v",
    chip: { part: "STM32F042", flashStart: 0x0800_0000, flashSize: 32 * KiB },
    flashAddress: 0x0800_0000,
    variants: [
      {
        id: "default",
        label: "Tether",
        // The control port (docs/protocol.md there). pid.codes' test ID, until the board has its own.
        console: { filters: [{ usbVendorId: 0x1209, usbProductId: 0x0001 }] },
      },
    ],
  },
];
