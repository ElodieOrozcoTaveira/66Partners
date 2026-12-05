import { afterAll, beforeEach, describe, expect, it } from "@jest/globals";
import request from "supertest";
import { sql } from "drizzle-orm";
import app from "../../src/app.js";
import { closeTestDb, createSport, createTerritory, createUser, resetAll, testDb } from "../helpers/db.js";

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
// Perpignan ; Carcassonne est à ~75 km.
const PERPIGNAN = { latitude: 42.6994, longitude: 2.8947 };

async function practice(userId: string, sportId: string) {
  await testDb.execute(sql`insert into user_sports (user_id, sport_id, level) values (${userId}, ${sportId}, 'BEGINNER')`);
}

async function createActivity(token: string, sportId: string, extra: Record<string, unknown> = {}) {
  const res = await request(app)
    .post("/api/activities")
    .set(auth(token))
    .send({
      sportId,
      title: "Footing du soir",
      city: "Perpignan",
      ...PERPIGNAN,
      startDate: new Date(Date.now() + 86_400_000).toISOString(),
      levelRequired: "BEGINNER",
      maxParticipants: 6,
      ...extra,
    });
  expect(res.status).toBe(201);
  return res.body.activity.id as string;
}

async function notifiedUserIds(activityId: string): Promise<string[]> {
  const rows = await testDb.execute(
    sql`select users_id from notifications where type = 'NEW_ACTIVITY' and activity_id = ${activityId} order by users_id`
  );
  return rows.rows.map((row) => String(row.users_id)).sort();
}

beforeEach(async () => {
  await resetAll();
});

afterAll(async () => {
  await closeTestDb();
});

describe("Annonce des nouvelles activités aux membres", () => {
  it("prévient les membres du territoire qui pratiquent le sport, et seulement eux", async () => {
    const running = await createSport("Running");
    const velo = await createSport("Vélo");
    const orga = await createUser({ email: "orga@test.com", pseudo: "Camille" });
    const fan = await createUser({ email: "fan@test.com" });
    const otherSport = await createUser({ email: "velo@test.com" });
    const optedOut = await createUser({ email: "non@test.com" });
    const blocked = await createUser({ email: "bloque@test.com" });
    const other = await createTerritory({ code: "98", slug: `autre-territoire-${Date.now()}`, isActive: true });
    const elsewhere = await createUser({ email: "ailleurs@test.com", territoryCode: other.code });
    for (const user of [orga, fan, optedOut, blocked, elsewhere]) await practice(user.userId, running);
    await practice(otherSport.userId, velo);
    await request(app).patch("/api/users/me").set(auth(optedOut.token)).send({ notifyNewActivities: false });
    await request(app).post(`/api/users/${blocked.userId}/block`).set(auth(orga.token));

    const activityId = await createActivity(orga.token, running);

    expect(await notifiedUserIds(activityId)).toEqual([fan.userId]);
    const rows = await testDb.execute(sql`select contenu from notifications where activity_id = ${activityId}`);
    expect(String(rows.rows[0]?.contenu)).toMatch(/^Nouvelle sortie Running : « Footing du soir » à Perpignan, .+\. Proposée par Camille\.$/);
  });

  it("respecte le public d'une sortie réservée", async () => {
    const running = await createSport("Running");
    const orga = await createUser({ email: "orga@test.com" });
    const woman = await createUser({ email: "f@test.com" });
    const man = await createUser({ email: "h@test.com" });
    const unknown = await createUser({ email: "x@test.com" });
    await testDb.execute(sql`update users set gender = 'FEMALE' where id in (${orga.userId}, ${woman.userId})`);
    await testDb.execute(sql`update users set gender = 'MALE' where id = ${man.userId}`);
    for (const user of [orga, woman, man, unknown]) await practice(user.userId, running);

    const activityId = await createActivity(orga.token, running, { audience: "WOMEN" });

    expect(await notifiedUserIds(activityId)).toEqual([woman.userId]);
  });

  it("écarte les membres visibles sur la carte à plus de 50 km", async () => {
    const running = await createSport("Running");
    const orga = await createUser({ email: "orga@test.com" });
    const near = await createUser({ email: "proche@test.com" });
    const far = await createUser({ email: "loin@test.com" });
    const unknownPlace = await createUser({ email: "inconnu@test.com" });
    for (const user of [orga, near, far, unknownPlace]) await practice(user.userId, running);
    await testDb.execute(sql`insert into user_map_profiles (user_id, insee_code, sector_name, latitude, longitude) values
      (${near.userId}, '66037', 'Canet-en-Roussillon', 42.7058, 3.0088),
      (${far.userId}, '11069', 'Carcassonne', 43.213, 2.3491)`);

    const activityId = await createActivity(orga.token, running);

    expect(await notifiedUserIds(activityId)).toEqual([near.userId, unknownPlace.userId].sort());
  });

  it("enregistre la préférence du membre et la renvoie dans son profil", async () => {
    const user = await createUser({ email: "moi@test.com" });
    const before = await request(app).get("/api/users/me").set(auth(user.token));
    expect(before.body.user.notifyNewActivities).toBe(true);

    const res = await request(app).patch("/api/users/me").set(auth(user.token)).send({ notifyNewActivities: false });
    expect(res.status).toBe(200);
    const after = await request(app).get("/api/users/me").set(auth(user.token));
    expect(after.body.user.notifyNewActivities).toBe(false);
  });
});
