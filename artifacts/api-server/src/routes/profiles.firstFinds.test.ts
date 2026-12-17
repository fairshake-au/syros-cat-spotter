import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { eq, like } from "drizzle-orm";
import { catsTable, db, deviceCredentialsTable, pool } from "@workspace/db";

vi.mock("@workspace/integrations-openai-ai-server", () => ({
  openai: { chat: { completions: { create: vi.fn() } } },
}));
vi.mock("../lib/push", () => ({ sendPushNotification: vi.fn().mockResolvedValue(undefined) }));

import app from "../app";
import { spotterCode } from "../lib/catHelpers";
import { daysAgo, moveKit } from "../test/moveKit";
import { libMerge } from "../test/merges";

// SYC-869: the First finds square on Home shows the profile's
// `uniqueCatsDiscovered`, and the list it opens keeps the cats whose
// `discovererSpotterCode` equals the profile's `spotterCode`. This ties the two
// sides together through the real routes: a cat merged into another is in
// neither, and the code must be spelt the same on both sides (upper case).
// Cat names are letters only (SYC-709); the test database is shared, so only
// this run's own cats are compared.

const SECRET = "vitest-firstfinds-secret-0123456789abcdef";
const kit = moveKit("VitestFirstFinds");

beforeAll(async () => {
  await kit.cleanup();
});
afterAll(async () => {
  await kit.cleanup();
  await db.delete(deviceCredentialsTable).where(like(deviceCredentialsTable.deviceId, `${kit.devicePrefix}%`));
  await pool.end();
});

/** Every page of the public cat list, through the route. */
async function allListedCats() {
  const out: Array<{ id: number; name: string; discovererSpotterCode: string | null }> = [];
  for (let page = 1; page !== null; ) {
    const res = await request(app).get(`/api/cats?page=${page}&pageSize=100`);
    expect(res.status).toBe(200);
    out.push(...res.body.cats.map((c: { cat?: unknown } & Record<string, unknown>) => ("cat" in c ? c.cat : c)));
    page = res.body.nextPage;
  }
  return out;
}

describe("the First finds number on Home and the First finds list agree", () => {
  it("counts the same cats, with one first find merged into another cat", async () => {
    // A spotter whose code has a letter in it, so a lower-case code would differ.
    let device = kit.device();
    while (!/[A-F]/.test(spotterCode(device))) device = kit.device();

    const kept = await kit.cat(daysAgo(60));
    const second = await kit.cat(daysAgo(50));
    const mergedAway = await kit.cat(daysAgo(40));
    const someoneElses = await kit.cat(daysAgo(30));
    for (const id of [kept, second, mergedAway]) {
      await db.update(catsTable).set({ discovererDeviceId: device }).where(eq(catsTable.id, id));
      await kit.sighting(id, kit.device(), daysAgo(5));
    }
    await libMerge(mergedAway, kept);

    const bind = await request(app).get(`/api/profiles/${device}/username`).set("X-Device-Secret", SECRET);
    expect(bind.status).toBe(200);
    const profile = await request(app).get(`/api/profiles/${device}`).set("X-Device-Secret", SECRET);
    expect(profile.status).toBe(200);

    const mine = new Set([kept, second, mergedAway, someoneElses]);
    const listed = (await allListedCats()).filter((c) => mine.has(c.id));
    const firstFinds = listed.filter((c) => c.discovererSpotterCode === profile.body.spotterCode);

    expect(profile.body.uniqueCatsDiscovered).toBe(2);
    expect(firstFinds.map((c) => c.id).sort()).toEqual([kept, second].sort());
    expect(firstFinds.length).toBe(profile.body.uniqueCatsDiscovered);
    expect(listed.map((c) => c.id)).not.toContain(mergedAway);
  });
});
