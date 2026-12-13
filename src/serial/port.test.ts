import { describe, expect, it } from "vitest";
import { SerialConnection } from "./port";

/** A port whose readable stream the test drives; `lose()` makes it act like an unplugged device. */
function fakePort() {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  let readable: ReadableStream<Uint8Array> | null = new ReadableStream<Uint8Array>({
    start: (c) => void (controller = c),
  });
  const calls: string[] = [];
  const port = {
    get readable() {
      return readable;
    },
    open: async () => void calls.push("open"),
    close: async () => void calls.push("close"),
    getInfo: () => ({ usbVendorId: 0x0483, usbProductId: 0x5740 }),
  } as unknown as SerialPort;
  return {
    port,
    calls,
    send: (bytes: Uint8Array) => controller.enqueue(bytes),
    lose: () => {
      readable = null;
      controller.error(new DOMException("The device has been lost.", "NetworkError"));
    },
  };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

describe("SerialConnection", () => {
  it("delivers text, with a character split across chunks decoded whole", async () => {
    const fake = fakePort();
    let text = "";
    await SerialConnection.open(
      fake.port,
      115200,
      (t) => (text += t),
      () => {},
    );
    const bytes = new TextEncoder().encode("Tick 12 µs\n"); // µ is two bytes in UTF-8
    const split = bytes.indexOf(0xc2) + 1;
    fake.send(bytes.slice(0, split));
    fake.send(bytes.slice(split));
    await tick();
    expect(text).toBe("Tick 12 µs\n");
  });

  it("reports a lost device once and closes the port", async () => {
    const fake = fakePort();
    const ends: unknown[] = [];
    await SerialConnection.open(
      fake.port,
      115200,
      () => {},
      (e) => ends.push(e),
    );
    fake.lose();
    await tick();
    expect(ends).toHaveLength(1);
    expect((ends[0] as DOMException).name).toBe("NetworkError");
    expect(fake.calls).toEqual(["open", "close"]);
  });

  it("doesn't report the end of a connection closed on purpose", async () => {
    const fake = fakePort();
    const ends: unknown[] = [];
    const c = await SerialConnection.open(
      fake.port,
      115200,
      () => {},
      (e) => ends.push(e),
    );
    await c.close();
    await tick();
    expect(ends).toEqual([]);
    expect(fake.calls).toEqual(["open", "close"]);
  });
});
