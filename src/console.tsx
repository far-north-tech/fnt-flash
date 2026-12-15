// The Console view: connects to a running board's serial console and shows its output.

import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import type { BoardLink } from "./link/board";
import { PROJECTS } from "./projects";
import { baudRateFor, consoleFilters, describePort, matchesAny, type PortMatch } from "./serial/filters";
import {
  EMPTY_TEXT,
  appendSystem,
  appendText,
  cleanLine,
  formatLine,
  formatText,
  type ConsoleText,
} from "./serial/lines";
import {
  SerialConnection,
  onPortConnected,
  permittedPorts,
  portInfo,
  requestPort,
  webSerialSupported,
  type SerialPortHandle,
} from "./serial/port";

export type ConsoleStatus =
  | { kind: "unsupported" }
  | { kind: "idle" }
  | { kind: "waiting" }
  | { kind: "connecting" }
  | { kind: "connected"; port: string };

/** The last port the user picked, remembered across visits so it is reconnected without asking again. */
const LAST_PORT_KEY = "fnt-flash.console.lastPort";

function lastPort(): PortMatch | null {
  try {
    const value = JSON.parse(localStorage.getItem(LAST_PORT_KEY) ?? "null") as PortMatch | null;
    return value && typeof value.usbVendorId === "number" ? value : null;
  } catch {
    return null;
  }
}

function rememberPort(info: { usbVendorId?: number; usbProductId?: number }) {
  if (info.usbVendorId === undefined) return;
  const match: PortMatch = { usbVendorId: info.usbVendorId, usbProductId: info.usbProductId };
  localStorage.setItem(LAST_PORT_KEY, JSON.stringify(match));
}

/** The ports auto-connect may open without asking: every configured console, and the last port picked. */
function autoFilters(): PortMatch[] {
  const last = lastPort();
  return [...consoleFilters(PROJECTS), ...(last ? [last] : [])];
}

export interface SerialConsole {
  status: ConsoleStatus;
  text: ConsoleText;
  /** Connect with the port picker (needs a user gesture). `filters` undefined lists every serial port. */
  connect(filters?: PortMatch[]): Promise<void>;
  /** Opens a plugged-in port the user allowed before, without asking. False when there is none (or Disconnect was
   *  used). Arms auto-connect like Connect. */
  connectPermitted(filters: PortMatch[]): Promise<boolean>;
  /** fnt-link requests on the open port, or null when no port is open. A new one for each time a port is opened. */
  link(): BoardLink | null;
  /** After flashing: reconnect to a known port as soon as it appears, or open the picker if none is known yet. */
  watch(filters: PortMatch[]): Promise<void>;
  disconnect(): Promise<void>;
  clear(): void;
}

/**
 * The console connection, kept at the page level so it survives switching views. Auto-connect is armed by visiting
 * the Console view (`active`), by connecting or by watching after a flash; Disconnect disarms it until the next
 * Connect or Watch (visiting the view again doesn't re-arm it). While armed, an allowed console port that is plugged in, or comes back after a reset, is opened.
 */
export function useSerialConsole(active: boolean): SerialConsole {
  const supported = webSerialSupported();
  const [status, setStatus] = useState<ConsoleStatus>(supported ? { kind: "idle" } : { kind: "unsupported" });
  const [text, setText] = useState<ConsoleText>(EMPTY_TEXT);
  const connection = useRef<SerialConnection | null>(null);
  const opening = useRef(false);
  const armed = useRef(false);
  /** Set by Disconnect: visiting the view doesn't re-arm auto-connect until Connect or Watch. */
  const stopped = useRef(false);

  const system = (message: string) => setText((t) => appendSystem(t, message, new Date()));

  async function open(port: SerialPortHandle) {
    if (connection.current || opening.current) return;
    opening.current = true;
    setStatus({ kind: "connecting" });
    const info = portInfo(port);
    const label = describePort(info);
    try {
      connection.current = await SerialConnection.open(
        port,
        baudRateFor(info, PROJECTS),
        (chunk) => setText((t) => appendText(t, chunk, new Date())),
        (error) => {
          connection.current = null;
          system(`Disconnected from ${label}${error ? `: ${errorMessage(error)}` : ""}`);
          if (armed.current) {
            setStatus({ kind: "waiting" });
            void autoConnect();
          } else {
            setStatus({ kind: "idle" });
          }
        },
      );
      rememberPort(info);
      setStatus({ kind: "connected", port: label });
      system(`Connected to ${label}`);
    } catch (err) {
      system(`Could not open ${label}: ${errorMessage(err)}`);
      setStatus({ kind: armed.current ? "waiting" : "idle" });
    } finally {
      opening.current = false;
    }
  }

  /** Opens an allowed, plugged-in console port, if there is one; otherwise waits for one to appear. */
  async function autoConnect() {
    if (!supported || !armed.current || connection.current || opening.current) return;
    const filters = autoFilters();
    const port = (await permittedPorts()).find((p) => matchesAny(portInfo(p), filters));
    if (port) await open(port);
    // Waiting only makes sense for a port picked before: Chrome reopens only those without asking.
    else if (!connection.current && !opening.current) setStatus({ kind: lastPort() ? "waiting" : "idle" });
  }

  // Visiting the Console view arms auto-connect.
  useEffect(() => {
    if (active && supported && !armed.current && !stopped.current) {
      armed.current = true;
      void autoConnect();
    }
  }, [active]);

  // A board plugged in or back from a reset.
  useEffect(() => {
    if (!supported) return;
    return onPortConnected((port) => {
      if (armed.current && !connection.current && matchesAny(portInfo(port), autoFilters())) void open(port);
    });
  }, []);

  // Close the port when the page goes away.
  useEffect(() => () => void connection.current?.close(), []);

  async function connect(filters?: PortMatch[]) {
    if (!supported) return;
    armed.current = true;
    stopped.current = false;
    try {
      const port = await requestPort(filters);
      if (connection.current) {
        if (connection.current.port === port) return;
        await disconnectCurrent();
      }
      await open(port);
    } catch (err) {
      if (err instanceof DOMException && err.name === "NotFoundError") {
        if (!connection.current) setStatus({ kind: "waiting" });
        return;
      }
      system(`Could not connect: ${errorMessage(err)}`);
    }
  }

  async function watch(filters: PortMatch[]) {
    if (!supported) return;
    armed.current = true;
    stopped.current = false;
    if (connection.current) return;
    const known = [...filters, ...autoFilters()];
    const port = (await permittedPorts()).find((p) => matchesAny(portInfo(p), known));
    if (port) return open(port);
    // A port picked before comes back on its own once the board has started; only ask when there is none.
    if (lastPort()) {
      setStatus({ kind: "waiting" });
      return;
    }
    return connect(filters.length ? filters : consoleFilters(PROJECTS));
  }

  async function connectPermitted(filters: PortMatch[]): Promise<boolean> {
    if (!supported || stopped.current) return false;
    if (connection.current) return true;
    const port = (await permittedPorts()).find((p) => matchesAny(portInfo(p), filters));
    if (!port) return false;
    armed.current = true;
    await open(port);
    return !!connection.current;
  }

  async function disconnectCurrent() {
    const current = connection.current;
    connection.current = null;
    if (current) {
      await current.close();
      system(`Disconnected from ${describePort(portInfo(current.port))}`);
    }
  }

  async function disconnect() {
    armed.current = false;
    stopped.current = true;
    await disconnectCurrent();
    setStatus({ kind: "idle" });
  }

  return {
    status,
    text,
    connect,
    connectPermitted,
    link: () => connection.current?.link ?? null,
    watch,
    disconnect,
    clear: () => setText(EMPTY_TEXT),
  };
}

