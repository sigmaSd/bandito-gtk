import { assertEquals, assertRejects } from "@std/assert";
import {
  SubnetRequests,
  SubnetUpdateRejected,
} from "../backend/subnet_requests.ts";
import { SubnetEditorState } from "./subnet_editor.ts";
import { noExclusions } from "./subnets.ts";

function required<T>(value: T | null): T {
  if (value === null) {
    throw new Error("Expected a subnet request or acknowledgement");
  }
  return value;
}

function ready(): SubnetEditorState {
  const state = new SubnetEditorState(noExclusions());
  state.start(true);
  return state;
}

Deno.test("without saved exclusions startup sends nothing", () => {
  const state = new SubnetEditorState(noExclusions());
  assertEquals(state.initialized, false);
  assertEquals(state.start(true), null);
  assertEquals(state.initialized, true);
  assertEquals(state.view().enabled, true);
  assertEquals(state.view().canApply, false);
  assertEquals(state.view().warning, false);
  assertEquals(
    state.view().countText,
    "Confirmed active exclusions: 0 subnets",
  );
});

Deno.test("startup waits for saved exclusions to be confirmed", () => {
  const saved = { privateIPv4: true, custom: [] };
  const state = new SubnetEditorState(saved);
  const request = required(state.start(true));
  assertEquals(request.settings, saved);
  assertEquals(state.initialized, false);
  assertEquals(state.view().busy, true);
  assertEquals(state.view().countText, "Active exclusions: not confirmed");
  state.accept(request.id);
  assertEquals(state.initialized, true);
  assertEquals(
    state.view().countText,
    "Confirmed active exclusions: 3 subnets",
  );
});

Deno.test("legacy helper keeps settings, editor disabled, ordinary limits usable", () => {
  const state = new SubnetEditorState({ privateIPv4: true, custom: [] });
  assertEquals(state.start(false), null);
  assertEquals(state.initialized, true);
  assertEquals(state.view().warning, true);
  assertEquals(state.view().enabled, false);
  assertEquals(state.view().countText, "Active exclusions: unavailable");
  assertEquals(state.saved.privateIPv4, true);
});

Deno.test("semantic equality ignores CIDR spelling, duplicates and list order", () => {
  const state = new SubnetEditorState({
    privateIPv4: false,
    custom: ["192.168.1.0/24", "fd00::/64"],
  });
  state.accept(required(state.start(true)).id);
  state.edit(false, " FD00::1/64, 192.168.1.99/24, fd00::/64 ");
  assertEquals(state.view().dirty, false);
  assertEquals(state.view().canApply, false);
  assertEquals(state.beginApply(), null);
  state.edit(true, "fd00::/64, 192.168.1.0/24");
  assertEquals(state.view().dirty, true);
  assertEquals(state.view().canApply, true);
});

Deno.test("invalid draft keeps inline error and active count across redraws", () => {
  const state = ready();
  state.edit(true, "192.168.1.0/99");
  const error = state.view();
  assertEquals(error.invalid, true);
  assertEquals(error.tone, "error");
  assertEquals(error.canApply, false);
  assertEquals(error.status.includes("192.168.1.0/99"), true);
  assertEquals(error.countText, "Confirmed active exclusions: 0 subnets");
  assertEquals(state.view(), error);
  assertEquals(state.saved, noExclusions());
  state.edit(true, "fd00::/64");
  assertEquals(state.view().invalid, false);
  assertEquals(state.view().canApply, true);
});

Deno.test("pending locks draft, panel redraw preserves it, stale replies ignored", () => {
  const state = ready();
  state.edit(true, "192.168.0.0/16, fd00::/64");
  const request = required(state.beginApply());
  const pending = state.view();
  assertEquals(pending.busy, true);
  assertEquals(pending.enabled, false);
  assertEquals(pending.canApply, false);
  assertEquals(pending.countText, "Confirmed active exclusions: 0 subnets");
  state.edit(false, "");
  assertEquals(state.beginApply(), null);
  assertEquals(state.accept(request.id - 1), null);
  assertEquals(state.fail(request.id - 1, "stale"), false);
  assertEquals(state.view(), pending);
  state.accept(request.id);
  assertEquals(state.view().dirty, false);
  assertEquals(
    state.view().countText,
    "Confirmed active exclusions: 4 subnets",
  );
  assertEquals(state.view().canApply, false);
});

