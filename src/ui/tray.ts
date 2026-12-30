import type { AdwApplicationWindow } from "@sigmasd/gtk/adw";
import { TrayIcon } from "@sigmasd/gtk/tray";
import { trayIcon } from "./tray_art.ts";

/**
 * How long a hidden window waits for a tray, in ms: at login Bandito may
 * start before the panel, and a panel may restart.
 */
const GRACE = 10_000;

/** Bandito's tray icon, which shows and hides the window. */
export class Tray {
  readonly #window: AdwApplicationWindow;
  readonly #quit: () => void;
  #icon: TrayIcon | null = null;
  #limited = false;
  #closed = false;
  #grace: ReturnType<typeof setTimeout> | null = null;

  constructor(window: AdwApplicationWindow, quit: () => void) {
    this.#window = window;
    this.#quit = quit;
  }

  /** Whether the icon is there to bring a hidden window back. */
  get available(): boolean {
    return this.#icon?.available ?? false;
  }

  /** Show the icon. Resolves to whether this desktop has a tray for it. */
  async enable(): Promise<boolean> {
    this.#icon ??= new TrayIcon({
      id: "io.github.sigmasd.bandito",
      title: "Bandito",
      icon: trayIcon(this.#limited),
      tooltip: this.#tooltip(),
      onActivate: (token) =>
        this.#window.getVisible() ? this.hide() : this.show(token),
      menu: this.#menu(),
      onAvailableChanged: () => this.#watch(),
    });
    const ready = await this.#icon.ready;
    this.#watch();
    return ready;
  }

  disable(): void {
    this.#icon?.close();
    this.#icon = null;
    this.#watch();
  }

  /** Remove the icon for good, leaving the window as it is. */
  close(): void {
    this.#closed = true;
    this.disable();
  }

  /** Whether a limit is on, which the icon shows. */
  setLimited(limited: boolean): void {
    if (limited === this.#limited) return;
    this.#limited = limited;
    this.#icon?.setIcon(trayIcon(limited));
    this.#icon?.setTooltip(this.#tooltip());
  }

  /** `token` lets the window take the focus on Wayland. */
  show(token: string | null = null): void {
    if (token) this.#window.setStartupId(token);
    this.#window.present();
    this.#changed();
  }

  hide(): void {
    this.#window.setVisible(false);
    this.#changed();
  }

  #changed(): void {
    this.#icon?.setMenu(this.#menu());
    this.#watch();
  }

  /** Bring a hidden window back if no tray turns up to do it. */
  #watch(): void {
    if (this.#grace !== null) clearTimeout(this.#grace);
    this.#grace = null;
    if (this.#closed || this.available || this.#window.getVisible()) return;
    this.#grace = setTimeout(() => this.show(), GRACE);
  }

  #menu() {
    return [
      this.#window.getVisible()
        ? { label: "Hide Bandito", onActivate: () => this.hide() }
        : { label: "Show Bandito", onActivate: () => this.show() },
      null,
      { label: "Quit", onActivate: this.#quit },
    ];
  }

  #tooltip(): string {
    return this.#limited ? "Limits are on" : "No limits";
  }
}
