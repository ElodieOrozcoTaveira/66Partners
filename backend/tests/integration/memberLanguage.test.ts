import { afterAll, beforeEach, describe, expect, it } from "@jest/globals";
import request from "supertest";
import { sql } from "drizzle-orm";
import app from "../../src/app.js";
import { reminderMessage } from "../../src/services/activityReminder.services.js";
import { welcomeEmailTemplate } from "../../src/services/emailTemplates/welcome.template.js";
import { resetPasswordEmailTemplate } from "../../src/services/emailTemplates/resetPassword.template.js";
import { closeTestDb, createSport, createUser, resetAll, testDb } from "../helpers/db.js";

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
const PERPIGNAN = { latitude: 42.6994, longitude: 2.8947 };
const brand = { brandName: "66Partners", territoryName: "Pyrénées-Orientales" } as Parameters<typeof welcomeEmailTemplate>[1];

async function practice(userId: string, sportId: string) {
  await testDb.execute(sql`insert into user_sports (user_id, sport_id, level) values (${userId}, ${sportId}, 'BEGINNER')`);
}

async function createActivity(token: string, sportId: string) {
  const res = await request(app)
    .post("/api/activities")
    .set(auth(token))
    .send({
      sportId,
      title: "Rando du Canigou",
      city: "Prades",
      ...PERPIGNAN,
      startDate: new Date(Date.now() + 86_400_000).toISOString(),
      levelRequired: "BEGINNER",
      maxParticipants: 6,
    });
  expect(res.status).toBe(201);
  return res.body.activity.id as string;
}

/** Les notifications partent en tâche de fond : on attend qu'elles soient écrites. */
async function notificationFor(userId: string, type: string): Promise<string> {
  for (let attempt = 0; attempt < 40; attempt++) {
    const rows = await testDb.execute(sql`select contenu from notifications where users_id = ${userId} and type = ${type}`);
    if (rows.rows[0]) return String(rows.rows[0].contenu);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`Aucune notification ${type}`);
}

beforeEach(async () => {
  await resetAll();
});

afterAll(async () => {
  await closeTestDb();
});

describe("Notifications et e-mails dans la langue du membre", () => {
  it("annonce une nouvelle activité à chacun dans sa langue", async () => {
    const rando = await createSport("Randonnée");
    const orga = await createUser({ pseudo: "Camille" });
    const lucia = await createUser({ language: "es" });
    const emma = await createUser({ language: "en" });
    const paul = await createUser();
    for (const user of [orga, lucia, emma, paul]) await practice(user.userId, rando);

    await createActivity(orga.token, rando);

    expect(await notificationFor(lucia.userId, "NEW_ACTIVITY")).toMatch(
      /^Nueva salida de Senderismo: «Rando du Canigou» en Prades, .+\. Propuesta por Camille\.$/,
    );
    expect(await notificationFor(emma.userId, "NEW_ACTIVITY")).toMatch(
      /^New Hiking outing: "Rando du Canigou" in Prades, .+\. Organised by Camille\.$/,
    );
    expect(await notificationFor(paul.userId, "NEW_ACTIVITY")).toMatch(
      /^Nouvelle sortie Randonnée : « Rando du Canigou » à Prades, .+\. Proposée par Camille\.$/,
    );
  });

  it("prévient l'organisateur hispanophone d'une demande de participation en espagnol", async () => {
    const sport = await createSport("Running");
    const orga = await createUser({ language: "es" });
    const marc = await createUser({ pseudo: "Marc" });
    const activityId = await createActivity(orga.token, sport);

    const join = await request(app).post(`/api/activities/${activityId}/join`).set(auth(marc.token));
    expect(join.status).toBe(201);

    expect(await notificationFor(orga.userId, "PARTICIPATION_REQUESTED")).toBe("Marc quiere unirse a «Rando du Canigou»");
  });

  it("rédige les rappels dans la langue du membre, avec l'heure à son format", () => {
    const now = new Date("2026-06-10T08:00:00Z");
    const start = new Date("2026-06-11T04:00:00Z"); // 06:00 à Paris, le lendemain
    const activity = { title: "Sortie trail", city: "Toulouse", startDate: start };
    expect(reminderMessage("DAY", activity, now, "es")).toBe("Recordatorio: «Sortie trail» mañana a las 06:00 (Toulouse).");
    expect(reminderMessage("DAY", activity, now, "en")).toBe('Reminder: "Sortie trail" tomorrow at 06:00 (Toulouse).');
    expect(reminderMessage("DAY", activity, now)).toBe("Rappel : « Sortie trail » demain à 06h00 (Toulouse).");
  });

  it("écrit les e-mails dans la langue du membre", () => {
    const es = welcomeEmailTemplate("Lucía", brand, "es");
    expect(es).toContain('<html lang="es">');
    expect(es).toContain("Bienvenido/a, Lucía 👋");
    expect(es).toContain("Descubrir las actividades");
    expect(es).not.toContain("Découvrir les activités");

    const en = resetPasswordEmailTemplate("Emma", "https://exemple.test/reset", brand, "en");
    expect(en).toContain('<html lang="en">');
    expect(en).toContain("Choose a new password");
    expect(en).toContain("Hi Emma, you asked to reset the password");

    const fr = resetPasswordEmailTemplate("Paul", "https://exemple.test/reset", brand);
    expect(fr).toContain('<html lang="fr">');
    expect(fr).toContain("Choisir un nouveau mot de passe");
  });
});
