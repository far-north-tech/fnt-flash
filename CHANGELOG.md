# Changelog

All notable changes to this project. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and versions follow [Semantic Versioning](https://semver.org/). Until 1.0.0 the site is in development.

## [Unreleased]

## [0.5.1] - 2026-12-28

### Changed

- Step 3 shows **Enter flash mode** only while it can be used: not once a device is connected in flash mode, or after the
  detected board's serial port has closed.

## [0.5.0] - 2026-12-27

### Added

- A detected board's hardware version is shown as **Board version**, when its firmware reports one (fnt-link `x_board`,
  which the Tether sends once its board record is written).
- **Choose another board** in step 1 opens the port picker again, to switch between several boards.
- **Disconnect** in step 1 closes the board's port, as in the Console view.
- A warning when the page reconnects to a different board than before (by serial number), for example after an update.

### Changed

- A detected board's **Installed** version is now labelled **Firmware version**.
- **Board** shows the detected board's name and serial number, without its variant. The **Serial** row is gone.

### Fixed

- **Detect again** can be used while an update installs, as the page suggests when the board doesn't come back by itself.

## [0.4.2] - 2026-12-27

### Changed

- The Tether is recognised by its firmware's new name, `tether` (from 0.5.0), as well as the old `null-tether`. The udev
  rule matches both USB product names, `TETHER` and `NULL TETHER`: install it again before updating a board to 0.5.0.
- The Tether's repository is `far-north-tech/tether`.

## [0.4.1] - 2026-12-23

### Security

- `SECURITY.md` says how to report a security problem privately.
- Dependabot proposes updates to the actions CI uses. Its pull requests don't need a version bump.

## [0.4.0] - 2026-12-23

### Added

- The site is deployed to GitHub Pages from `main`.

### Changed

- The boards the site offers are committed, in `src/boards.ts`, instead of the uncommitted `src/projects.local.ts`.
- The Null Tether is now called the Tether. Its firmware still identifies itself by the old name.

### Removed

- The Siphon hat (NUCLEO-H753ZI) is no longer offered; only the stand-alone board is.
- The flash-mode instructions for each board, including those for blank boards: boards come with their firmware
  already flashed, and step 3 leads a detected board through its update.
- The project's warnings next to **Update**: they are about flashing over the ROM bootloader, and stay next to **Flash**.

### Security

- `node-html-parser`, a build-time dependency, is overridden to version 9, for fixed versions of `domutils` and
  `css-what`. The site itself never contained them.

## [0.3.2] - 2026-12-22

### Changed

- `@far-north-tech/fnt-link` 0.1.1 is installed from npm: there is no tarball to pack into `vendor/` any more.
- The license and the `author` in `package.json` name Far North Technologies Limited.

## [0.3.1] - 2026-12-14

### Added

- The udev rule covers the Tether's control port (`1209:0001`), so **Detect board** and **Enter flash mode** work
  with it (firmware 0.2.0 and later). Install the rule again to use it.

### Fixed

- Flashing no longer fails with `ERASE_SECTOR … stall` when the bootloader starts in its error state, as the
  STM32F042's does after **Enter flash mode**. Trying again after a failed attempt no longer stalls for that reason.

## [0.3.0] - 2026-12-14

### Added

