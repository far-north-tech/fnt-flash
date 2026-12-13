// Console output as lines: text arrives in arbitrary chunks, lines end at "\n".

export interface ConsoleLine {
  /** When the line's first character arrived. */
  time: Date;
  text: string;
  /** A message from the page (connected, disconnected), not from the board. */
  system?: boolean;
}

export interface ConsoleText {
  lines: ConsoleLine[];
  /** The line still being received (no "\n" yet). */
  partial: ConsoleLine | null;
}

export const EMPTY_TEXT: ConsoleText = { lines: [], partial: null };

/** Lines kept; older ones are dropped. */
export const MAX_LINES = 5000;

// CSI escape sequences (colours, cursor moves): a terminal would act on them, the page just drops them.
const ANSI_CSI = /\x1b\[[0-?]*[ -/]*[@-~]/g;

export function cleanLine(text: string): string {
  return text.replace(ANSI_CSI, "").replace(/\r/g, "");
}

/** Adds a received chunk: completes the partial line and any lines the chunk ends. */
export function appendText(state: ConsoleText, chunk: string, now: Date, max = MAX_LINES): ConsoleText {
  const parts = chunk.split("\n");
  const added: ConsoleLine[] = [];
  let partial = state.partial;
  parts.forEach((part, i) => {
    const text = (partial?.text ?? "") + part;
    const time = partial?.time ?? now;
    if (i < parts.length - 1) {
      added.push({ time, text: cleanLine(text) });
      partial = null;
    } else {
      partial = text ? { time, text } : null;
    }
  });
  return { lines: added.length ? trim([...state.lines, ...added], max) : state.lines, partial };
}

/** Adds a page message on its own line, ending any partial line first. */
export function appendSystem(state: ConsoleText, text: string, now: Date, max = MAX_LINES): ConsoleText {
  const lines = state.partial
    ? [...state.lines, { ...state.partial, text: cleanLine(state.partial.text) }]
    : state.lines;
  return { lines: trim([...lines, { time: now, text, system: true }], max), partial: null };
}

function trim(lines: ConsoleLine[], max: number): ConsoleLine[] {
  return lines.length > max ? lines.slice(lines.length - max) : lines;
}

/** `HH:MM:SS.mmm`, local time. */
export function formatTime(time: Date): string {
  const pad = (n: number, width = 2) => String(n).padStart(width, "0");
  return `${pad(time.getHours())}:${pad(time.getMinutes())}:${pad(time.getSeconds())}.${pad(time.getMilliseconds(), 3)}`;
}

export function formatLine(line: ConsoleLine, timestamps: boolean): string {
  const text = line.system ? `-- ${line.text} --` : line.text;
  return timestamps ? `[${formatTime(line.time)}] ${text}` : text;
}

/** The whole console as text, for saving. */
export function formatText(state: ConsoleText, timestamps: boolean): string {
  const lines = state.partial
    ? [...state.lines, { ...state.partial, text: cleanLine(state.partial.text) }]
    : state.lines;
  return lines.map((l) => formatLine(l, timestamps) + "\n").join("");
}
