import assert from "node:assert/strict";
import { chromium } from "playwright";

const SITE = "https://humanized-chess-online.vercel.app";
console.log("Starting two-context Chromium production UI test.");
const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
const errors = [];
let roomCode = "";

async function waitForText(page, selector, text, label) {
  await page.waitForFunction(
    ({ selector, text }) => document.querySelector(selector)?.textContent?.includes(text),
    { selector, text },
    { timeout: 30000 },
  ).catch((error) => { throw new Error(`${label}: ${error.message}`); });
}

async function waitForSyncReady(page, label) {
  await page.waitForFunction(() => {
    const status = document.querySelector("#status")?.textContent ?? "";
    return status.includes("Live updates ready") || status.includes("Polling fallback active");
  }, null, { timeout: 15000 }).catch((error) => { throw new Error(`${label}: ${error.message}`); });
}

async function play(page, from, to, san, label) {
  await page.locator(`[data-sq="${from}"]`).click();
  await page.locator(`[data-sq="${to}"]`).click();
  await waitForText(page, "#moves", san, label);
}

try {
  const hostContext = await browser.newContext();
  const guestContext = await browser.newContext();
  const host = await hostContext.newPage();
  const guest = await guestContext.newPage();
  host.on("pageerror", (error) => errors.push(`host: ${error.message}`));
  guest.on("pageerror", (error) => errors.push(`guest: ${error.message}`));

  await host.goto(SITE, { waitUntil: "domcontentloaded", timeout: 60000 });
  await guest.goto(SITE, { waitUntil: "domcontentloaded", timeout: 60000 });
  await waitForText(host, "#status", "Connected", "host anonymous sign-in");
  await waitForText(guest, "#status", "Connected", "guest anonymous sign-in");

  await host.locator("#create").click();
  await host.waitForFunction(() => document.querySelector("#code")?.textContent?.trim().length === 8);
  roomCode = (await host.locator("#code").textContent()).trim();
  console.log(`LIVE_BROWSER_TEST_ROOM_CODE=${roomCode}`);
  await waitForSyncReady(host, "host room sync readiness");

  await guest.locator("#room-code").fill(roomCode);
  await guest.locator("#join").click();
  await waitForText(guest, "#room-state", "Room is live", "guest joins host room");
  await waitForSyncReady(guest, "guest room sync readiness");
  await waitForText(host, "#room-state", "Room is live", "host receives guest join");
  assert.equal((await host.locator("#colour").textContent()).trim(), "WHITE");
  assert.equal((await guest.locator("#colour").textContent()).trim(), "BLACK");

  await play(host, "f2", "f3", "f3", "white plays f3");
  await waitForText(guest, "#moves", "f3", "guest receives f3");
  await play(guest, "e7", "e5", "e5", "black plays e5");
  await waitForText(host, "#moves", "e5", "host receives e5");
  await play(host, "g2", "g4", "g4", "white plays g4");
  await waitForText(guest, "#moves", "g4", "guest receives g4");
  await play(guest, "d8", "h4", "Qh4#", "black checkmates");
  await waitForText(host, "#moves", "Qh4#", "host receives checkmate");
  await waitForText(host, "#turn", "Game finished", "host sees finished game");
  await waitForText(guest, "#turn", "Game finished", "guest sees finished game");

  const hostHistory = (await host.locator("#moves").textContent()).trim();
  const guestHistory = (await guest.locator("#moves").textContent()).trim();
  assert.equal(hostHistory, guestHistory, "Both browsers must show identical move history");
  assert.deepEqual(errors, [], "No uncaught browser JavaScript errors");

  console.log("PASS: real Chromium UI, two independent browser contexts, anonymous sign-in, room creation/join, opposite colors, realtime synchronization, four legal moves, checkmate, and matching move history.");
} finally {
  await browser.close();
}
