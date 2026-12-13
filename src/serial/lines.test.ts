import { describe, expect, it } from "vitest";
import { EMPTY_TEXT, appendSystem, appendText, formatLine, formatText } from "./lines";

const t0 = new Date(2026, 11, 13, 14, 5, 9, 7);
const t1 = new Date(2026, 11, 13, 14, 5, 10, 0);

describe("appendText", () => {
  it("splits lines and keeps the unfinished one", () => {
    const s = appendText(EMPTY_TEXT, "Siphon 0.4.0\r\nboot", t0);
    expect(s.lines.map((l) => l.text)).toEqual(["Siphon 0.4.0"]);
    expect(s.partial?.text).toBe("boot");
  });

  it("joins a line split across chunks and keeps its first chunk's time", () => {
    let s = appendText(EMPTY_TEXT, "Mount", t0);
    s = appendText(s, "ed USB\n", t1);
    expect(s.lines).toEqual([{ time: t0, text: "Mounted USB" }]);
    expect(s.partial).toBeNull();
  });

  it("drops ANSI escape sequences, also when split across chunks", () => {
    let s = appendText(EMPTY_TEXT, "\x1b[3", t0);
    s = appendText(s, "2mOK\x1b[0m\n", t0);
    expect(s.lines[0]?.text).toBe("OK");
  });

  it("keeps only the last lines", () => {
    const s = appendText(EMPTY_TEXT, "a\nb\nc\n", t0, 2);
    expect(s.lines.map((l) => l.text)).toEqual(["b", "c"]);
  });

  it("keeps empty lines", () => {
    expect(appendText(EMPTY_TEXT, "a\n\nb\n", t0).lines.map((l) => l.text)).toEqual(["a", "", "b"]);
  });
});

describe("appendSystem", () => {
  it("ends the partial line first", () => {
    const s = appendSystem(appendText(EMPTY_TEXT, "half", t0), "Disconnected", t1);
    expect(s.lines.map((l) => [l.text, !!l.system])).toEqual([
      ["half", false],
      ["Disconnected", true],
    ]);
    expect(s.partial).toBeNull();
  });
});

describe("formatting", () => {
  it("adds timestamps on request and marks page messages", () => {
    expect(formatLine({ time: t0, text: "OK" }, true)).toBe("[14:05:09.007] OK");
    expect(formatLine({ time: t0, text: "Connected", system: true }, false)).toBe("-- Connected --");
  });

  it("saves the partial line too", () => {
    const s = appendText(EMPTY_TEXT, "one\ntwo\r", t0);
    expect(formatText(s, false)).toBe("one\ntwo\n");
  });
});
