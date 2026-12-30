import type { AdwApplicationWindow } from "@sigmasd/gtk/adw";
import { TrayIcon } from "@sigmasd/gtk/tray";
import { trayIcon } from "./tray_art.ts";

/**
 * Shows and hides the window, also from a tray icon on desktops with a tray.
 * On others, such as GNOME, opening Bandito again shows it.
 */
export class Tray {
  readonly #window: AdwApplicationWindow;
  readonly #quit: () => void;
  #icon: TrayIcon | null = null;
  #limited = false;

  constructor(window: AdwApplicationWindow, quit: () => void) {
    this.#window = window;
    this.#quit = quit;
  }

  /** Show the icon as soon as the desktop has a tray for it. */
  enable(): void {
    this.#icon ??= new TrayIcon({
      id: "io.github.sigmasd.bandito",
      title: "Bandito",
      icon: trayIcon(this.#limited),
      tooltip: this.#tooltip(),
      onActivate: (token) =>
        this.#window.getVisible() ? this.hide() : this.show(token),
      menu: this.#menu(),
    });
  }

  disable(): void {
    this.#icon?.close();
    this.#icon = null;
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