export function ConsoleView({ console: c, hidden }: { console: SerialConsole; hidden: boolean }) {
  const [showAll, setShowAll] = useState(false);
  const [timestamps, setTimestamps] = useState(true);
  const output = useRef<HTMLPreElement>(null);
  const stick = useRef(true);
  const { status, text } = c;
  const filters = consoleFilters(PROJECTS);

  // Follow new output while the view is scrolled to the bottom.
  useLayoutEffect(() => {
    const el = output.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [text, timestamps, hidden]);

  function onScroll() {
    const el = output.current;
    if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
  }

  function save() {
    const blob = new Blob([formatText(text, timestamps)], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `console-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }

  if (status.kind === "unsupported") {
    return (
      <section class="card error" hidden={hidden}>
        <h2>This browser can't open serial ports</h2>
        <p>
          The console uses Web Serial, which only Chromium-based browsers (Chrome, Edge, Opera) support, over
          HTTPS or from <code>localhost</code>.
        </p>
      </section>
    );
  }

  const connected = status.kind === "connected";
  const empty = text.lines.length === 0 && !text.partial;

  return (
    <section class="card console" hidden={hidden}>
      <h2>Console</h2>
      <p class="muted">
        Shows the output of a running board's serial console. Once a port has been picked, the page reconnects
        to it on its own, also after the board resets.
      </p>
      <div class="console-bar">
        {connected ? (
          <button onClick={() => void c.disconnect()}>Disconnect</button>
        ) : (
          <button
            class="primary"
            disabled={status.kind === "connecting"}
            onClick={() => void c.connect(showAll || filters.length === 0 ? undefined : filters)}
          >
            {status.kind === "connecting" ? "Connecting…" : "Connect"}
          </button>
        )}
        <span class={`console-status ${status.kind}`}>{statusLabel(status)}</span>
        <span class="spacer" />
        <label class="check">
          <input
            type="checkbox"
            checked={showAll}
            onChange={(e) => setShowAll((e.currentTarget as HTMLInputElement).checked)}
          />
          Show all serial ports
        </label>
        <label class="check">
          <input
            type="checkbox"
            checked={timestamps}
            onChange={(e) => setTimestamps((e.currentTarget as HTMLInputElement).checked)}
          />
          Timestamps
        </label>
        <button onClick={c.clear} disabled={empty}>
          Clear
        </button>
        <button onClick={save} disabled={empty}>
          Save log
        </button>
      </div>
      <pre class="log console-output" ref={output} onScroll={onScroll}>
        {empty
          ? "Nothing yet."
          : [
              ...text.lines.map((l) => (
                <div class={l.system ? "system" : undefined}>{formatLine(l, timestamps)}</div>
              )),
              text.partial && (
                <div>{formatLine({ ...text.partial, text: cleanLine(text.partial.text) }, timestamps)}</div>
              ),
            ]}
      </pre>
    </section>
  );
}

function statusLabel(status: ConsoleStatus): string {
  switch (status.kind) {
    case "connected":
      return `Connected to ${status.port}`;
    case "connecting":
      return "Connecting…";
    case "waiting":
      return "Waiting for the board…";
    default:
      return "Not connected";
  }
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
