// Opt-in bridge exercise with OrbitRun TestDesktopEMIMAPFixture.
// EMIMAP_ORBIT_FIXTURE is a disposable data directory, never a user's profile.
import { expect } from "@playwright/test";
import { writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";

export async function exerciseLink(page, root, first) {
  const link = page.getByRole("link", { name: "查看配对选项" });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const state = () =>
    page.evaluate(
      async () => (await (await fetch("/api/desktop/orbit")).json()).data,
    );
  const read = () =>
    page.evaluate(
      async () => (await (await fetch("/api/admin/console")).json()).data.orbit,
    );
  const signal = async (name) => {
    const path = join(root, "OrbitRun", "DesktopPreview", name);
    writeFileSync(path, "", { flag: "wx" });
    await expect.poll(() => existsSync(path)).toBe(false);
  };
  if (!first) {
    await page.waitForTimeout(2600);
    await expect(link).toHaveCount(0);
    expect((await state()).mode).toEqual("off");
    return;
  }
  await expect(link).toBeVisible({ timeout: 12000 });
  await link.click();
  await expect(
    page.getByText("本机配对", { exact: false }).first(),
  ).toBeVisible();
  assert.deepEqual(await state(), {
    mode: "ask",
    found: true,
    allowed: false,
    installed: true,
  });
  await expect(page.getByText("ORBITRUN_BASE_URL")).toHaveCount(0);
  await signal("allow");
  await button("重新检查").click();
  await button("配对并只读连接").click();
  await expect(button("允许手动预约")).toBeVisible();
  const snapshot = await read();
  const codex = snapshot.agents.find((a) => a.name.includes("Codex"));
  assert.equal(codex?.windows?.five_hour?.remaining, 64);
  assert.equal(codex?.windows?.seven_day?.remaining, 10.5);
  assert.equal(snapshot.queue.writable, false);
  await button("允许手动预约").click();
  await expect(button("切回只读")).toBeVisible();
  const ready = await read();
  assert.equal(ready.queue.writable, true);
  const result = await page.evaluate(async () => {
    const r = await fetch("/api/admin/console", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-EMIMAP-Action": "reserve",
        "Idempotency-Key": crypto.randomUUID(),
      },
      body: JSON.stringify({
        project: "Desktop QA",
        priority: 4,
        reserved: 10,
        minRemaining: 12,
        type: "test",
      }),
    });
    return r.status;
  });
  assert.equal(result, 201);
  await signal("revoke");
  assert.equal((await read()).state, "disabled");
  await button("断开配对").click();
  await expect.poll(async () => (await state()).mode).toBe("off");
  await signal("allow");
  assert.equal((await read()).state, "disabled");
  await page.goto(new URL("/", page.url()).href);
  console.log("本机发现、双端许可、两种额度、手动预约和双端撤销通过");
}
