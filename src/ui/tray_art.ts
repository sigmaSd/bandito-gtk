import type { TrayPixmap } from "@sigmasd/gtk/tray";

/**
 * The tray icon's pixels. They are drawn here, after the app's icon but
 * simpler, because panels show it at 16 to 48 pixels, and because the plain
 * binary comes without installed icons.
 */

type Color = readonly [number, number, number];
type Point = readonly [number, number];

/** Sizes panels use; they scale the nearest one. */
const SIZES = [16, 22, 24, 32, 48];
/** Samples per pixel, across and down. */
const SAMPLES = 4;

// The drawing's own coordinates: a 104-unit square.
const SIDE = 104;
const RADIUS = 22;
const MIDDLE = 54;
/** Where a limit cuts the download, and the bar that shows it. */
const LIMIT = 34;
const BAR = { left: 10, right: 94, top: 18, bottom: 29 };

const TILE: [Color, Color] = [[45, 64, 90], [26, 37, 53]];
const DOWN: [Color, Color] = [[126, 230, 235], [31, 167, 176]];
const UP: [Color, Color] = [[246, 105, 63], [255, 179, 107]];
const WHITE: Color = [255, 255, 255];

/** Outlines of the traffic, from left to right. */
const DOWNLOAD: Point[] = [
  [0, 51],
  [20, 36],
  [33, 46],
  [52, 12],
  [70, 14],
  [84, 42],
  [94, 33],
  [104, 44],
];
const UPLOAD: Point[] = [
  [0, 58],
  [21, 72],
  [34, 63],
  [48, 84],
  [61, 68],
  [75, 80],
  [88, 66],
  [98, 75],
  [104, 68],
];

/** The outline's height at x, easing from point to point. */
function outline(points: Point[], x: number): number {
  const next = points.findIndex(([px]) => px >= x);
  if (next <= 0) return points[0][1];
  const [x0, y0] = points[next - 1];
  const [x1, y1] = points[next];
  const t = (x - x0) / (x1 - x0);
  return y0 + (y1 - y0) * t * t * (3 - 2 * t);
}

function mix([a, b]: [Color, Color], t: number): Color {
  const at = (i: number) => a[i] + (b[i] - a[i]) * Math.min(1, Math.max(0, t));
  return [at(0), at(1), at(2)];
}

function insideRounded(
  x: number,
  y: number,
  box: { left: number; right: number; top: number; bottom: number },
  radius: number,
): boolean {
  const dx = Math.max(box.left + radius - x, 0, x - (box.right - radius));
  const dy = Math.max(box.top + radius - y, 0, y - (box.bottom - radius));
  return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom &&
    dx * dx + dy * dy <= radius * radius;
}

/** The drawing's color at a point, or null outside the tile. */
function colorAt(x: number, y: number, limited: boolean): Color | null {
  const tile = { left: 0, right: SIDE, top: 0, bottom: SIDE };
  if (!insideRounded(x, y, tile, RADIUS)) return null;
  if (
    limited && insideRounded(x, y, BAR, (BAR.bottom - BAR.top) / 2)
  ) return WHITE;
  if (y < MIDDLE) {
    const peak = outline(DOWNLOAD, x);
    if (y >= (limited ? Math.max(peak, LIMIT) : peak)) {
      return mix(DOWN, (y - 12) / (MIDDLE - 12));
    }
  } else if (y >= MIDDLE + 2 && y <= outline(UPLOAD, x)) {
    return mix(UP, (y - MIDDLE) / 30);
  }
  return mix(TILE, y / SIDE);
}

function draw(size: number, limited: boolean): TrayPixmap {
  const rgba = new Uint8Array(size * size * 4);
  const step = SIDE / size / SAMPLES;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const sum = [0, 0, 0];
      let covered = 0;
      for (let i = 0; i < SAMPLES * SAMPLES; i++) {
        const x = (px * SAMPLES + (i % SAMPLES) + 0.5) * step;
        const y = (py * SAMPLES + Math.floor(i / SAMPLES) + 0.5) * step;
        const color = colorAt(x, y, limited);
        if (!color) continue;
        covered++;
        color.forEach((c, channel) => (sum[channel] += c));
      }
      if (!covered) continue;
      rgba.set(
        [
          ...sum.map((c) => Math.round(c / covered)),
          Math.round(covered / (SAMPLES * SAMPLES) * 255),
        ],
        (py * size + px) * 4,
      );
    }
  }
  return { width: size, height: size, rgba };
}

/** The icon at each size; with a bar across the top while a limit is on. */
export function trayIcon(limited: boolean): TrayPixmap[] {
  return SIZES.map((size) => draw(size, limited));
}
