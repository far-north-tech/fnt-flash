// Thin adapter over the `dfu` package (Flipper's webdfu): the rest of the site talks only to this module, so the
// library can be swapped without touching the UI.

import { dfuCommands, WebDFU, WebDFUType, type WebDFULog } from "dfu";
import { isInternalFlash, parseFlashLayout, type FlashLayout } from "./layout";

/** The STM32 ROM bootloader ("STM32 BOOTLOADER") in DFU mode. */
export const ST_DFU_FILTER: USBDeviceFilter = { vendorId: 0x0483, productId: 0xdf11 };

export function webUsbSupported(): boolean {
  return typeof navigator !== "undefined" && "usb" in navigator;
}

export interface DeviceInfo {
  product: string;
  manufacturer: string;
  serial: string;
  layout: FlashLayout;
  transferSize: number;
}

export type FlashPhase = "erase" | "write" | "start";

export interface FlashProgress {
  phase: FlashPhase;
  done: number;
  total: number;
}

export interface FlashResult {
  /** False when the device dropped off the bus while starting the new firmware. That's the usual way the ST
   *  bootloader leaves, so it is reported, not treated as a failure. */
  startConfirmed: boolean;
}

export type LogFn = (level: "info" | "warning", message: string) => void;

/** The part of WebDFU that `returnToIdle` uses. */
export type DfuState = Pick<WebDFU, "getState" | "clearStatus" | "abort">;

/**
 * Brings the bootloader to dfuIDLE, the state a download must start from; in any other it stalls the first erase, and
 * the library doesn't check. The STM32F042's bootloader starts in dfuERROR (errFIRMWARE) when the firmware jumps to
 * it, and a failed attempt leaves it there too.
 */
export async function returnToIdle(dfu: DfuState): Promise<void> {
  let state = await dfu.getState();
  if (state === dfuCommands.dfuERROR) {
    await dfu.clearStatus(); // ABORT is not allowed in dfuERROR
    state = await dfu.getState();
  }
  if (state !== dfuCommands.dfuIDLE) {
    await dfu.abort();
    state = await dfu.getState();
  }
  if (state !== dfuCommands.dfuIDLE) {
    throw new Error(
      `The bootloader is not ready (DFU state ${state}). Unplug the board and enter flash mode again.`,
    );
  }
}

export class DfuDevice {
  private constructor(
    private readonly dfu: WebDFU,
    readonly info: DeviceInfo,
  ) {}

  /** Asks the user to pick the bootloader (needs a user gesture) and connects to its internal flash interface. */
  static async request(log: LogFn): Promise<DfuDevice> {
    const usb = await navigator.usb.requestDevice({ filters: [ST_DFU_FILTER] });
    return DfuDevice.open(usb, log);
  }

  static async open(usb: USBDevice, log: LogFn): Promise<DfuDevice> {
    const dfuLog: WebDFULog = {
      info: (m) => log("info", m),
      warning: (m) => log("warning", m),
      progress: () => {},
    };
    const dfu = new WebDFU(usb, { forceInterfacesName: true }, dfuLog);
    await dfu.init();

    const index = dfu.interfaces.findIndex((i) => isInternalFlash(i.name));
    if (index < 0) {
      const names = dfu.interfaces.map((i) => i.name ?? "(unnamed)").join(", ");
      await usb.close().catch(() => {});
      throw new Error(`The device has no "Internal Flash" DFU interface (found: ${names || "none"}).`);
    }

    await dfu.connect(index);
    if (dfu.type !== WebDFUType.SDFUse) {
      await usb.close().catch(() => {});
      throw new Error("The device is not an ST DfuSe bootloader.");
    }

    const name = dfu.interfaces[index]!.name!;
    const info: DeviceInfo = {
      product: usb.productName ?? "",
      manufacturer: usb.manufacturerName ?? "",
      serial: usb.serialNumber ?? "",
      layout: parseFlashLayout(name),
      transferSize: dfu.properties?.TransferSize || 1024,
    };
    return new DfuDevice(dfu, info);
  }

  get usb(): USBDevice {
    return this.dfu.device;
  }

  /**
   * Erases the sectors the image covers, writes it at `address` and starts it (DfuSe "leave"). The device then
   * resets into the new firmware and disappears; it must be reconnected to flash again.
   */
  async flash(
    data: ArrayBuffer,
    address: number,
    onProgress: (p: FlashProgress) => void,
  ): Promise<FlashResult> {
    await returnToIdle(this.dfu);
    this.dfu.dfuseStartAddress = address;
    const process = this.dfu.write(this.info.transferSize, data, true);
    let written = false;

    return new Promise<FlashResult>((resolve, reject) => {
      process.events.on("erase/process", (done, total) => onProgress({ phase: "erase", done, total }));
      process.events.on("write/process", (done, total) => onProgress({ phase: "write", done, total }));
      process.events.on("write/end", () => {
        written = true;
        onProgress({ phase: "start", done: 0, total: 1 });
      });
      process.events.on("end", () => {
        onProgress({ phase: "start", done: 1, total: 1 });
        resolve({ startConfirmed: true });
      });
      process.events.on("error", (error: unknown) => {
        if (written) resolve({ startConfirmed: false });
        else reject(error instanceof Error ? error : new Error(String(error)));
      });
    });
  }

  async close(): Promise<void> {
    if (this.usb.opened) await this.dfu.close().catch(() => {});
  }
}
