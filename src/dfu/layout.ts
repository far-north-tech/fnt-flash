import { parseMemoryDescriptor, type DFUseMemorySegment } from "dfu";

/** The internal flash as the ROM DFU bootloader describes it (e.g. `@Internal Flash /0x08000000/64*2Kg`). */
export interface FlashLayout {
  /** The raw DfuSe interface string, kept for diagnostics. */
  descriptor: string;
  name: string;
  segments: DFUseMemorySegment[];
  /** Start of the first segment. */
  start: number;
  /** Bytes covered by the segments that follow on from `start` without a gap. */
  size: number;
  /** Distinct sector sizes, ascending. */
  sectorSizes: number[];
}

export function parseFlashLayout(descriptor: string): FlashLayout {
  const { name, segments } = parseMemoryDescriptor(descriptor);
  const first = segments[0];
  if (!first) throw new Error(`No memory segments in DfuSe descriptor "${descriptor}"`);

  const sorted = [...segments].sort((a, b) => a.start - b.start);
  let end = sorted[0]!.start;
  for (const s of sorted) {
    if (s.start !== end) break;
    end = s.end;
  }
  const start = sorted[0]!.start;

  return {
    descriptor,
    name,
    segments,
    start,
    size: end - start,
    sectorSizes: [...new Set(segments.map((s) => s.sectorSize))].sort((a, b) => a - b),
  };
}

/** True when this DfuSe interface name describes the internal flash (not option bytes, OTP, …). */
export function isInternalFlash(interfaceName: string | null | undefined): boolean {
  return !!interfaceName && /^@\s*Internal Flash/i.test(interfaceName);
}

export function formatBytes(n: number): string {
  if (n >= 1024 * 1024 && n % (1024 * 1024) === 0) return `${n / (1024 * 1024)} MB`;
  if (n >= 1024 && n % 1024 === 0) return `${n / 1024} KB`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${n} B`;
}

export function formatAddress(n: number): string {
  return "0x" + n.toString(16).toUpperCase().padStart(8, "0");
}

export function describeLayout(layout: FlashLayout): string {
  const sectors = layout.sectorSizes.map(formatBytes).join(" / ");
  return `${formatBytes(layout.size)} flash at ${formatAddress(layout.start)}, ${sectors} sectors`;
}
