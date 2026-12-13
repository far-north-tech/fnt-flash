// Which serial ports are board consoles: USB vendor and product IDs from the board configuration.

import type { ConsoleConfig, Project } from "../projects";

export interface PortMatch {
  usbVendorId: number;
  /** Any product of the vendor when left out. */
  usbProductId?: number;
}

/** Baud rate when the console config doesn't give one. USB consoles (CDC) ignore it; UARTs behind an adapter don't. */
export const DEFAULT_BAUD_RATE = 115200;

/** Every console filter of every board, without duplicates. */
export function consoleFilters(projects: Project[]): PortMatch[] {
  const all = projects.flatMap((p) => p.variants.flatMap((v) => v.console?.filters ?? []));
  return all.filter(
    (f, i) =>
      all.findIndex((g) => g.usbVendorId === f.usbVendorId && g.usbProductId === f.usbProductId) === i,
  );
}

export function matchesAny(
  info: { usbVendorId?: number; usbProductId?: number },
  filters: PortMatch[],
): boolean {
  return filters.some(
    (f) =>
      info.usbVendorId === f.usbVendorId &&
      (f.usbProductId === undefined || info.usbProductId === f.usbProductId),
  );
}

/** The baud rate for a port: the first console config whose filters match it. */
export function baudRateFor(
  info: { usbVendorId?: number; usbProductId?: number },
  projects: Project[],
): number {
  const configs: ConsoleConfig[] = projects.flatMap((p) =>
    p.variants.flatMap((v) => (v.console ? [v.console] : [])),
  );
  return configs.find((c) => matchesAny(info, c.filters))?.baudRate ?? DEFAULT_BAUD_RATE;
}

/** `0483:5740`, or `serial port` when the port isn't USB. */
export function describePort(info: { usbVendorId?: number; usbProductId?: number }): string {
  if (info.usbVendorId === undefined) return "serial port";
  const hex = (n: number | undefined) => (n ?? 0).toString(16).padStart(4, "0");
  return `${hex(info.usbVendorId)}:${hex(info.usbProductId)}`;
}
