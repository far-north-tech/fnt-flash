# Changelog

All notable changes to this project. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and versions follow [Semantic Versioning](https://semver.org/). Until 1.0.0 the site is in development.

## [Unreleased]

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

[Unreleased]: https://github.com/far-north-tech/fnt-flash/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/far-north-tech/fnt-flash/compare/v0.1.3...v0.2.0
[0.1.3]: https://github.com/far-north-tech/fnt-flash/compare/v0.1.2...v0.1.3
[0.1.2]: https://github.com/far-north-tech/fnt-flash/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/far-north-tech/fnt-flash/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/far-north-tech/fnt-flash/releases/tag/v0.1.0
