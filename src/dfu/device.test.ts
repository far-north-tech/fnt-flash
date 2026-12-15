import { dfuCommands } from "dfu";
import { describe, expect, it } from "vitest";
import { returnToIdle, type DfuState } from "./device";

/** A bootloader that, like the real one, stalls a request its state doesn't allow. */
function bootloader(state: number, stuck = false) {
  const requests: string[] = [];
  const dfu: DfuState = {
    getState: () => Promise.resolve(state),
    clearStatus: async () => {
      requests.push("clearStatus");
      if (state !== dfuCommands.dfuERROR) throw new Error("stall");
      if (!stuck) state = dfuCommands.dfuIDLE;
      return 0;
    },
    abort: async () => {
      requests.push("abort");
      if (state === dfuCommands.dfuERROR) throw new Error("stall");
      if (!stuck) state = dfuCommands.dfuIDLE;
      return 0;
    },
  };
  return { dfu, requests };
}

describe("returnToIdle", () => {
  it.each([
    ["idle", dfuCommands.dfuIDLE, []],
    ["in its error state", dfuCommands.dfuERROR, ["clearStatus"]],
    ["partway through a download", dfuCommands.dfuDOWNLOAD_IDLE, ["abort"]],
  ])("handles a bootloader that is %s", async (_name, state, expected) => {
    const { dfu, requests } = bootloader(state);
    await returnToIdle(dfu);
    expect(requests).toEqual(expected);
    expect(await dfu.getState()).toBe(dfuCommands.dfuIDLE);
  });

  it("reports a bootloader that does not become idle", async () => {
    await expect(returnToIdle(bootloader(dfuCommands.dfuDOWNLOAD_IDLE, true).dfu)).rejects.toThrow(
      /not ready/,
    );
  });
});
