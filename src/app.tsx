import type { ComponentChildren } from "preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import { ConsoleView, useSerialConsole } from "./console";
import { compatibility, matchProjects } from "./detect";
import { DfuDevice, webUsbSupported, type FlashProgress, type LogFn } from "./dfu/device";
import { describeLayout, formatAddress, formatBytes } from "./dfu/layout";
import { checkFit, checkImage, loadFirmwareFile, parseAddress, type FirmwareImage } from "./firmware";
import { DEFAULT_FLASH_ADDRESS, PROJECTS, findProject, type FlashMode } from "./projects";
import { consoleFilters } from "./serial/filters";

const CUSTOM = "custom";

type LogLine = { level: "info" | "warning" | "error"; message: string; time: string };
type FlashState =
  | { kind: "idle" }
  | { kind: "busy"; progress: FlashProgress }
  | { kind: "done"; startConfirmed: boolean }
  | { kind: "failed"; message: string };

type View = "flash" | "console";

/** The view in the URL (`#console`), so it can be linked and survives a reload. */
function viewFromHash(): View {
  return location.hash === "#console" ? "console" : "flash";
}

const PHASE_LABEL: Record<FlashProgress["phase"], string> = {
  erase: "Erasing",
  write: "Writing",
  start: "Starting firmware",
};

