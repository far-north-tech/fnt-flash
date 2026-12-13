import { describe, expect, it } from "vitest";
import { parseFlashLayout } from "./dfu/layout";
import { checkFit, checkImage, checkVectorTable, parseAddress, sha256Hex } from "./firmware";
import { DESCRIPTORS } from "./fixtures";

function image(sp: number, reset: number, size = 1024): ArrayBuffer {
  const buf = new ArrayBuffer(size);
  const v = new DataView(buf);
  v.setUint32(0, sp, true);
  v.setUint32(4, reset, true);
  return buf;
}

const good = image(0x20001800, 0x080000c1);
const f072 = parseFlashLayout(DESCRIPTORS.stm32f072);
const f405 = parseFlashLayout(DESCRIPTORS.stm32f405);

describe("checkImage", () => {
  it("accepts a plausible .bin", () => {
    expect(checkImage("fw.bin", good)).toEqual({ errors: [], warnings: [] });
  });

  it("refuses .hex and .elf", () => {
    expect(checkImage("fw.hex", good).errors).toHaveLength(1);
    expect(checkImage("fw.ELF", good).errors).toHaveLength(1);
  });

  it("refuses SBSFU update files by extension or magic", () => {
    const sfb = new TextEncoder().encode("SFU1\x00\x01\x00\x01").buffer as ArrayBuffer;
    expect(checkImage("siphon.sfb", sfb).errors).toHaveLength(1);
    expect(checkImage("siphon.bin", sfb).errors).toHaveLength(1);
    expect(checkImage("siphon.SFB", good).errors).toHaveLength(1);
    expect(checkImage("siphon.sfb", sfb).warnings).toEqual([]);
  });

  it("refuses empty files", () => {
    expect(checkImage("fw.bin", new ArrayBuffer(0)).errors).toContain("The file is empty.");
  });

  it("warns about other extensions", () => {
    expect(checkImage("fw.img", good).warnings).toHaveLength(1);
  });
});

describe("checkVectorTable", () => {
  it("accepts H7 AXI SRAM stacks", () => {
    expect(checkVectorTable(image(0x24080000, 0x08000299))).toEqual([]);
  });

  it("flags a non-SRAM stack pointer and an even reset vector", () => {
    // Start of an Intel HEX file read as binary: ":020000040800F2"
    const hex = new TextEncoder().encode(":020000040800F2\n").buffer as ArrayBuffer;
    expect(checkVectorTable(hex)).toHaveLength(2);
  });
});

describe("checkFit", () => {
  it("accepts an image that fits", () => {
    expect(checkFit(f072, 0x08000000, 128 * 1024)).toEqual({ errors: [], warnings: [] });
  });

  it("refuses an image that runs past the end", () => {
    expect(checkFit(f072, 0x08000000, 128 * 1024 + 1).errors).toHaveLength(1);
  });

  it("refuses an address outside flash", () => {
    expect(checkFit(f072, 0x20000000, 16).errors).toHaveLength(1);
  });

  it("crosses sector-size boundaries", () => {
    expect(checkFit(f405, 0x08000000, 200 * 1024).errors).toEqual([]);
  });

  it("warns when not writing at the start of flash", () => {
    expect(checkFit(f072, 0x08004000, 1024).warnings).toHaveLength(1);
  });

  it("refuses read-only segments", () => {
    const ro = parseFlashLayout("@Internal Flash  /0x08000000/04*016Ka,04*016Kg");
    expect(checkFit(ro, 0x08000000, 1024).errors).toHaveLength(1);
  });
});

describe("parseAddress", () => {
  it("parses hex with or without 0x", () => {
    expect(parseAddress("0x08000000")).toBe(0x08000000);
    expect(parseAddress(" 8004000 ")).toBe(0x08004000);
    expect(parseAddress("0x")).toBeNull();
    expect(parseAddress("zz")).toBeNull();
    expect(parseAddress("0x123456789")).toBeNull();
  });
});

describe("sha256Hex", () => {
  it("hashes", async () => {
    expect(await sha256Hex(new TextEncoder().encode("abc").buffer as ArrayBuffer)).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
});
