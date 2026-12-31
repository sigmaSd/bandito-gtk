import { assertEquals, assertRejects } from "@std/assert";
import { SubnetRequests } from "./subnet_requests.ts";

Deno.test("legacy helpers never receive subnet commands", async () => {
  const requests = new SubnetRequests();
  requests.advertise(undefined);
  let sent = false;
  await assertRejects(
    () =>
      requests.request([], () => {
        sent = true;
        return Promise.resolve();
      }),
    Error,
    "does not support",
  );
  assertEquals(sent, false);
});
Deno.test("success and clearing use matching and distinct IDs", async () => {
  const requests = new SubnetRequests();
  requests.advertise(["exclude_subnets"]);
  const ids: number[] = [];
  for (const values of [["10.1.2.3/8"], []]) {
    await requests.request(values, (command) => {
      ids.push(command.request_id);
      assertEquals(command.subnets, values.length ? ["10.0.0.0/8"] : []);
      requests.handle({ type: "error", message: "unrelated" });
      requests.handle({ type: "error", request_id: 999, message: "other" });
      requests.handle({
        type: "subnets_updated",
        request_id: command.request_id,
      });
      return Promise.resolve();
    });
  }
  assertEquals(ids, [1, 2]);
});
Deno.test("a correlated rejection does not resolve another update", async () => {
  const requests = new SubnetRequests();
  requests.advertise(["exclude_subnets"]);
  const first = requests.request([], () => Promise.resolve());
  const second = requests.request([], () => Promise.resolve());
  const failed = assertRejects(() => first, Error, "invalid subnet");
  requests.handle({ type: "error", request_id: 1, message: "invalid subnet" });
  requests.handle({ type: "subnets_updated", request_id: 2 });
  await failed;
  await second;
});
Deno.test("timeout ignores late reply and retry can succeed", async () => {
  const requests = new SubnetRequests(10);
  requests.advertise(["exclude_subnets"]);
  await assertRejects(
    () => requests.request([], () => Promise.resolve()),
    Error,
    "timed out",
  );
  const next = requests.request([], (command) => {
    requests.handle({ type: "subnets_updated", request_id: 1 });
    requests.handle({
      type: "subnets_updated",
      request_id: command.request_id,
    });
    return Promise.resolve();
  });
  await next;
});
Deno.test("write failure and disconnect reject pending requests", async () => {
  const requests = new SubnetRequests();
  requests.advertise(["exclude_subnets"]);
  await assertRejects(
    () => requests.request([], () => Promise.reject(new Error("broken pipe"))),
    Error,
    "broken pipe",
  );
  const pending = requests.request([], () => Promise.resolve());
  const failed = assertRejects(() => pending, Error, "stopped");
  requests.disconnect();
  await failed;
  assertEquals(requests.supported, false);
});
