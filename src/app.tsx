import type { ComponentChildren } from "preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import { ConsoleView, useSerialConsole } from "./console";
import { compatibility, matchProjects } from "./detect";
import { DfuDevice, webUsbSupported, type FlashProgress, type LogFn } from "./dfu/device";
import { describeLayout, formatAddress, formatBytes } from "./dfu/layout";
import { checkFit, checkImage, loadFirmwareFile, parseAddress, type FirmwareImage } from "./firmware";
import {
  boardVersion,
  canEnterBootloader,
  canUpdate,
  checkUpdateImage,
  describeLinkError,
  isOtherBoard,
  matchBoard,
  type BoardIdentity,
  type BoardLink,
  type DeviceInfo,
} from "./link/board";
import { DEFAULT_FLASH_ADDRESS, PROJECTS, findProject } from "./projects";
import { consoleFilters } from "./serial/filters";
import { webSerialSupported } from "./serial/port";

const CUSTOM = "custom";

type LogLine = { level: "info" | "warning" | "error"; message: string; time: string };
type FlashState =
  | { kind: "idle" }
  | { kind: "busy"; progress: FlashProgress }
  | { kind: "done"; startConfirmed: boolean; installed?: { version: string; changed: boolean } }
  /** An update sent over fnt-link: the board is restarting to install it. `from` is what it ran before. */
  | { kind: "installing"; from: DeviceInfo }
  /** Another board answered after the restart, so the update's result isn't known. */
  | { kind: "unconfirmed" }
  | { kind: "failed"; message: string };