Deno.test("correlated rejection preserves confirmed count and saved preferences", () => {
  const state = ready();
  state.edit(false, "fd00::/64");
  state.fail(required(state.beginApply()).id, "Map full", true);
  assertEquals(
    state.view().countText,
    "Confirmed active exclusions: 0 subnets",
  );
  assertEquals(state.view().status.includes("Map full"), true);
  assertEquals(state.view().tone, "error");
  assertEquals(state.view().canApply, true);
  assertEquals(state.saved, noExclusions());
});

Deno.test("timeout marks active configuration unknown and permits unchanged retry", () => {
  const state = ready();
  state.edit(true, "");
  const first = required(state.beginApply());
  state.fail(first.id, "Timeout");
  assertEquals(state.saved, noExclusions());
  assertEquals(state.view().warning, true);
  assertEquals(state.view().countText, "Active exclusions: not confirmed");
  state.edit(false, "");
  assertEquals(state.view().dirty, false);
  assertEquals(state.view().canApply, true);
  const retry = required(state.beginApply());
  assertEquals(state.accept(first.id), null);
  assertEquals(state.fail(first.id, "Late reply", true), false);
  assertEquals(state.view().busy, true);
  state.accept(retry.id);
  assertEquals(state.view().warning, false);
  assertEquals(
    state.view().countText,
    "Confirmed active exclusions: 0 subnets",
  );
  assertEquals(state.view().canApply, false);
});

Deno.test("validation and rejection cannot hide earlier uncertainty", () => {
  const state = ready();
  state.edit(true, "");
  state.fail(required(state.beginApply()).id, "Timeout");
  state.edit(false, "bad");
  assertEquals(state.view().warning, true);
  assertEquals(state.view().invalid, true);
  state.edit(false, "fd00::/64");
  state.fail(required(state.beginApply()).id, "Map full", true);
  assertEquals(state.view().warning, true);
  assertEquals(state.view().countText, "Active exclusions: not confirmed");
  assertEquals(state.view().canApply, true);
});

Deno.test("failed startup leaves ordinary rate limits usable and enables retry", () => {
  const state = new SubnetEditorState({ privateIPv4: true, custom: [] });
  state.fail(required(state.start(true)).id, "Timeout");
  assertEquals(state.initialized, true);
  assertEquals(state.view().dirty, false);
  assertEquals(state.view().canApply, true);
  assertEquals(state.saved.privateIPv4, true);
});

Deno.test("request and view snapshots cannot mutate saved or confirmed state", () => {
  const state = ready();
  state.edit(false, "fd00::/64");
  const request = required(state.beginApply());
  request.settings.custom.push("::/0");
  const saved = required(state.accept(request.id));
  saved.custom.length = 0;
  state.view().draft.custom = "bad";
  assertEquals(state.saved.custom, ["fd00::/64"]);
  assertEquals(state.view().countText, "Confirmed active exclusions: 1 subnet");
});
Deno.test("protocol rejection and timeout produce distinct editor outcomes", async () => {
  const requests = new SubnetRequests(10);
  requests.advertise(["exclude_subnets"]);
  const state = ready();
  state.edit(false, "fd00::/64");
  const first = required(state.beginApply());
  const rejected = await assertRejects(
    () =>
      requests.request(first.settings.custom, (command) => {
        requests.handle({
          type: "error",
          request_id: command.request_id,
          message: "Map full",
        });
        return Promise.resolve();
      }),
    SubnetUpdateRejected,
  );
  state.fail(
    first.id,
    rejected.message,
    rejected instanceof SubnetUpdateRejected,
  );
  assertEquals(
    state.view().countText,
    "Confirmed active exclusions: 0 subnets",
  );
  const retry = required(state.beginApply());
  const timedOut = await assertRejects(() =>
    requests.request(retry.settings.custom, () => Promise.resolve())
  );
  if (!(timedOut instanceof Error)) {
    throw new Error("Expected timeout error");
  }
  assertEquals(timedOut instanceof SubnetUpdateRejected, false);
  state.fail(
    retry.id,
    timedOut.message,
    timedOut instanceof SubnetUpdateRejected,
  );
  assertEquals(state.view().countText, "Active exclusions: not confirmed");
});