- **Detect board**, first in step 1: asks the running firmware over its serial console what it is
  ([fnt-link](https://github.com/far-north-tech/fnt-link) `IDENTIFY`), selects the board and variant, and shows the
  installed version and serial. A board whose port was picked before is detected when the page opens, and again
  when it comes back after flashing. Picking the board by hand stays available.
- **Enter flash mode** in step 3, for a detected board whose firmware supports it (fnt-link `ENTER_BOOTLOADER`):
  no buttons or jumpers. Flashing is still the full image over the ROM DFU bootloader.
- **Update** over USB serial for a detected board whose firmware updates through its own bootloader (fnt-link update
  commands): step 2 takes the firmware's update file, which the board checks itself, step 3 needs no flash mode,
  and step 4 sends the file, restarts the board to install it, and reports the version it comes back with.

### Changed

- The console connection runs the fnt-link client: frames are kept out of the console text, and DTR is set when a
  port opens (some USB serial devices send nothing until it is).
- `@far-north-tech/fnt-link` 0.1.0 is installed from a locally packed tarball in `vendor/` (not committed) until it
  is published to npm.

## [0.2.0] - 2026-12-13

### Added

- **Console** view, next to the Flash view (tabs, `#console` in the URL): connects to a running board's serial console
  over Web Serial and shows its output. It reconnects on its own to a port picked before, also after the board
  resets; **Disconnect** stops that until the next connect. Timestamps (on by default), **Clear** and **Save log**.
  The console card is wider than the rest of the page, so fewer log lines wrap.
  **Show all serial ports** lists ports beyond the configured consoles.
- Optional step 5 after flashing, **Watch the console**: opens the Console view and connects once the new firmware
  has started.
- Console configuration per variant (`console`: USB IDs, optional baud rate).
- Flash-mode notes: a variant's `flashMode.notes` are shown under its steps, for hints such as what to do when the
  board doesn't show up as the bootloader (e.g. a board running a secure bootloader).

### Changed

- The Linux udev rule also gives access to ST's default USB serial console (`0483:5740`) and keeps ModemManager
  away from it.

## [0.1.3] - 2026-12-13

### Added

- CI publishes a GitHub release for each version merged into `main`, with its `CHANGELOG.md` section as the notes
  (`.github/scripts/changelog-section.sh`).

## [0.1.2] - 2026-12-13

### Changed

- Secure-boot (SBSFU) update files are refused, by their `.sfb` extension or their `SFU1` magic: the ROM bootloader
  would write them to flash as they are, over the bootloader and firmware.

## [0.1.1] - 2026-12-13

### Added

- CI check on pull requests: the version in `package.json` (shown in the page footer) must be higher than on the
  base branch, `package-lock.json` must match it, and `CHANGELOG.md` must have its section.
- CI tags each version merged into `main` (`v<version>`), for the changelog's comparison links.

## [0.1.0] - 2026-12-13

First version: flashes a local `.bin` file to an STM32 board through its ROM USB DFU bootloader, from the browser.

### Added

- Flasher page in four steps, each opening once the previous one is done: pick the board and variant, choose a
  `.bin` file, connect to the bootloader, flash. A progress bar and a log show what happens.
- Flash-mode steps for each configured board and variant.
- Chip detection: the flash layout the bootloader reports is matched to the configured boards. Connecting a chip
  that belongs to another board, or to none, needs an explicit confirmation before flashing. **Other STM32
  (custom)** flashes any chip with the ROM DFU bootloader.
- File checks before flashing: extension (`.hex` and `.elf` are refused), vector table, fit in writable flash, and
  the SHA-256 of the file.
- Board configuration in `src/projects.local.ts` (not committed), with placeholder boards in
  `src/projects.example.ts`.
- DfuSe adapter over the `dfu` package (Flipper's webdfu), so the library can be swapped.
- udev rule for the ST DFU bootloader on Linux.
- Docker setup for the dev server and a production preview, and CI for formatting, tests and the build.
- Version and commit in the page footer.
- MIT license.

[Unreleased]: https://github.com/far-north-tech/fnt-flash/compare/v0.5.1...HEAD
[0.5.1]: https://github.com/far-north-tech/fnt-flash/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/far-north-tech/fnt-flash/compare/v0.4.2...v0.5.0
[0.4.2]: https://github.com/far-north-tech/fnt-flash/compare/v0.4.1...v0.4.2
[0.4.1]: https://github.com/far-north-tech/fnt-flash/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/far-north-tech/fnt-flash/compare/v0.3.2...v0.4.0
[0.3.2]: https://github.com/far-north-tech/fnt-flash/compare/v0.3.1...v0.3.2
[0.3.1]: https://github.com/far-north-tech/fnt-flash/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/far-north-tech/fnt-flash/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/far-north-tech/fnt-flash/compare/v0.1.3...v0.2.0
[0.1.3]: https://github.com/far-north-tech/fnt-flash/compare/v0.1.2...v0.1.3
[0.1.2]: https://github.com/far-north-tech/fnt-flash/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/far-north-tech/fnt-flash/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/far-north-tech/fnt-flash/releases/tag/v0.1.0
