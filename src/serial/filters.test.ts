import { describe, expect, it } from "vitest";
import type { Project } from "../projects";
import { baudRateFor, consoleFilters, describePort, matchesAny } from "./filters";

const variant = (id: string, console?: Project["variants"][number]["console"]) => ({
  id,
  label: id,
  flashMode: { ordered: true, steps: [] },
  console,
});

const projects = [
  {
    id: "a",
    name: "A",
    repo: "o/a",
    tagPrefix: "v",
    chip: { part: "STM32H753", flashStart: 0x08000000, flashSize: 2 << 20 },
    flashAddress: 0x08000000,
    variants: [
      variant("cdc", { filters: [{ usbVendorId: 0x0483, usbProductId: 0x5740 }] }),
      variant("uart", { filters: [{ usbVendorId: 0x10c4 }], baudRate: 921600 }),
      variant("none"),
    ],
  },
  {
    id: "b",
    name: "B",
    repo: "o/b",
    tagPrefix: "v",
    chip: { part: "STM32F072", flashStart: 0x08000000, flashSize: 128 << 10 },
    flashAddress: 0x08000000,
    variants: [variant("cdc", { filters: [{ usbVendorId: 0x0483, usbProductId: 0x5740 }] })],
  },
] satisfies Project[];

describe("consoleFilters", () => {
  it("collects every board's filters once", () => {
    expect(consoleFilters(projects)).toEqual([
      { usbVendorId: 0x0483, usbProductId: 0x5740 },
      { usbVendorId: 0x10c4 },
    ]);
  });
});

describe("matchesAny", () => {
  const filters = consoleFilters(projects);
  it("matches vendor and product, or any product of a vendor-only filter", () => {
    expect(matchesAny({ usbVendorId: 0x0483, usbProductId: 0x5740 }, filters)).toBe(true);
    expect(matchesAny({ usbVendorId: 0x0483, usbProductId: 0xdf11 }, filters)).toBe(false);
    expect(matchesAny({ usbVendorId: 0x10c4, usbProductId: 0xea60 }, filters)).toBe(true);
    expect(matchesAny({}, filters)).toBe(false);
  });
});

describe("baudRateFor", () => {
  it("uses the matching console's baud rate, else 115200", () => {
    expect(baudRateFor({ usbVendorId: 0x10c4, usbProductId: 0xea60 }, projects)).toBe(921600);
    expect(baudRateFor({ usbVendorId: 0x0483, usbProductId: 0x5740 }, projects)).toBe(115200);
    expect(baudRateFor({}, projects)).toBe(115200);
  });
});

describe("describePort", () => {
  it("shows USB IDs in hex", () => {
    expect(describePort({ usbVendorId: 0x0483, usbProductId: 0x5740 })).toBe("0483:5740");
    expect(describePort({})).toBe("serial port");
  });
});
