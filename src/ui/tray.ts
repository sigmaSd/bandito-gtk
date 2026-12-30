import type { AdwApplicationWindow } from "@sigmasd/gtk/adw";
import { Notification } from "@sigmasd/gtk/gio";
import type { Application } from "@sigmasd/gtk/gtk4";
import { TrayIcon } from "@sigmasd/gtk/tray";
import { trayIcon } from "./tray_art.ts";

const NOTIFICATION = "background";

/**
 * Shows and hides the window, also from a tray icon on desktops with a tray.
 * On others, such as GNOME, opening Bandito again shows it.
 */
export class Tray {
  readonly #app: Application;
  readonly #window: AdwApplicationWindow;
  readonly #quit: () => void;
  #icon: TrayIcon | null = null;
  #limited = false;

  constructor(
    app: Application,
    window: AdwApplicationWindow,
    quit: () => void,
  ) {
    this.#app = app;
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
    this.withdrawNotification();
    this.#changed();
  }

  hide(): void {
    this.#window.setVisible(false);
    this.#changed();
  }

  /** Say that Bandito still runs, if no tray icon shows it. */
  notifyHidden(): void {
    if (this.#icon?.available) return;
    const notification = new Notification("Bandito is still running");
    // Clicking it activates the app, which shows the window.
    notification.setBody(
      this.#limited
        ? "Limits stay on. Click to open it again."
        : "Click to open it again.",
    );
    this.#app.sendNotification(NOTIFICATION, notification);
  }

  withdrawNotification(): void {
    this.#app.withdrawNotification(NOTIFICATION);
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
