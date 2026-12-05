import { test, expect } from "@playwright/test";

test.describe("musicAdda E2E room & sync", () => {
  test("creates a room, syncs two listeners, and delivers chat", async ({ browser }) => {
    const hostContext = await browser.newContext();
    const guestContext = await browser.newContext();
    const hostPage = await hostContext.newPage();
    const guestPage = await guestContext.newPage();

    // 1. Host creates a named room
    await hostPage.goto("/");
    await hostPage.getByPlaceholder(/Room name/i).fill("E2E Tapri");
    await hostPage.getByRole("button", { name: /Start a Room/i }).click();

    await hostPage.waitForURL(/\/room\/[a-z0-9]+/);
    const roomUrl = hostPage.url();

    // Host enters name
    await hostPage.getByPlaceholder("Your name").fill("HostUser");
    await hostPage.getByRole("button", { name: /Let's Go/i }).click();
    await expect(hostPage.getByText("E2E Tapri")).toBeVisible();

    // 2. Guest joins the same room URL
    await guestPage.goto(roomUrl);
    await guestPage.getByPlaceholder("Your name").fill("GuestUser");
    await guestPage.getByRole("button", { name: /Let's Go/i }).click();

    // Both see 2 users in the room
    await expect(hostPage.getByText("In the Adda (2)")).toBeVisible();
    await expect(guestPage.getByText("In the Adda (2)")).toBeVisible();

    // 3. Host sends a chat message and guest receives it in real time
    const chatInput = hostPage.getByPlaceholder(/Message or paste/i);
    await chatInput.fill("Hello from E2E!");
    await hostPage.getByRole("button", { name: "Send" }).click();

    await expect(guestPage.getByText("Hello from E2E!")).toBeVisible();

    await hostContext.close();
    await guestContext.close();
  });
});
