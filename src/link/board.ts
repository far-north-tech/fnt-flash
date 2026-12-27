// Adapter over the fnt-link host library: only src/link/ imports it. fnt-link shares the running firmware's serial
// console with the console text, so the page's console connection (src/serial/port.ts) runs a client on every port
// it opens, and the Flash view uses that client to identify the board, send it into its ROM bootloader, or update
// it through its own bootloader.

import { Command, LinkClient, LinkError, Status, type DeviceInfo } from "@far-north-tech/fnt-link";
import type { Project, Variant } from "../projects";

export type { DeviceInfo };

/** Requests and responses on an open console port. */
export interface BoardLink {
  identify(): Promise<DeviceInfo>;
  enterBootloader(): Promise<void>;
  /** Transfers an update image; the firmware installs it at its next reset (`reset`). */
  update(image: Uint8Array, onProgress: (done: number, total: number) => void): Promise<void>;
  reset(): Promise<void>;
  /** Fails the outstanding request; called when the port closes. */
  close(): void;
}

/**
 * A client on a port the caller reads: it is fed every received byte, writes frames with `write`, and passes the
 * console text (everything that isn't a frame) to `onText`.
 */
export function createLink(
  write: (bytes: Uint8Array) => Promise<void>,
  onText: (bytes: Uint8Array) => void,
): BoardLink & { receive(bytes: Uint8Array): void } {
  // Two tries: a board that doesn't speak fnt-link should not keep the user waiting long.
  const client = new LinkClient({ write }, { onText, retries: 1 });
  return {
    receive: (bytes) => client.receive(bytes),
    identify: () => client.identify(),
    enterBootloader: () => client.enterBootloader(),
    update: (image, onProgress) => client.update(image, { onProgress }),
    reset: () => client.reset(),
    close: () => client.close(),
  };
}

/** What the running firmware said about itself, matched against the configured boards. */
export interface BoardIdentity {
  info: DeviceInfo;
  /** The configured board whose `id`, or a former one, is the firmware's `project`, if any. */
  project?: Project;
  /** The project's variant whose `id` is the firmware's `variant`; the only variant when the firmware gives none. */
  variant?: Variant;
}

export function matchBoard(info: DeviceInfo, projects: Project[]): BoardIdentity {
  const project = projects.find((p) => p.id === info.project || p.formerIds?.includes(info.project));
  if (!project) return { info };
  const variant =
    info.variant !== undefined
      ? project.variants.find((v) => v.id === info.variant)
      : project.variants.length === 1
        ? project.variants[0]
        : undefined;
  return { info, project, ...(variant ? { variant } : {}) };
}

/** The hardware's version, from the project key `x_board`; undefined when the firmware doesn't report one. */
export function boardVersion(info: DeviceInfo): string | undefined {
  return info.entries["x_board"] || undefined;
}

/** Whether two answers came from different boards, by serial number. False when either gives none: no way to tell. */
export function isOtherBoard(before: DeviceInfo, after: DeviceInfo): boolean {
  return !!before.serial && !!after.serial && before.serial !== after.serial;
}

/** Whether the firmware can start its ROM bootloader on request. Firmware behind its own bootloader can't. */
export function canEnterBootloader(info: DeviceInfo): boolean {
  return info.commands.includes(Command.ENTER_BOOTLOADER);
}

/** Whether the firmware takes updates over the link (into its own bootloader's download slot, for example). */
export function canUpdate(info: DeviceInfo): boolean {
  return info.update !== undefined;
}

/** Problems with an update file for this firmware, before sending it. The firmware checks the rest itself. */
export function checkUpdateImage(info: DeviceInfo, size: number): string[] {
  if (!info.update) return ["This firmware doesn't take updates over USB."];
  if (size === 0) return ["The file is empty."];
  if (size > info.update.capacity)
    return [`The file is ${size} bytes; this firmware takes at most ${info.update.capacity}.`];
  return [];
}

const STATUS_REASONS: Record<number, string> = {
  [Status.BUSY]: "the board is busy (copying, for example); try again when it has finished",
  [Status.TOO_LARGE]: "the file is too large for this board",
  [Status.REJECTED]: "the file isn't a valid update for this board",
  [Status.NOT_NEWER]: "the board already runs this version or a newer one, and only installs newer firmware",
  [Status.STORAGE_ERROR]: "the board could not store the update",
  [Status.VERIFY_FAILED]: "the update was damaged on the way: try again",
};

/** A message for people about a failed request. Device messages are untrusted: callers show them as text. */
export function describeLinkError(err: unknown): string {
  if (!(err instanceof LinkError)) return err instanceof Error ? err.message : String(err);
  switch (err.kind) {
    case "timeout":
      return "the firmware didn't answer (it may not support fnt-link, or be too old)";
    case "closed":
      return "the port closed";
    case "incompatible":
      return `the firmware speaks an incompatible version of fnt-link (${err.message})`;
    case "unsupported":
      return "the firmware doesn't support this";
    case "status": {
      // A sentence for the statuses people meet, then the device's own message when it sent one
      const reason = STATUS_REASONS[err.status ?? -1];
      if (!reason) return `the firmware refused: ${err.message}`;
      return err.deviceMessage ? `${reason} (the board says: ${err.deviceMessage})` : reason;
    }
    default:
      return err.message;
  }
}