/** Asking the running firmware what it is (fnt-link IDENTIFY), and sending it into its ROM bootloader. */
type Detection =
  | { kind: "idle" }
  | { kind: "busy" }
  | {
      kind: "found";
      identity: BoardIdentity;
      link: BoardLink;
      bootloader: "idle" | "busy" | "requested";
      /** Serial number of the board this one was mistaken for: the page reconnected to another board. */
      insteadOf?: string;
    }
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
  const [detection, setDetection] = useState<Detection>({ kind: "idle" });
  const [log, setLog] = useState<LogLine[]>([]);

  const project = findProject(projectId);
  const variant = project?.variants.find((v) => v.id === variantId) ?? project?.variants[0];
  const busy = flash.kind === "busy" || flash.kind === "installing";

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

  /** Selects a project, and its first variant unless another is given; follows its flash address. */
  function selectProject(id: string, nextVariantId?: string) {
    const next = findProject(id);
    setProjectId(id);
    setVariantId(nextVariantId ?? next?.variants[0]?.id ?? "");
    if (id === projectId) return;
    setAddressText(formatAddress(next?.flashAddress ?? DEFAULT_FLASH_ADDRESS));
    setMismatchAck(false);
    setFlash({ kind: "idle" });
  }

  /** Opens the board's console port (the picker, the first time) and asks its firmware what it is. */
  async function onDetect() {
    const previous = detection;
    setDetection({ kind: "busy" });
    if (!serial.link()) {
      const filters = consoleFilters(PROJECTS);
      await serial.connect(filters.length ? filters : undefined);
    }
    if (!serial.link()) {
      setDetection(previous);
      addLog("info", "No serial port selected.");
      return;
    }
    await identifyOpenPort();
  }

  /** Opens the port picker to switch to another board; cancelling it, or picking the same one, changes nothing. */
  async function onChooseBoard() {
    const previous = detection;
    const before = serial.link();
    setDetection({ kind: "busy" });
    const filters = consoleFilters(PROJECTS);
    await serial.connect(filters.length ? filters : undefined);
    const link = serial.link();
    if (link && link === before) {
      setDetection(previous);
      return;
    }
    setFlash({ kind: "idle" }); // The last result was the other board's
    if (!link) {
      setDetection({ kind: "idle" });
      addLog("error", "Could not connect to the board.");
      return;
    }
    await identifyOpenPort();
  }

  /** Closes the board's port, so other programs can use it. The selected board and file stay. */
  async function onDisconnectBoard() {
    setDetection({ kind: "idle" });
    setFlash({ kind: "idle" });
    await serial.disconnect();
    addLog("info", "Disconnected from the board.");
  }

  /** Asks the firmware on the open console port what it is, and selects that board. `expected` is the board that
   *  was there before a reconnect: ports of the same kind look alike, so another board may have been opened. */
  async function identifyOpenPort(expected?: DeviceInfo) {
    const link = serial.link();
    if (!link) return;
    setDetection({ kind: "busy" });
    try {
      const identity = matchBoard(await link.identify(), PROJECTS);
      const { info, project: found, variant: foundVariant } = identity;
      const other = !!expected && isOtherBoard(expected, info);
      setDetection({
        kind: "found",
        identity,
        link,
        bootloader: "idle",
        ...(other ? { insteadOf: expected.serial } : {}),
      });
      const board = boardVersion(info);
      addLog(
        "info",
        `The firmware says: ${info.project}${info.variant ? ` (${info.variant})` : ""} ${info.version}${board ? `, board version ${board}` : ""}.`,
      );
      if (other) {
        addLog("warning", `This is another board: serial ${info.serial}, not ${expected.serial} as before.`);
      }
      if (found) selectProject(found.id, foundVariant?.id);
      // Back from installing an update: did the bootloader install it?
      setFlash((f) => {
        if (f.kind !== "installing") return f;
        // Compared with the updated board itself: the user may have picked another one with Detect again
        if (isOtherBoard(f.from, info)) return { kind: "unconfirmed" };
        const changed = info.version !== f.from.version;
        addLog(
          changed ? "info" : "error",
          changed
            ? `Updated: the board is running ${info.version}.`
            : `The board is still running ${info.version}: its bootloader didn't install the update.`,
        );
        return { kind: "done", startConfirmed: true, installed: { version: info.version, changed } };
      });
    } catch (err) {
      setDetection({ kind: "failed", message: describeLinkError(err) });
      addLog("error", `Could not identify the board: ${describeLinkError(err)}`);
    }
  }

  // On load: a board whose port the user allowed before, plugged in and running, is identified without a click.
  // Only ports of configured consoles: no requests to unrelated serial devices.
  useEffect(() => {
    const filters = consoleFilters(PROJECTS);
    if (!webSerialSupported() || filters.length === 0) return;
    void (async () => {
      if (await serial.connectPermitted(filters)) await identifyOpenPort();
    })();
  }, []);

  // A board identified before whose port comes back (after flashing, or a reset) is identified again, so the
  // installed version shown is the one now running.
  useEffect(() => {
    if (serial.status.kind === "connected" && detection.kind === "found" && !liveLink)
      void identifyOpenPort(detection.identity.info);
  }, [serial.status.kind]);

  /** Asks the running firmware to start the ROM bootloader; the user then connects to it in step 3. */
  async function onEnterBootloader() {
    if (detection.kind !== "found") return;
    setDetection({ ...detection, bootloader: "busy" });
    try {
      await detection.link.enterBootloader();
      setDetection({ ...detection, bootloader: "requested" });
      addLog("info", "The board is restarting into its bootloader. Click Connect and pick it from the list.");
    } catch (err) {
      setDetection({ ...detection, bootloader: "idle" });
      addLog("error", `Could not enter flash mode: ${describeLinkError(err)}`);
    }
  }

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

  // The identified firmware's link stays usable while its port is open; after a reset or unplug it is gone.
  const liveLink = detection.kind === "found" && serial.link() === detection.link;
  const identity = detection.kind === "found" ? detection.identity : null;
  // A detected board that takes updates through its own bootloader is updated over its serial port, not over DFU.
  // While it installs one, that holds even when the board isn't identified (its port is closed, or it didn't answer).
  const installing = flash.kind === "installing";
  const linkUpdate = installing || (!!identity && canUpdate(identity.info));

  const address = parseAddress(addressText);
  const imageFindings = useMemo(() => {
    if (!image) return null;
    // An update file is the firmware's own format: it checks the file itself.
    if (linkUpdate) {
      return { errors: identity ? checkUpdateImage(identity.info, image.data.byteLength) : [], warnings: [] };
    }
    return checkImage(image.name, image.data);
  }, [image, linkUpdate, identity]);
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
  const connectDone = linkUpdate ? liveLink : !!device && (!needsAck || mismatchAck);
  const firmwareOpen = boardDone;
  const connectOpen = firmwareOpen && firmwareDone;
  const flashOpen = (connectOpen && connectDone) || flash.kind !== "idle";
  const canFlash = linkUpdate
    ? connectOpen && connectDone && !busy
    : connectOpen && connectDone && address !== null && (fitFindings?.errors.length ?? 0) === 0 && !busy;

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
      if (!project && found.length === 1) selectProject(found[0]!.id);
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

  /** Sends the update file to the detected firmware, then restarts the board so its bootloader installs it. */
  async function onUpdate() {
    if (detection.kind !== "found" || !image) return;
    const { link, identity: detected } = detection;
    addLog("info", `Sending ${image.name} to the board…`);
    const total = image.data.byteLength;
    setFlash({ kind: "busy", progress: { phase: "write", done: 0, total } });
    try {
      await link.update(new Uint8Array(image.data), (done) =>
        setFlash({ kind: "busy", progress: { phase: "write", done, total } }),
      );
    } catch (err) {
      setFlash({ kind: "failed", message: describeLinkError(err) });
      addLog("error", `Update failed: ${describeLinkError(err)}`);
      return;
    }
    addLog("info", "Sent and checked by the board. Restarting it to install the update…");
    setFlash({ kind: "installing", from: detected.info });
    try {
      await link.reset();
    } catch (err) {
      const message = `the update is stored, but the board didn't restart (${describeLinkError(err)}). Unplug it and plug it back in to install it`;
      setFlash({ kind: "failed", message });
      addLog("error", `Update: ${message}.`);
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
    <main>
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
          {webSerialSupported() && (
            <div class="detect">
              <p class="muted">
                Plug in the board. If it is running its firmware, the site can ask it what it is and fill in
                the rest.
              </p>
              <button
                class={identity ? undefined : "primary"}
                onClick={onDetect}
                // Usable while an update installs, in case the board doesn't come back by itself, but not before
                // it has restarted: it would still give its old version
                disabled={detection.kind === "busy" || flash.kind === "busy" || (installing && liveLink)}
              >
                {detection.kind === "busy"
                  ? "Detecting…"
                  : identity || installing
                    ? "Detect again"
                    : "Detect board"}
              </button>
              {serial.status.kind === "connected" && (
                <>
                  {" "}
                  <button onClick={onChooseBoard} disabled={detection.kind === "busy" || busy}>
                    Choose another board
                  </button>{" "}
                  <button onClick={onDisconnectBoard} disabled={detection.kind === "busy" || busy}>
                    Disconnect
                  </button>
                </>
              )}
              {identity && <Identity identity={identity} />}
              {detection.kind === "found" && detection.insteadOf && (
                <div class="notice warning">
                  The page reconnected to another board: the one before had serial number{" "}
                  <code>{detection.insteadOf}</code>. Click <strong>Choose another board</strong> to switch
                  back.
                </div>
              )}
              {detection.kind === "failed" && (
                <div class="notice warning">
                  Could not identify the board: {detection.message}. Pick it below.
                </div>
              )}
            </div>
          )}
          {webSerialSupported() && (
            <p class="muted">
              {identity ? "Or change it:" : "Or pick it yourself (boards in flash mode, other firmware):"}
            </p>
          )}
          <div class="row">
            <label>
              Project
              <select
                value={projectId}
                disabled={busy}
                onChange={(e) => selectProject((e.currentTarget as HTMLSelectElement).value)}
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
        </Step>

        <Step n={2} title="Firmware" open={firmwareOpen} done={firmwareDone}>
          {linkUpdate ? (
            <p class="muted">
              Choose the firmware's update file (a release download or your own build). The board checks it
              before installing it.
            </p>
          ) : (
            <p class="muted">
              Choose a <code>.bin</code> file (a release download or your own build). Firmware from releases
              is coming soon.
            </p>
          )}
          <input
            type="file"
            accept={linkUpdate ? undefined : ".bin,application/octet-stream"}
            disabled={busy}
            onChange={onFile}
          />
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
          {linkUpdate && (
            <p class={liveLink ? "notice ok" : "notice warning"}>
              {liveLink ? "Board connected." : "Board disconnected. Detect it again in step 1."}
            </p>
          )}
          {!linkUpdate && identity && detection.kind === "found" && (
            <EnterBootloader
              identity={identity}
              live={liveLink}
              state={detection.bootloader}
              disabled={busy || !!device}
              onClick={onEnterBootloader}
            />
          )}
          {!linkUpdate && (
            <>
              <p class="muted">
                With the board in flash mode, connect and pick it from the list. ST's bootloader shows up as{" "}
                <strong>DFU in FS Mode</strong> or <strong>STM32 BOOTLOADER</strong>.
              </p>
              <button onClick={onConnect} disabled={connecting || busy}>
                {connecting ? "Connecting…" : device ? "Reconnect" : "Connect"}
              </button>
            </>
          )}
          {!linkUpdate && device && (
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
                    <button class="link" onClick={() => selectProject(p.id)} disabled={busy}>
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

        <Step n={4} title={linkUpdate ? "Update" : "Flash"} open={flashOpen} done={flash.kind === "done"}>
          {linkUpdate ? (
            <UpdateStep flash={flash} canUpdate={canFlash} onUpdate={onUpdate} />
          ) : (
            <>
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
                  Done. The board is running the new firmware; to flash again, put it back in the bootloader
                  and reconnect.
                </div>
              )}
              {flash.kind === "failed" && <div class="notice error">Flashing failed: {flash.message}</div>}
            </>
          )}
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

/** What the running firmware said about itself. Its strings are untrusted: shown as text only. */
function Identity({ identity }: { identity: BoardIdentity }) {
  const { info, project, variant } = identity;
  const board = boardVersion(info);
  return (
    <>
      <dl class="facts">
        <dt>Board</dt>
        <dd>
          {project ? project.name : info.project}
          {info.serial && ` (${info.serial})`}
        </dd>
        {board && (
          <>
            <dt>Board version</dt>
            <dd>{board}</dd>
          </>
        )}
        <dt>Firmware version</dt>
        <dd>{info.version}</dd>
      </dl>
      {!project && (
        <div class="notice warning">
          This site doesn't know the firmware's project, <code>{info.project}</code>. Pick the board below.
        </div>
      )}
      {project && info.variant && !variant && (
        <div class="notice warning">
          {project.name} has no variant <code>{info.variant}</code> here. Pick the variant below.
        </div>
      )}
    </>
  );
}

/** Step 3's shortcut: the detected firmware starts its ROM bootloader, no buttons or jumpers needed. */
function EnterBootloader(props: {
  identity: BoardIdentity;
  live: boolean;
  state: "idle" | "busy" | "requested";
  disabled: boolean;
  onClick: () => void;
}) {
  const { identity, live, state, disabled, onClick } = props;
  if (state === "requested") {
    return (
      <div class="notice ok">
        The board is restarting into its bootloader. Click <strong>Connect</strong> below and pick it.
      </div>
    );
  }
  if (!canEnterBootloader(identity.info)) {
    return (
      <p class="notice warning">
        This firmware can't start the bootloader on request
        {canUpdate(identity.info) ? " (it updates through its own bootloader)" : ""}. Put the board in flash
        mode by hand, then connect below.
      </p>
    );
  }
  return (
    <div class="detect">
      <p class="muted">The detected board can put itself in flash mode.</p>
      <button onClick={onClick} disabled={disabled || !live || state === "busy"}>
        {state === "busy" ? "Entering flash mode…" : "Enter flash mode"}
      </button>
      {!live && <p class="muted">The board's serial port has closed: detect it again first.</p>}
    </div>
  );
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

/** Step 4 for a board updated over fnt-link: send, restart, and the version it came back with. */
function UpdateStep(props: { flash: FlashState; canUpdate: boolean; onUpdate: () => void }) {
  const { flash, canUpdate: enabled, onUpdate } = props;
  return (
    <>
      <button class="primary" onClick={onUpdate} disabled={!enabled}>
        {flash.kind === "busy" ? "Sending…" : flash.kind === "installing" ? "Installing…" : "Update"}
      </button>
      {flash.kind === "busy" && <Progress progress={flash.progress} label="Sending" />}
      {flash.kind === "installing" && (
        <div class="notice">
          The board is restarting to install the update; its bootloader checks it first, which can take up to
          a minute. This page reconnects when it is back. If it doesn't, click <strong>Detect again</strong>{" "}
          in step 1.
        </div>
      )}
      {flash.kind === "done" && flash.installed?.changed && (
        <div class="notice ok">Done. The board is running {flash.installed.version}.</div>
      )}
      {flash.kind === "done" && flash.installed && !flash.installed.changed && (
        <div class="notice error">
          The board restarted but is still running {flash.installed.version}: its bootloader didn't install
          the update. Check that the file is for this board, and newer than what it runs.
        </div>
      )}
      {flash.kind === "unconfirmed" && (
        <div class="notice warning">
          The page reconnected to another board, so it can't tell whether the update was installed. Choose the
          updated board in step 1 to see its firmware version.
        </div>
      )}
      {flash.kind === "failed" && <div class="notice error">Update failed: {flash.message}</div>}
    </>
  );
}

function Progress({ progress, label }: { progress: FlashProgress; label?: string }) {
  const pct = progress.total > 0 ? Math.min(100, Math.round((progress.done / progress.total) * 100)) : 0;
  return (
    <div class="progress">
      <div class="progress-label">
        {label ?? PHASE_LABEL[progress.phase]}
        {progress.phase !== "start" && ` · ${formatBytes(progress.done)} of ${formatBytes(progress.total)}`}
      </div>
      <progress max={100} value={pct} />
    </div>
  );
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
