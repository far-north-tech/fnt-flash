# Firmware Flasher

A static web page that flashes Far North Technologies' STM32 boards from the browser over USB. No drivers or tools to
install. It talks to the STM32's built-in ROM bootloader (USB DFU, "STM32 BOOTLOADER", `0483:df11`) through
[WebUSB](https://developer.mozilla.org/en-US/docs/Web/API/WebUSB_API), using the [`dfu`](https://www.npmjs.com/package/dfu)
package (Flipper's webdfu).

## Board configuration

The boards the site knows about (name, chip, release repo, variants, flash-mode steps) come from
`src/projects.local.ts`. That file is not committed. Without it, the site uses the placeholder boards in
[`src/projects.example.ts`](src/projects.example.ts). To set it up, copy the example and describe your boards:

```sh
cp src/projects.example.ts src/projects.local.ts   # then rename EXAMPLE_PROJECTS to PROJECTS and edit
```

A deployment build needs the file too, for example written from a CI secret before `npm run build`. The deployed
page shows the configured boards to anyone who opens it.

## Using it

1. Plug in the board and click **Detect board**. If its firmware speaks [fnt-link](https://github.com/far-north-tech/fnt-link)
   over its serial console, the site asks it what it is and selects the board and variant, and shows the installed
   version. A board whose port was picked before is detected as soon as the page opens. Otherwise (blank board,
   board already in flash mode, other firmware) pick the board yourself, or **Other STM32** for anything else
   with the ROM DFU bootloader.
2. Choose a `.bin` file: a release download or your own build. A detected board that updates through its own
   bootloader (fnt-link updates) takes its firmware's update file instead, and steps 3 and 4 become **Update**:
   the site sends the file over the serial port, the board restarts to install it, and the site shows the version
   it comes back with. No flash mode is needed.
3. Put the board in flash mode (its ROM USB bootloader). A detected board whose firmware allows it does this on
   **Enter flash mode**; otherwise the page shows how for the selected board. Click
   **Connect**: the site reads the bootloader's flash layout, says which board that chip belongs to, and warns if it
   doesn't match your selection.
4. Click **Flash**: it erases the sectors the file covers, writes it, and starts the new firmware.
5. Optionally, click **Watch the console** to see the new firmware start in the **Console** view.

The **Console** view (`#console`) shows a running board's serial console at any time, for boards whose
configuration gives a console (USB IDs, `console` in a variant). Pick the port once; after that the page reconnects
to it on its own, also when the board resets. **Show all serial ports** lists ports of unconfigured boards and USB
serial adapters. Lines can be timestamped and saved as a text file.

Browser: Chrome, Edge or another Chromium-based browser (Firefox and Safari have no WebUSB). The page must be served
over HTTPS or from `localhost`.

**Linux:** your user needs access to the bootloader's USB device, and to the board's serial console for the
Console view. Install the udev rule once (it also stops ModemManager probing the console):

```sh
sudo cp udev/50-stm32-dfu.rules /etc/udev/rules.d/
sudo udevadm control --reload && sudo udevadm trigger
```

**Windows:** the ST DFU device needs the WinUSB driver. If STM32CubeProgrammer installed ST's own driver instead,
switch it with [Zadig](https://zadig.akeo.ie/).

### fnt-link

A board is detected through its configured `console` port: its firmware's fnt-link `project` and `variant` must
equal the board's and variant's `id`. The console connection runs the fnt-link client on the port, so frames never
show up as console text and the Flash view's requests share the port with the Console view. Firmware that can start
the ROM bootloader is flashed with the full image over DFU, as any other board; firmware behind its own bootloader
(it lists the update commands, not `ENTER_BOOTLOADER`) is updated over fnt-link with its own update file, which the
site sends as it is and the board checks.

## Development

With Docker (only the site runs in the container; the browser on your machine does the USB work, so no USB
passthrough is needed):

```sh
docker compose up                # dev server with hot reload: http://localhost:5173
docker compose --profile preview up preview   # production build behind nginx: http://localhost:8080
```

fnt-link isn't on npm yet: until it is, pack it from a checkout of the fnt-link repository next to this one, before
`npm ci` or the Docker build. `vendor/` is not committed.

```sh
(cd ../fnt-link/ts && npm ci && npm pack --pack-destination ../../firmware-flash/vendor)
```

Without Docker (Node 24):

```sh
npm ci
npm run dev          # http://localhost:5173
npm test             # unit tests (Vitest)
npm run build        # type check + production build into dist/
npm run format       # Prettier
```

Every pull request bumps the version (shown in the page footer) and adds its `CHANGELOG.md` section; CI checks both:

```sh
npm version --no-git-tag-version patch   # or minor / major: updates package.json and package-lock.json
```

### Layout

| Path                | What                                                                                    |
| ------------------- | --------------------------------------------------------------------------------------- |
| `src/projects.ts`   | Board configuration types; loads `projects.local.ts`, else `projects.example.ts`        |
| `src/dfu/device.ts` | Adapter over the `dfu` package; only `src/dfu/` imports it                              |
| `src/dfu/layout.ts` | Parses the bootloader's DfuSe memory descriptor (`@Internal Flash /0x08000000/64*2Kg`)  |
| `src/detect.ts`     | Matches the connected chip's flash layout to a project                                  |
| `src/firmware.ts`   | File loading, SHA-256, checks (extension, vector table, fit in flash)                   |
| `src/serial/`       | Web Serial adapter (`port.ts`), console line buffer, console port filters               |
| `src/link/board.ts` | Adapter over fnt-link (identify, enter bootloader, update); only `src/link/` imports it |
| `src/console.tsx`   | The Console view and its connection (auto-connect, reconnect after a reset)             |
| `src/app.tsx`       | The page: Flash and Console views                                                       |

## Roadmap

- [#1](https://github.com/far-north-tech/fnt-flash/issues/1) Offer firmware from the projects' GitHub releases
- [#2](https://github.com/far-north-tech/fnt-flash/issues/2) Fuller "put the board in flash mode" guide (photos,
  troubleshooting, Windows drivers)
- [#3](https://github.com/far-north-tech/fnt-flash/issues/3) Detect the exact board from its running firmware
  and enter the bootloader from the site: done with fnt-link (identify, enter bootloader, and updates for boards
  with their own bootloader).

Known limits of the MVP: `.bin` files only (no `.hex`/`.elf`). The written data isn't read back to verify it,
because the library starts the firmware straight after writing. Detection only tells chips apart, so it can't
tell apart two boards or variants built on the same part.

## License

[MIT](LICENSE)
