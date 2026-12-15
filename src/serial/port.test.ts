import { buildPacket, encodeFrame } from "@far-north-tech/fnt-link";
import { describe, expect, it } from "vitest";
import { SerialConnection } from "./port";

/** A port whose readable stream the test drives; `lose()` makes it act like an unplugged device. */
function fakePort() {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  let readable: ReadableStream<Uint8Array> | null = new ReadableStream<Uint8Array>({
    start: (c) => void (controller = c),
  });
  const calls: string[] = [];
  const written: Uint8Array[] = [];
  const writable = new WritableStream<Uint8Array>({ write: (chunk) => void written.push(chunk) });
  const port = {
    get readable() {
      return readable;
    },
    get writable() {
      return readable ? writable : null;
    },
    open: async () => void calls.push("open"),
    close: async () => void calls.push("close"),
    getInfo: () => ({ usbVendorId: 0x0483, usbProductId: 0x5740 }),
  } as unknown as SerialPort;
  return {
    port,
    calls,
    written,
    send: (bytes: Uint8Array) => controller.enqueue(bytes),
    lose: () => {
      readable = null;
      controller.error(new DOMException("The device has been lost.", "NetworkError"));
    },
  };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

/** An IDENTIFY response frame (fnt-link spec, section 8.1) answering the request in `requestFrame`. */
function identifyResponse(requestFrame: Uint8Array, entries: Record<string, string>): Uint8Array {
  const body = new TextDecoder().decode(requestFrame.subarray(2, requestFrame.length - 1));
  const request = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
  const seq = request[2]! | (request[3]! << 8);
  const enc = new TextEncoder();
  const payload = Object.entries(entries).flatMap(([k, v]) => [
    k.length,
    ...enc.encode(k),
    enc.encode(v).length,
    ...enc.encode(v),
  ]);
  return encodeFrame(buildPacket(0x02, 0x01, seq, 0x00, Uint8Array.from(payload)));
}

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

  it("identifies the firmware on the open port and keeps frames out of the console text", async () => {
    const fake = fakePort();
    let text = "";
    const c = await SerialConnection.open(
      fake.port,
      115200,
      (t) => (text += t),
      () => {},
    );
    const answer = c.link.identify();
    await tick();
    expect(fake.written).toHaveLength(1);
    fake.send(new TextEncoder().encode("boot ok\n"));
    fake.send(
      identifyResponse(fake.written[0]!, {
        protocol: "0.1.0",
        project: "example-a",
        variant: "board",
        version: "1.2.0",
        max_packet: "256",
        timeout_ms: "1000",
        commands: "01,03",
      }),
    );
    fake.send(new TextEncoder().encode("tick\n"));
    const info = await answer;
    await tick();
    expect(info).toMatchObject({
      project: "example-a",
      variant: "board",
      version: "1.2.0",
      commands: [1, 3],
    });
    expect(text).toBe("boot ok\ntick\n");
    await c.close();
  });

  it("fails an outstanding request when the device is lost", async () => {
    const fake = fakePort();
    const c = await SerialConnection.open(
      fake.port,
      115200,
      () => {},
      () => {},
    );
    const answer = c.link.identify();
    await tick();
    fake.lose();
    await expect(answer).rejects.toMatchObject({ kind: "closed" });
  });
});
