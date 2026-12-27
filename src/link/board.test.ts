import { describe, expect, it } from "vitest";
import type { DeviceInfo } from "./board";
import { LinkError, Status } from "@far-north-tech/fnt-link";
import {
  boardVersion,
  canEnterBootloader,
  canUpdate,
  checkUpdateImage,
  describeLinkError,
  isOtherBoard,
  matchBoard,
} from "./board";
import { PROJECTS } from "../projects";
import { EXAMPLE_PROJECTS } from "../projects.example";

function info(fields: Partial<DeviceInfo>): DeviceInfo {
  return {
    protocol: "0.1.0",
    project: "example-a",
    version: "1.2.0",
    maxPacket: 256,
    timeoutMs: 1000,
    commands: [0x01, 0x02],
    entries: {},
    ...fields,
  };
}

describe("matchBoard", () => {
  it("finds the project and variant by id", () => {
    const m = matchBoard(info({ variant: "board" }), EXAMPLE_PROJECTS);
    expect(m.project?.id).toBe("example-a");
    expect(m.variant?.id).toBe("board");
  });

  it("leaves the variant open when the firmware names none and the project has several", () => {
    const m = matchBoard(info({}), EXAMPLE_PROJECTS);
    expect(m.project?.id).toBe("example-a");
    expect(m.variant).toBeUndefined();
  });

  it("takes a project's only variant when the firmware names none", () => {
    expect(matchBoard(info({ project: "example-b" }), EXAMPLE_PROJECTS).variant?.id).toBe("default");
  });

  it("finds a renamed project by the name its older firmware reports", () => {
    const m = matchBoard(info({ project: "old-example-b" }), EXAMPLE_PROJECTS);
    expect(m.project?.id).toBe("example-b");
    expect(m.variant?.id).toBe("default");
  });

  it("knows the Tether by its new and its old name", () => {
    for (const project of ["tether", "null-tether"])
      expect(matchBoard(info({ project }), PROJECTS).project?.name).toBe("Tether");
  });

  it("leaves an unknown variant or project unmatched", () => {
    expect(matchBoard(info({ variant: "other" }), EXAMPLE_PROJECTS).variant).toBeUndefined();
    expect(matchBoard(info({ project: "other" }), EXAMPLE_PROJECTS).project).toBeUndefined();
  });
});

describe("boardVersion", () => {
  it("reads the version the firmware reports as x_board", () => {
    expect(boardVersion(info({ entries: { x_board: "0.4.0" } }))).toBe("0.4.0");
  });

  it("is undefined when the firmware leaves it out or empty", () => {
    expect(boardVersion(info({}))).toBeUndefined();
    expect(boardVersion(info({ entries: { x_board: "" } }))).toBeUndefined();
  });
});

describe("isOtherBoard", () => {
  it("tells boards apart by serial number", () => {
    expect(isOtherBoard(info({ serial: "A1" }), info({ serial: "B2" }))).toBe(true);
    expect(isOtherBoard(info({ serial: "A1" }), info({ serial: "A1", version: "2.0.0" }))).toBe(false);
  });

  it("can't tell when either firmware gives no serial number", () => {
    expect(isOtherBoard(info({}), info({ serial: "B2" }))).toBe(false);
    expect(isOtherBoard(info({ serial: "A1" }), info({}))).toBe(false);
  });
});

describe("capabilities", () => {
  it("reads them from the commands the firmware lists", () => {
    expect(canEnterBootloader(info({ commands: [0x01, 0x03] }))).toBe(true);
    expect(canEnterBootloader(info({}))).toBe(false);
    expect(canUpdate(info({ update: { capacity: 1024, header: 0 } }))).toBe(true);
    expect(canUpdate(info({}))).toBe(false);
  });
});

describe("checkUpdateImage", () => {
  const updater = info({ update: { capacity: 1024, header: 64 } });

  it("accepts a file up to the firmware's capacity", () => {
    expect(checkUpdateImage(updater, 1)).toEqual([]);
    expect(checkUpdateImage(updater, 1024)).toEqual([]);
  });

  it("refuses an empty or too large file, or firmware without updates", () => {
    expect(checkUpdateImage(updater, 0)).toHaveLength(1);
    expect(checkUpdateImage(updater, 1025)[0]).toContain("at most 1024");
    expect(checkUpdateImage(info({}), 100)).toHaveLength(1);
  });
});

describe("describeLinkError", () => {
  it("explains the update statuses, with the board's own message", () => {
    const notNewer = new LinkError("status", 0x10, "NOT_NEWER", Status.NOT_NEWER);
    expect(describeLinkError(notNewer)).toContain("only installs newer firmware");
    const rejected = new LinkError("status", 0x10, "REJECTED: bad file", Status.REJECTED, "bad file");
    expect(describeLinkError(rejected)).toBe(
      "the file isn't a valid update for this board (the board says: bad file)",
    );
  });

  it("falls back to the status name for others", () => {
    expect(describeLinkError(new LinkError("status", 0x10, "INTERNAL_ERROR", 0x7f))).toBe(
      "the firmware refused: INTERNAL_ERROR",
    );
  });
});
