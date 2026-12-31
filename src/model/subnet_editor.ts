import {
  editSubnets,
  effectiveSubnets,
  type SubnetSettings,
} from "./subnets.ts";

type Draft = { privateIPv4: boolean; custom: string };
type Update = {
  id: number;
  settings: SubnetSettings;
  kind: "restore" | "apply";
};

export interface SubnetEditorView {
  draft: Draft;
  dirty: boolean;
  enabled: boolean;
  busy: boolean;
  canApply: boolean;
  invalid: boolean;
  warning: boolean;
  status: string;
  countText: string;
  buttonLabel: string;
  tone: "normal" | "error" | "warning";
}

const copy = (s: SubnetSettings): SubnetSettings => ({
  privateIPv4: s.privateIPv4,
  custom: [...s.custom],
});
const draftOf = (s: SubnetSettings): Draft => ({
  privateIPv4: s.privateIPv4,
  custom: s.custom.join(", "),
});
function equal(a: SubnetSettings, b: SubnetSettings): boolean {
  return a.privateIPv4 === b.privateIPv4 &&
    JSON.stringify([...a.custom].sort()) ===
      JSON.stringify([...b.custom].sort());
}

/** Keeps the draft, the saved preference and the confirmed active list apart. */
export class SubnetEditorState {
  #saved: SubnetSettings;
  #confirmed: SubnetSettings | null = null;
  #draft: Draft;
  #initialized = false;
  #supported = false;
  #pending: Update | null = null;
  #next = 1;
  #failure: { message: string; rejected: boolean } | null = null;
  #lastSuccess: Update["kind"] | null = null;

  constructor(saved: SubnetSettings) {
    this.#saved = copy(saved);
    this.#draft = draftOf(saved);
  }

  get initialized(): boolean {
    return this.#initialized;
  }

  get saved(): SubnetSettings {
    return copy(this.#saved);
  }

  start(supported: boolean): Update | null {
    if (this.#initialized || this.#pending) return null;
    this.#supported = supported;
    if (!supported) {
      this.#initialized = true;
      return null;
    }
    // A new helper excludes nothing, so an empty list needs no request.
    if (effectiveSubnets(this.#saved).length === 0) {
      this.#initialized = true;
      this.#confirmed = copy(this.#saved);
      return null;
    }
    return this.#begin(this.#saved, "restore");
  }

  edit(privateIPv4: boolean, custom: string): void {
    if (!this.#initialized || !this.#supported || this.#pending) return;
    if (
      this.#draft.privateIPv4 === privateIPv4 && this.#draft.custom === custom
    ) return;
    this.#draft = { privateIPv4, custom };
    // A rejection is about the previous draft, not a new edit.
    // Uncertainty after a timeout lasts until the next confirmation.
    if (this.#failure?.rejected && this.#confirmed !== null) {
      this.#failure = null;
    }
  }

  #analyze(): {
    settings: SubnetSettings | null;
    dirty: boolean;
    error: string;
  } {
    try {
      const settings = editSubnets(this.#draft.privateIPv4, this.#draft.custom);
      return { settings, dirty: !equal(settings, this.#saved), error: "" };
    } catch (e) {
      return {
        settings: null,
        dirty: true,
        error: e instanceof Error ? e.message : String(e),
      };
    }
  }

  beginApply(): Update | null {
    if (!this.view().canApply) return null;
    const { settings } = this.#analyze();
    return settings ? this.#begin(settings, "apply") : null;
  }

  #begin(settings: SubnetSettings, kind: Update["kind"]): Update {
    const request = { id: this.#next++, settings: copy(settings), kind };
    this.#pending = request;
    return { ...request, settings: copy(request.settings) };
  }

  accept(id: number): SubnetSettings | null {
    const request = this.#pending;
    if (!request || request.id !== id) return null;
    this.#pending = null;
    this.#initialized = true;
    this.#confirmed = copy(request.settings);
    this.#saved = copy(request.settings);
    this.#draft = draftOf(request.settings);
    this.#failure = null;
    this.#lastSuccess = request.kind;
    return copy(this.#saved);
  }

  fail(id: number, message: string, rejected = false): boolean {
    if (this.#pending?.id !== id) return false;
    this.#pending = null;
    this.#initialized = true;
    // Only a rejection guarantees that the previous list is still active.
    // After a lost reply, the new list may already be active.
    if (!rejected) this.#confirmed = null;
    this.#failure = { message, rejected };
    return true;
  }

  view(): SubnetEditorView {
    const { dirty, error } = this.#analyze();
    const busy = this.#pending !== null;
    const enabled = this.#initialized && this.#supported && !busy;
    const unknown = this.#confirmed === null;
    const warning = this.#initialized && unknown &&
      (this.#supported || effectiveSubnets(this.#saved).length > 0);
    const count = this.#confirmed === null
      ? null
      : effectiveSubnets(this.#confirmed).length;
    const countText = count === null
      ? this.#initialized && !this.#supported
        ? "Active exclusions: unavailable"
        : "Active exclusions: not confirmed"
      : `Confirmed active exclusions: ${count} subnet${count === 1 ? "" : "s"}`;
    const canApply = enabled && !error && (dirty || unknown);
    let status: string;
    let tone: SubnetEditorView["tone"] = "normal";
    if (busy) {
      status = "Waiting for netleash to confirm…";
    } else if (!this.#initialized) {
      status = "Waiting for the traffic helper…";
    } else if (!this.#supported) {
      status =
        "This traffic helper does not support subnet exclusions. Ordinary limits still work.";
      if (warning) tone = "warning";
    } else if (error) {
      status = error + ". Changes not applied." +
        (unknown ? " Active exclusions are not confirmed." : "");
      tone = "error";
    } else if (this.#failure) {
      status = (this.#failure.rejected
        ? "Update rejected. "
        : "Update not confirmed. ") +
        this.#failure.message + " Saved settings unchanged.";
      if (unknown) {
        status += " Apply again to resync.";
      } else if (dirty) {
        status += " Edit or apply again.";
      }
      tone = unknown ? "warning" : "error";
    } else if (dirty) {
      status = "Unsaved changes. Apply to activate them.";
    } else if (this.#lastSuccess === "restore" && count !== null && count > 0) {
      status = "Saved exclusions restored.";
    } else if (this.#lastSuccess === "apply") {
      status = "Exclusions applied and saved.";
    } else {
      status = "No exclusions active.";
    }
    return {
      draft: { ...this.#draft },
      dirty,
      enabled,
      busy,
      canApply,
      invalid: !!error,
      warning,
      status,
      countText,
      tone,
      buttonLabel: busy ? "Applying…" : unknown && this.#initialized &&
          this.#supported
        ? "Apply again"
        : "Apply exclusions",
    };
  }
}
