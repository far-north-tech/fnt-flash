import { formatAddress, formatBytes, type FlashLayout } from "./dfu/layout";

export interface FirmwareImage {
  name: string;
  data: ArrayBuffer;
  sha256: string;
}

export async function loadFirmwareFile(file: File): Promise<FirmwareImage> {
  const data = await file.arrayBuffer();
  return { name: file.name, data, sha256: await sha256Hex(data) };
}

export async function sha256Hex(data: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export interface Findings {
  /** Flashing is refused. */
  errors: string[];
  /** Flashing is allowed but the user should look twice. */
  warnings: string[];
}

/** Checks of the file alone, before any device is connected. */
export function checkImage(name: string, data: ArrayBuffer): Findings {
  const errors: string[] = [];
  const warnings: string[] = [];
  const ext = name.toLowerCase().split(".").pop();

  if (ext === "sfb" || isSbsfuUpdate(data)) {
    errors.push(
      "This is a secure-boot (SBSFU) update file, not a firmware image: the ROM bootloader cannot install it. " +
        "Use the board's own update method, such as copying the file to its USB drive.",
    );
  } else if (ext === "hex" || ext === "elf") {
    errors.push(`.${ext} files are not supported yet: choose the .bin file of the same build.`);
  } else if (ext !== "bin") {
    warnings.push("The file does not end in .bin; it is written to flash byte for byte.");
  }
  if (data.byteLength === 0) errors.push("The file is empty.");
  if (errors.length === 0) warnings.push(...checkVectorTable(data));

  return { errors, warnings };
}

/** ST's SBSFU update files (.sfb) start with the magic "SFU1" (or "SFU2", "SFU3" for multi-image setups); the rest is
 *  a signed header and the encrypted firmware, which only SBSFU on the board can install. */
export function isSbsfuUpdate(data: ArrayBuffer): boolean {
  if (data.byteLength < 4) return false;
  return /^SFU[1-3]$/.test(String.fromCharCode(...new Uint8Array(data, 0, 4)));
}

/** STM32 SRAM windows an initial stack pointer can point into (end of stack, so the upper bound is inclusive):
 *  SRAM / H7 DTCM, H7 AXI SRAM, H7 D2 SRAM, H7 D3 SRAM. */
const SRAM_REGIONS: [number, number][] = [
  [0x2000_0000, 0x2010_0000],
  [0x2400_0000, 0x2410_0000],
  [0x3000_0000, 0x3010_0000],
  [0x3800_0000, 0x3810_0000],
];

/**
 * A Cortex-M application image starts with its vector table: the initial stack pointer (in SRAM) and the reset
 * handler (a Thumb address, so odd). A file that doesn't look like that is probably not a .bin application image.
 */
export function checkVectorTable(data: ArrayBuffer): string[] {
  if (data.byteLength < 8) return ["The file is too small to be an application image."];
  const view = new DataView(data);
  const sp = view.getUint32(0, true);
  const reset = view.getUint32(4, true);
  const warnings: string[] = [];
  if (!SRAM_REGIONS.some(([lo, hi]) => sp >= lo && sp <= hi)) {
    warnings.push(
      `The first word (${formatAddress(sp)}) is not a stack pointer in SRAM: is this an application .bin?`,
    );
  }
  if ((reset & 1) === 0) {
    warnings.push(
      `The reset vector (${formatAddress(reset)}) is not a Thumb address: is this an application .bin?`,
    );
  }
  return warnings;
}

/** Checks of the file against the connected device's flash. */
export function checkFit(layout: FlashLayout, address: number, size: number): Findings {
  const errors: string[] = [];
  const warnings: string[] = [];
  const end = address + size;

  const first = layout.segments.find((s) => s.start <= address && address < s.end);
  if (!first) {
    errors.push(`${formatAddress(address)} is outside the device's flash.`);
    return { errors, warnings };
  }

  // Every byte from address to end must fall in a writable segment, without gaps.
  let cursor = address;
  while (cursor < end) {
    const seg = layout.segments.find((s) => s.start <= cursor && cursor < s.end);
    if (!seg) {
      errors.push(
        `The file (${formatBytes(size)}) does not fit: it would run past the flash at ${formatAddress(cursor)}.`,
      );
      break;
    }
    if (!seg.writable || !seg.erasable) {
      errors.push(`Flash at ${formatAddress(seg.start)} is not writable through the bootloader.`);
      break;
    }
    cursor = seg.end;
  }

  if (address !== layout.start) {
    warnings.push(
      `Writing at ${formatAddress(address)}, not at the start of flash (${formatAddress(layout.start)}).`,
    );
  }
  return { errors, warnings };
}

export function parseAddress(text: string): number | null {
  const t = text.trim();
  if (!/^(0x)?[0-9a-f]{1,8}$/i.test(t)) return null;
  return parseInt(t.replace(/^0x/i, ""), 16);
}
