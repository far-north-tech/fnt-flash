// Thin adapter over Web Serial: the rest of the site talks only to this module for serial ports.

import type { PortMatch } from "./filters";

export function webSerialSupported(): boolean {
  return typeof navigator !== "undefined" && "serial" in navigator;
}

export type SerialPortHandle = SerialPort;

/** Ports the user has already allowed and that are plugged in. */
export function permittedPorts(): Promise<SerialPort[]> {
  return navigator.serial.getPorts();
}

/** Asks the user to pick a port (needs a user gesture). No filters: every serial port is listed. */
export function requestPort(filters?: PortMatch[]): Promise<SerialPort> {
  return navigator.serial.requestPort(filters ? { filters } : {});
}

export function portInfo(port: SerialPort): { usbVendorId?: number; usbProductId?: number } {
  return port.getInfo();
}

/** Calls back when an allowed port is plugged in. Returns the function that stops listening. */
export function onPortConnected(callback: (port: SerialPort) => void): () => void {
  const listener = (e: Event) => callback(e.target as SerialPort);
  navigator.serial.addEventListener("connect", listener);
  return () => navigator.serial.removeEventListener("connect", listener);
}

/** An open port, read until it is closed or unplugged. Output goes to `onText`; `onEnd` is called once when reading
 *  stops for a reason other than `close()` (the board reset or was unplugged). */
export class SerialConnection {
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private closing = false;
  private readonly done: Promise<void>;

  private constructor(
    readonly port: SerialPort,
    private readonly onText: (text: string) => void,
    private readonly onEnd: (error?: unknown) => void,
  ) {
    this.done = this.run();
  }

  static async open(
    port: SerialPort,
    baudRate: number,
    onText: (text: string) => void,
    onEnd: (error?: unknown) => void,
  ): Promise<SerialConnection> {
    await port.open({ baudRate });
    return new SerialConnection(port, onText, onEnd);
  }

  private async run(): Promise<void> {
    const decoder = new TextDecoder();
    let error: unknown;
    let finished = false;
    // A recoverable error (framing, buffer overrun) leaves a new readable stream; a lost device leaves none.
    while (this.port.readable && !this.closing) {
      const reader = this.port.readable.getReader();
      this.reader = reader;
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) {
            finished = true;
            break;
          }
          if (value) this.onText(decoder.decode(value, { stream: true }));
        }
      } catch (err) {
        error = err;
      } finally {
        reader.releaseLock();
        this.reader = null;
      }
      if (this.closing || finished) break;
    }
    if (!this.closing) {
      await this.port.close().catch(() => {});
      this.onEnd(error);
    }
  }

  async close(): Promise<void> {
    this.closing = true;
    await this.reader?.cancel().catch(() => {});
    await this.done;
    await this.port.close().catch(() => {});
  }
}
