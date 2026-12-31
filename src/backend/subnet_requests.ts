import { normalizeSubnets } from "../model/subnets.ts";

/** A correlated helper rejection, not a lost acknowledgement. */
export class SubnetUpdateRejected extends Error {}

type Command = {
  cmd: "exclude_subnets";
  subnets: string[];
  request_id: number;
};
type Pending = {
  timer: ReturnType<typeof setTimeout>;
  resolve: () => void;
  reject: (error: Error) => void;
};

/** Correlate replies without coupling the protocol to GTK or subprocesses. */
export class SubnetRequests {
  #supported = false;
  #next = 1;
  #pending = new Map<number, Pending>();

  readonly timeoutMs: number;

  constructor(timeoutMs = 5000) {
    this.timeoutMs = timeoutMs;
  }

  get supported(): boolean {
    return this.#supported;
  }

  advertise(features: unknown): void {
    this.#supported = Array.isArray(features) &&
      features.includes("exclude_subnets");
  }

  request(
    subnets: string[],
    send: (command: Command) => Promise<void>,
  ): Promise<void> {
    if (!this.#supported) {
      return Promise.reject(
        new Error("This netleash does not support subnet exclusions."),
      );
    }
    let values: string[];
    try {
      values = normalizeSubnets(subnets);
    } catch (e) {
      return Promise.reject(e);
    }
    if (!Number.isSafeInteger(this.#next)) {
      return Promise.reject(
        new Error("Subnet request IDs exhausted; restart Bandito."),
      );
    }
    const id = this.#next++;
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#finish(
          id,
          new Error(
            "Subnet update timed out; the active list is not confirmed. Apply again to resync.",
          ),
        );
      }, this.timeoutMs);
      this.#pending.set(id, { timer, resolve, reject });
      // Register before writing: the helper may reply immediately.
      Promise.resolve().then(() => {
        if (!this.#pending.has(id)) return;
        return send({
          cmd: "exclude_subnets",
          subnets: values,
          request_id: id,
        });
      }).catch((e) =>
        this.#finish(
          id,
          new Error(
            `Could not send subnet update; the active list is not confirmed: ${
              String(e)
            }`,
          ),
        )
      );
    });
  }

  /** Ignore unrelated errors and late/unknown replies. */
  handle(event: unknown): void {
    if (event === null || typeof event !== "object") return;
    const e = event as Record<string, unknown>;
    const id = e.request_id;
    if (typeof id !== "number" || !Number.isSafeInteger(id)) return;
    if (e.type === "subnets_updated") this.#finish(id);
    else if (e.type === "error") {
      this.#finish(
        id,
        new SubnetUpdateRejected(
          typeof e.message === "string" ? e.message : "Subnet update rejected",
        ),
      );
    }
  }

  disconnect(message = "The traffic helper stopped."): void {
    this.#supported = false;
    for (const id of this.#pending.keys()) this.#finish(id, new Error(message));
  }

  #finish(id: number, error?: Error): void {
    const request = this.#pending.get(id);
    if (!request) return;
    this.#pending.delete(id);
    clearTimeout(request.timer);
    if (error) request.reject(error);
    else request.resolve();
  }
}
