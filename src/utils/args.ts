export interface Options {
  /** Start in the background, without showing the window. */
  hidden: boolean;
  /** Network interface to monitor, instead of the saved choice. */
  interface: string | null;
}

/** Read the command line: `[--hidden] [interface]`. */
export function parseArgs(args: string[]): Options {
  return {
    hidden: args.includes("--hidden"),
    interface: args.find((arg) => !arg.startsWith("-")) ?? null,
  };
}
