import { afterAll, beforeEach, describe, expect, it } from "@jest/globals";
import request from "supertest";
import app from "../../src/app.js";
import { closeTestDb, createUser, resetAll } from "../helpers/db.js";

const BIRTH_DATE = "1990-05-12";

function register(extra: Record<string, unknown>) {
  return request(app)
    .post("/api/auth/register")
    .send({
      pseudo: "Lucia",
      email: `lucia-${Math.random().toString(36).slice(2)}@test.com`,
      password: "motdepasse123",
      birthDate: BIRTH_DATE,
      termsAccepted: true,
      ...extra,
    });
}

beforeEach(async () => {
  await resetAll();
});

afterAll(async () => {
  await closeTestDb();
});

describe("Langue de l'interface", () => {
  it("enregistre la langue choisie à l'inscription et la renvoie dans le profil", async () => {
    const res = await register({ language: "es" });
    expect(res.status).toBe(201);
    const me = await request(app).get("/api/users/me").set("Authorization", `Bearer ${res.body.token}`);
    expect(me.body.user.language).toBe("es");
  });

  it("utilise le français par défaut", async () => {
    const res = await register({});
    expect(res.status).toBe(201);
    const me = await request(app).get("/api/users/me").set("Authorization", `Bearer ${res.body.token}`);
    expect(me.body.user.language).toBe("fr");
  });

  it("refuse une langue non prise en charge", async () => {
    const res = await register({ language: "de" });
    expect(res.status).toBe(400);
  });

  it("permet de changer de langue depuis son profil", async () => {
    const user = await createUser({ email: "moi@test.com" });
    const patch = await request(app).patch("/api/users/me").set("Authorization", `Bearer ${user.token}`).send({ language: "es" });
    expect(patch.status).toBe(200);
    const me = await request(app).get("/api/users/me").set("Authorization", `Bearer ${user.token}`);
    expect(me.body.user.language).toBe("es");
  });
});