export function App() {
  const [view, setView] = useState<View>(viewFromHash);
  const serial = useSerialConsole(view === "console");
  const [projectId, setProjectId] = useState("");
  const [variantId, setVariantId] = useState("");
  const [image, setImage] = useState<FirmwareImage | null>(null);
  const [addressText, setAddressText] = useState(formatAddress(DEFAULT_FLASH_ADDRESS));
  const [device, setDevice] = useState<DfuDevice | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [mismatchAck, setMismatchAck] = useState(false);
  const [flash, setFlash] = useState<FlashState>({ kind: "idle" });
  const [log, setLog] = useState<LogLine[]>([]);

  const project = findProject(projectId);
  const variant = project?.variants.find((v) => v.id === variantId) ?? project?.variants[0];
  const busy = flash.kind === "busy";

  const addLog = (level: LogLine["level"], message: string) =>
    setLog((l) => [...l, { level, message, time: new Date().toLocaleTimeString() }]);
  const libLog: LogFn = (level, message) => addLog(level, message);

  useEffect(() => {
    const onHash = () => setView(viewFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  function showView(next: View) {
    if (next === view) return;
    history.pushState(null, "", next === "console" ? "#console" : location.pathname + location.search);
    setView(next);
  }

  /** After flashing: watch the new firmware's console in the Console view. */
  function onWatchConsole() {
    showView("console");
    void serial.watch(variant?.console?.filters ?? consoleFilters(PROJECTS));
  }

  // Follow the project's flash address and first variant when the project changes.
  useEffect(() => {
    setVariantId(project?.variants[0]?.id ?? "");
    setAddressText(formatAddress(project?.flashAddress ?? DEFAULT_FLASH_ADDRESS));
    setMismatchAck(false);
    setFlash({ kind: "idle" });
  }, [projectId]);

  // Forget the device when it is unplugged (or resets into the new firmware).
  useEffect(() => {
    if (!webUsbSupported()) return;
    const onDisconnect = (e: USBConnectionEvent) => {
      setDevice((d) => {
        if (d && e.device === d.usb) {
          addLog("info", "Device disconnected.");
          return null;
        }
        return d;
      });
    };
    navigator.usb.addEventListener("disconnect", onDisconnect);
    return () => navigator.usb.removeEventListener("disconnect", onDisconnect);
  }, []);

  const address = parseAddress(addressText);
  const imageFindings = useMemo(() => (image ? checkImage(image.name, image.data) : null), [image]);
  const fitFindings =
    device && image && address !== null ? checkFit(device.info.layout, address, image.data.byteLength) : null;
  const compat = device ? compatibility(project, device.info.layout) : null;
  const detected = device ? matchProjects(device.info.layout) : [];

  // A custom target is the user's call; for a known project, flashing another chip needs a deliberate confirmation.
  const needsAck = !!compat && compat.kind !== "match" && !!project;

  // Each step opens once the ones before it are complete. Step 4 stays open after flashing, when the board has
  // reset into the new firmware and is gone.
  const boardDone = !!projectId;
  const firmwareDone = !!image && imageFindings?.errors.length === 0;
  const connectDone = !!device && (!needsAck || mismatchAck);
  const firmwareOpen = boardDone;
  const connectOpen = firmwareOpen && firmwareDone;
  const flashOpen = (connectOpen && connectDone) || flash.kind !== "idle";
  const canFlash =
    connectOpen && connectDone && address !== null && (fitFindings?.errors.length ?? 0) === 0 && !busy;

  async function onFile(e: Event) {
    const file = (e.currentTarget as HTMLInputElement).files?.[0];
    if (!file) return;
    try {
      const img = await loadFirmwareFile(file);
      setImage(img);
      setFlash({ kind: "idle" });
      addLog("info", `Loaded ${img.name} (${formatBytes(img.data.byteLength)}, sha256 ${img.sha256}).`);
    } catch (err) {
      addLog("error", `Could not read ${file.name}: ${String(err)}`);
    }
  }

  async function onConnect() {
    setConnecting(true);
    try {
      await device?.close();
      const d = await DfuDevice.request(libLog);
      setDevice(d);
      setMismatchAck(false);
      setFlash({ kind: "idle" });
      const found = matchProjects(d.info.layout);
      addLog(
        "info",
        `Connected to ${d.info.product || "DFU device"} (${describeLayout(d.info.layout)}): ${
          found.length ? `looks like ${found.map((p) => p.name).join(" or ")}` : "no known board"
        }.`,
      );
      if (!project && found.length === 1) setProjectId(found[0]!.id);
    } catch (err) {
      // The user closing the chooser is not an error worth shouting about.
      if (err instanceof DOMException && err.name === "NotFoundError") addLog("info", "No device selected.");
      else addLog("error", `Could not connect: ${errorMessage(err)}`);
    } finally {
      setConnecting(false);
    }
  }

  async function onFlash() {
    if (!device || !image || address === null) return;
    addLog("info", `Flashing ${image.name} at ${formatAddress(address)}…`);
    setFlash({ kind: "busy", progress: { phase: "erase", done: 0, total: 1 } });
    try {
      const result = await device.flash(image.data, address, (progress) =>
        setFlash({ kind: "busy", progress }),
      );
      setFlash({ kind: "done", startConfirmed: result.startConfirmed });
      addLog(
        "info",
        result.startConfirmed
          ? "Done: the board is starting the new firmware."
          : "Written. The board dropped off USB while starting the new firmware, which is normal for the ST bootloader.",
      );
    } catch (err) {
      setFlash({ kind: "failed", message: errorMessage(err) });
      addLog("error", `Flashing failed: ${errorMessage(err)}`);
    }
  }

  if (!webUsbSupported()) {
    return (
      <main>
        <Header />
        <section class="card error">
          <h2>This browser can't flash boards</h2>
          <p>
            Flashing uses WebUSB, which only Chromium-based browsers (Chrome, Edge, Opera, Brave) support. The
            page must also be served over HTTPS or from <code>localhost</code>.
          </p>
        </section>
        <Footer />
      </main>
    );
  }

  return (
    <main class={view === "console" ? "wide" : undefined}>
      <Header />
      <nav class="tabs" role="tablist">
        <button role="tab" aria-selected={view === "flash"} onClick={() => showView("flash")}>
          Flash
        </button>
        <button role="tab" aria-selected={view === "console"} onClick={() => showView("console")}>
          Console
          {serial.status.kind === "connected" && <span class="dot" title="Connected" />}
        </button>
      </nav>

      <ConsoleView console={serial} hidden={view !== "console"} />

      <div hidden={view !== "flash"}>
        <Step n={1} title="Board" open={true} done={boardDone}>
          <div class="row">
            <label>
              Project
              <select
                value={projectId}
                disabled={busy}
                onChange={(e) => setProjectId((e.currentTarget as HTMLSelectElement).value)}
              >
                <option value="">Select a board…</option>
                {PROJECTS.map((p) => (
                  <option value={p.id}>{p.name}</option>
                ))}
                <option value={CUSTOM}>Other STM32 (custom)</option>
              </select>
            </label>
            {project && project.variants.length > 1 && (
              <label>
                Variant
                <select
                  value={variantId}
                  disabled={busy}
                  onChange={(e) => setVariantId((e.currentTarget as HTMLSelectElement).value)}
                >
                  {project.variants.map((v) => (
                    <option value={v.id}>{v.label}</option>
                  ))}
                </select>
              </label>
            )}
          </div>
          {variant && <FlashModeSteps mode={variant.flashMode} />}
        </Step>

        <Step n={2} title="Firmware" open={firmwareOpen} done={firmwareDone}>
          <p class="muted">
            Choose a <code>.bin</code> file (a release download or your own build). Firmware from releases is
            coming soon.
          </p>
          <input type="file" accept=".bin,application/octet-stream" disabled={busy} onChange={onFile} />
          {image && (
            <dl class="facts">
              <dt>File</dt>
              <dd>{image.name}</dd>
              <dt>Size</dt>
              <dd>{formatBytes(image.data.byteLength)}</dd>
              <dt>SHA-256</dt>
              <dd>
                <code class="hash">{image.sha256}</code>
              </dd>
            </dl>
          )}
          <Findings errors={imageFindings?.errors} warnings={imageFindings?.warnings} />
        </Step>

        <Step n={3} title="Connect" open={connectOpen} done={connectDone}>
          <p class="muted">
            With the board in flash mode, connect and pick it from the list. ST's bootloader shows up as{" "}
            <strong>DFU in FS Mode</strong> or <strong>STM32 BOOTLOADER</strong>.
          </p>
          <button onClick={onConnect} disabled={connecting || busy}>
            {connecting ? "Connecting…" : device ? "Reconnect" : "Connect"}
          </button>
          {device && (
            <>
              <dl class="facts">
                <dt>Device</dt>
                <dd>
                  {device.info.product || "DFU device"}
                  {device.info.serial && <span class="muted"> · {device.info.serial}</span>}
                </dd>
                <dt>Flash</dt>
                <dd>{describeLayout(device.info.layout)}</dd>
                <dt>Detected</dt>
                <dd>
                  {detected.length ? detected.map((p) => p.name).join(", ") : "No known board uses this chip"}
                </dd>
              </dl>
              {compat?.kind === "mismatch" && (
                <div class="notice warning">
                  This looks like a <strong>{compat.detected.map((p) => p.name).join(" or ")}</strong>
                  {project ? `, not a ${project.name}` : ""}.{" "}
                  {compat.detected.map((p) => (
                    <button class="link" onClick={() => setProjectId(p.id)} disabled={busy}>
                      Switch to {p.name}
                    </button>
                  ))}
                </div>
              )}
              {compat?.kind === "unknown" && project && (
                <div class="notice warning">The connected board does not look like a {project.name}.</div>
              )}
              {needsAck && (
                <label class="check">
                  <input
                    type="checkbox"
                    checked={mismatchAck}
                    disabled={busy}
                    onChange={(e) => setMismatchAck((e.currentTarget as HTMLInputElement).checked)}
                  />
                  I know what I'm doing: flash this device anyway
                </label>
              )}
              <details class="raw">
                <summary>Bootloader details</summary>
                <code>{device.info.layout.descriptor}</code>
                <div>Transfer size: {device.info.transferSize} bytes</div>
              </details>
            </>
          )}
        </Step>

        <Step n={4} title="Flash" open={flashOpen} done={flash.kind === "done"}>
          <details class="advanced">
            <summary>Advanced</summary>
            <label>
              Flash address
              <input
                type="text"
                value={addressText}
                disabled={busy}
                spellcheck={false}
                onInput={(e) => setAddressText((e.currentTarget as HTMLInputElement).value)}
              />
            </label>
          </details>
          <Findings
            warnings={[...(project?.warnings ?? []), ...(fitFindings?.warnings ?? [])]}
            errors={fitFindings?.errors}
          />
          {address === null && (
            <div class="notice error">Enter the flash address in hex, e.g. 0x08000000.</div>
          )}
          <button class="primary" onClick={onFlash} disabled={!canFlash}>
            {busy ? "Flashing…" : "Flash"}
          </button>
          {flash.kind === "busy" && <Progress progress={flash.progress} />}
          {flash.kind === "done" && (
            <div class="notice ok">
              Done. The board is running the new firmware; to flash again, put it back in the bootloader and
              reconnect.
            </div>
          )}
          {flash.kind === "failed" && <div class="notice error">Flashing failed: {flash.message}</div>}
        </Step>

        <Step n={5} title="Watch the console (optional)" open={flash.kind === "done"} done={false}>
          <p class="muted">
            See the new firmware start: opens the Console view and connects to the board's serial console once
            it has restarted. The first time, pick the board's port from the list
            {variant?.console
              ? ""
              : " (this board has no console configured, so every serial port is listed)"}
            .
          </p>
          <button onClick={onWatchConsole}>Watch the console</button>
        </Step>

        <section class="card">
          <h2>Log</h2>
          <pre class="log">
            {log.length === 0
              ? "Nothing yet."
              : log.map((l) => <div class={l.level}>{`[${l.time}] ${l.message}`}</div>)}
          </pre>
        </section>
      </div>

      <Footer />
    </main>
  );
}

function Header() {
  return (
    <header>
      <img class="brand-icon" src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" width={44} height={44} />
      <div>
        <h1>Firmware Flasher</h1>
        <p class="muted">Flash Far North Technologies boards from your browser over USB.</p>
      </div>
    </header>
  );
}

/** The build the page comes from, for bug reports. */
function Footer() {
  return (
    <footer class="muted">
      v{__APP_VERSION__} · {__GIT_COMMIT__}
    </footer>
  );
}

/** A numbered step. Until it opens it shows only its title; its contents stay mounted (hidden), so state such as
 *  the chosen file survives an earlier step being changed. */
function Step(props: {
  n: number;
  title: string;
  open: boolean;
  done: boolean;
  children: ComponentChildren;
}) {
  const { n, title, open, done, children } = props;
  return (
    <section class={open ? "card" : "card locked"} aria-disabled={!open}>
      <h2>
        <span class={done && open ? "step done" : "step"}>{done && open ? "✓" : n}</span> {title}
      </h2>
      <div hidden={!open}>{children}</div>
    </section>
  );
}

function FlashModeSteps({ mode }: { mode: FlashMode }) {
  const items = mode.steps.map((step) => <li>{withCode(step)}</li>);
  return (
    <div class="flash-mode">
      <h3>Put it in flash mode</h3>
      {mode.ordered ? <ol>{items}</ol> : <ul>{items}</ul>}
      {mode.notes?.map((note) => (
        <p class="muted">{withCode(note)}</p>
      ))}
    </div>
  );
}

/** Renders `code` spans in config text. */
function withCode(text: string) {
  return text.split("`").map((part, i) => (i % 2 === 1 ? <code>{part}</code> : part));
}

function Findings({ errors = [], warnings = [] }: { errors?: string[]; warnings?: string[] }) {
  if (errors.length === 0 && warnings.length === 0) return null;
  return (
    <>
      {errors.map((m) => (
        <div class="notice error">{m}</div>
      ))}
      {warnings.map((m) => (
        <div class="notice warning">{m}</div>
      ))}
    </>
  );
}

function Progress({ progress }: { progress: FlashProgress }) {
  const pct = progress.total > 0 ? Math.min(100, Math.round((progress.done / progress.total) * 100)) : 0;
  return (
    <div class="progress">
      <div class="progress-label">
        {PHASE_LABEL[progress.phase]}
        {progress.phase !== "start" && ` · ${formatBytes(progress.done)} of ${formatBytes(progress.total)}`}
      </div>
      <progress max={100} value={pct} />
    </div>
  );
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
