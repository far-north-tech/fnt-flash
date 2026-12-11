import { describe, expect, it } from "vitest";
import { DESCRIPTORS } from "../fixtures";
import { describeLayout, formatAddress, formatBytes, isInternalFlash, parseFlashLayout } from "./layout";

describe("parseFlashLayout", () => {
  it("reads the F072's 128 KB of 2 KB pages", () => {
    const l = parseFlashLayout(DESCRIPTORS.stm32f072);
    expect(l.name).toBe("Internal Flash");
    expect(l.start).toBe(0x08000000);
    expect(l.size).toBe(128 * 1024);
    expect(l.sectorSizes).toEqual([2 * 1024]);
  });

  it("reads the L432's 256 KB of 2 KB pages", () => {
    const l = parseFlashLayout(DESCRIPTORS.stm32l432);
    expect(l.size).toBe(256 * 1024);
    expect(l.sectorSizes).toEqual([2 * 1024]);
  });

  it("adds up mixed sector sizes", () => {
    const l = parseFlashLayout(DESCRIPTORS.stm32f405);
    expect(l.size).toBe(1024 * 1024);
    expect(l.sectorSizes).toEqual([16 * 1024, 64 * 1024, 128 * 1024]);
    expect(describeLayout(l)).toBe("1 MB flash at 0x08000000, 16 KB / 64 KB / 128 KB sectors");
  });

  it("rejects strings that are not DfuSe descriptors", () => {
    expect(() => parseFlashLayout("STM32 BOOTLOADER")).toThrow();
  });
});

describe("isInternalFlash", () => {
  it("picks the internal flash interface only", () => {
    expect(isInternalFlash(DESCRIPTORS.stm32l432)).toBe(true);
    expect(isInternalFlash("@Option Bytes  /0x5200201C/01*128 e")).toBe(false);
    expect(isInternalFlash("@OTP Memory /0x1FF0F000/01*01Ke")).toBe(false);
    expect(isInternalFlash(null)).toBe(false);
  });
});

describe("formatting", () => {
  it("formats sizes and addresses", () => {
    expect(formatBytes(2 * 1024 * 1024)).toBe("2 MB");
    expect(formatBytes(107252)).toBe("104.7 KB");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatAddress(0x08000000)).toBe("0x08000000");
  });
});
