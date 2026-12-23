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
        id: "hat",
        label: "Hat (NUCLEO-H753ZI)",
        assetSuffix: "_hat",
        flashMode: {
          ordered: true,
          steps: [
            "Power the NUCLEO from its ST-LINK USB port (CN1).",
            "Fit a jumper between BOOT0 (CN11 pin 7) and VDD (CN11 pin 5), then press RESET (black button).",
            "Connect the user USB port (CN13) to this computer. Plug it in only while the board is powered.",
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
          steps: [
            "Unplugged: hold BOOT (rear edge, right of RESET), plug the USB-C into this computer, release BOOT.",
            "Already powered and connected: hold BOOT, press and release RESET, release BOOT.",
          ],
          notes: [
            "If the board starts its firmware instead of showing up as STM32 BOOTLOADER, it has run the secure " +
              "bootloader (SBSFU), which turns this flash mode off. Update it by copying `siphon.sfb` to the root of " +
              "its USB drive; flashing it here again needs its protections removed with an ST-Link first.",
          ],
        },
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
        flashMode: {
          ordered: false,
          steps: [
            "New (blank) board: just plug it in. It starts in flash mode by itself.",
            "Running board: click Enter flash mode after Detect board (firmware 0.2.0 or later), or run `null-tether bootloader`.",
            "If that doesn't work: hold the button while plugging in the HOST cable (or bridge the BOOT pads on the bottom).",
          ],
        },
        // The control port (docs/protocol.md there). pid.codes' test ID, until the board has its own.
        console: { filters: [{ usbVendorId: 0x1209, usbProductId: 0x0001 }] },
      },
    ],
  },
];
