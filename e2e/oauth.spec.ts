// An assistant's host sends somebody to be asked (share/oauth.ts), in a real browser: the page that asks is the
// service's own, and its answer is a form the browser sends — which says where it comes from only if the page lets
// it. The service runs inside the test, as in share.spec.ts.
import { createHash } from "node:crypto";
import { expect, test } from "@playwright/test";
import type { Env } from "../share/api.ts";
import { oauth } from "../share/oauth.ts";
import { database } from "../tests/sqlite.ts";

test("somebody signed in is asked by the site's own page, and their yes goes back to the host with a code", async ({ page, baseURL }) => {
  const db = database();
  const at = new Date().toISOString();
  const session = "s".repeat(40);
  db.raw
    .prepare(
      "INSERT INTO users (id, handle, handle_lower, display_name, created_at, updated_at) VALUES ('hazel00000000001', 'hazel_x', 'hazel_x', 'Hazel', ?, ?)",
    )
    .run(at, at);
  db.raw
    .prepare("INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, 'hazel00000000001', 4102444800, ?)")
    .run(createHash("sha256").update(session).digest("hex"), at);
  const env: Env = { SCORES: db, X_CLIENT_ID: "client-id" };
  const back = "https://assistant.test/callback";
  const registered = (await (await oauth(
    new Request(`${baseURL}/oauth/register`, { method: "POST", body: JSON.stringify({ redirect_uris: [back], client_name: "A Kind Assistant" }) }),
    env,
  ))!.json()) as { client_id: string };

  // The browser's own requests, headers and all, with the cookie of somebody signed in.
  await page.route(/\/oauth\//, async (route) => {
    const request = route.request();
    const body = request.postData();
    const response = (await oauth(
      new Request(request.url(), {
        method: request.method(),
        headers: { ...(await request.allHeaders()), cookie: `__Host-mg_session=${session}` },
        ...(body === null ? {} : { body }),
      }),
      env,
    ))!;
    // Where the service sends the browser on is noted and shown here: a request the browser makes by being sent on
    // is not one a test is handed, and the host's address is nowhere to be reached.
    const to = response.headers.get("location");
    if (to) {
      returned.push(to);
      return route.fulfill({ status: 200, contentType: "text/html", body: "<p id='back'>sent on</p>" });
    }
    await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: await response.text() });
  });
  const returned: string[] = [];

  const asking = (state: string) =>
    `/oauth/authorize?${new URLSearchParams({ response_type: "code", client_id: registered.client_id, redirect_uri: back, code_challenge: "a".repeat(43), code_challenge_method: "S256", state })}`;
  // What the host asks is kept, and the browser is sent on to the question.
  const waiting = async (state: string) => {
    await page.goto(asking(state));
    await expect(page.locator("#back")).toBeVisible();
    expect(returned.at(-1)).toMatch(/\/oauth\/authorize\?request=[A-Za-z0-9]{32}$/);
    await page.goto(returned.at(-1)!);
  };
  await waiting("first");
  await expect(page.locator("main")).toContainText("“A Kind Assistant”");
  await expect(page.locator("main")).toContainText("@hazel_x");
  await expect(page.locator(".to")).toContainText("https://assistant.test");

  await page.getByRole("button", { name: "Allow" }).click();
  await expect(page.locator("#back")).toBeVisible();
  const yes = new URL(returned.at(-1)!);
  expect(yes.searchParams.get("code")).toMatch(/^[A-Za-z0-9]{48}$/);
  expect([yes.searchParams.get("state"), yes.searchParams.get("iss")]).toEqual(["first", baseURL]);
  expect(db.raw.prepare("SELECT user_id FROM oauth_codes").all()).toEqual([{ user_id: "hazel00000000001" }]);

  // And their no goes back as a no.
  await waiting("second");
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.locator("#back")).toBeVisible();
  const no = new URL(returned.at(-1)!);
  expect([no.searchParams.get("error"), no.searchParams.get("state"), no.searchParams.get("code")]).toEqual(["access_denied", "second", null]);
});
