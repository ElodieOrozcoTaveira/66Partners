import request from "supertest";
import { eq } from "drizzle-orm";
import app from "../../src/app.js";
import { routes, routeSports, userReports, type LngLat } from "../../src/db/schema.js";
import { recomputeDerivedSports } from "../../src/services/osmRouteImport.services.js";
import { signAdminToken } from "../../src/utils/adminJwt.js";
import { closeTestDb, createSport, createUser, resetAll, testDb } from "../helpers/db.js";

// Phase 4 : favoris, parcours d'une activité, signalement, proposition à la
// communauté, sports déduits (Trail, Running).

const CANET: LngLat = [3.0079, 42.7053];
const futureDate = () => new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

async function insertRoute(
  values: Partial<typeof routes.$inferInsert> & { sportIds: string[]; derived?: boolean }
): Promise<string> {
  const { sportIds, derived, ...rest } = values;
  const [row] = await testDb
    .insert(routes)
    .values({
      name: "Parcours",
      geom: [CANET, [CANET[0], CANET[1] + 0.01]],
      distanceM: 10_000,
      ascentM: 100,
      descentM: 100,
      isLoop: false,
      terrain: { paved: 40, unpaved: 40, path: 20, unknown: 0 },
      source: "OSM",
      sourceRef: `relation/${Math.floor(Math.random() * 1e9)}`,
      visibility: "PUBLIC",
      ...rest,
    })
    .returning({ id: routes.id });
  await testDb.insert(routeSports).values(sportIds.map((sportId) => ({ routeId: row!.id, sportId, derived: !!derived })));
  return row!.id;
}

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

let hiking: string;
let trail: string;
let running: string;

beforeEach(async () => {
  await resetAll();
  hiking = await createSport("Randonnée");
  trail = await createSport("Trail");
  running = await createSport("Running");
});

afterAll(async () => {
  await closeTestDb();
});

describe("Favoris", () => {
  it("ajoute, liste et retire un favori ; refuse un parcours invisible", async () => {
    const { token } = await createUser();
    const other = await createUser();
    const id = await insertRoute({ name: "Boucle", sportIds: [hiking] });
    const hidden = await insertRoute({ sportIds: [hiking], visibility: "PRIVATE", creatorId: other.userId, source: "GENERATED", sourceRef: null });

    expect((await request(app).put(`/api/routes/${id}/favorite`).set(auth(token))).status).toBe(200);
    expect((await request(app).put(`/api/routes/${id}/favorite`).set(auth(token))).status).toBe(200);
    expect((await request(app).put(`/api/routes/${hidden}/favorite`).set(auth(token))).status).toBe(404);

    const list = await request(app).get("/api/routes/favorites").set(auth(token));
    expect(list.body.routes.map((route: { name: string }) => route.name)).toEqual(["Boucle"]);
    expect((await request(app).get(`/api/routes/${id}`).set(auth(token))).body.route.isFavorite).toBe(true);

    expect((await request(app).delete(`/api/routes/${id}/favorite`).set(auth(token))).status).toBe(200);
    expect((await request(app).get("/api/routes/favorites").set(auth(token))).body.routes).toEqual([]);
  });
});

describe("Parcours d'une activité", () => {
  function createActivity(token: string, extra: Record<string, unknown>) {
    return request(app)
      .post("/api/activities")
      .set(auth(token))
      .send({
        title: "Sortie trail",
        city: "Canet-en-Roussillon",
        startDate: futureDate(),
        levelRequired: "BEGINNER",
        maxParticipants: 5,
        sportId: trail,
        ...extra,
      });
  }

  it("attache un parcours privé du créateur, visible ensuite des autres membres", async () => {
    const owner = await createUser();
    const other = await createUser();
    const routeId = await insertRoute({
      sportIds: [trail],
      visibility: "PRIVATE",
      creatorId: owner.userId,
      source: "GENERATED",
      sourceRef: null,
    });
    expect((await request(app).get(`/api/routes/${routeId}`).set(auth(other.token))).status).toBe(404);

    const created = await createActivity(owner.token, { routeId });
    expect(created.status).toBe(201);
    expect(created.body.activity.routeId).toBe(routeId);

    const activity = await request(app).get(`/api/activities/${created.body.activity.id}`).set(auth(other.token));
    expect(activity.body.activity.routeId).toBe(routeId);
    expect((await request(app).get(`/api/routes/${routeId}`).set(auth(other.token))).status).toBe(200);
    // Toujours absent de la découverte.
    const list = await request(app)
      .get("/api/routes")
      .query({ lat: CANET[1], lng: CANET[0] })
      .set(auth(other.token));
    expect(list.body.routes).toEqual([]);
  });

  it("refuse d'attacher le parcours privé d'un autre membre", async () => {
    const owner = await createUser();
    const other = await createUser();
    const routeId = await insertRoute({ sportIds: [trail], visibility: "PRIVATE", creatorId: owner.userId, source: "GENERATED", sourceRef: null });
    const res = await createActivity(other.token, { routeId });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe("ROUTE_NOT_AVAILABLE");
  });

  it("modifie ou retire le parcours d'une activité", async () => {
    const owner = await createUser();
    const first = await insertRoute({ sportIds: [trail] });
    const second = await insertRoute({ sportIds: [trail] });
    const activityId = (await createActivity(owner.token, { routeId: first })).body.activity.id;
    const changed = await request(app).patch(`/api/activities/${activityId}`).set(auth(owner.token)).send({ routeId: second });
    expect(changed.body.activity.routeId).toBe(second);
    const removed = await request(app).patch(`/api/activities/${activityId}`).set(auth(owner.token)).send({ routeId: null });
    expect(removed.body.activity.routeId).toBeNull();
  });
});

describe("Signalement d'un parcours", () => {
  it("signale un parcours visible, avec copie du nom pour la modération", async () => {
    const { token } = await createUser();
    const id = await insertRoute({ name: "Sentier fermé", startCity: "Canet", sportIds: [hiking] });
    const res = await request(app)
      .post("/api/reports")
      .set(auth(token))
      .send({ context: "ROUTE", targetId: id, reason: "DANGEROUS", details: "Éboulement" });
    expect(res.status).toBe(201);
    const [report] = await testDb.select().from(userReports).where(eq(userReports.targetId, id));
    expect(report).toMatchObject({ context: "ROUTE", reportedUserId: null, reason: "DANGEROUS" });
    expect(report!.targetExcerpt).toContain("Sentier fermé (Canet)");

    const other = await createUser();
    const hidden = await insertRoute({ sportIds: [hiking], visibility: "PRIVATE", creatorId: other.userId, source: "GENERATED", sourceRef: null });
    const refused = await request(app)
      .post("/api/reports")
      .set(auth(token))
      .send({ context: "ROUTE", targetId: hidden, reason: "SPAM" });
    expect(refused.status).toBe(404);
  });
});

describe("Proposition à la communauté", () => {
  it("propose, retire, puis l'admin publie ou refuse", async () => {
    const owner = await createUser();
    const other = await createUser();
    const id = await insertRoute({ name: "Ma boucle", sportIds: [running], visibility: "PRIVATE", creatorId: owner.userId, source: "GENERATED", sourceRef: null });
    const admin = { Authorization: `Bearer ${signAdminToken()}` };

    expect((await request(app).post(`/api/routes/${id}/propose`).set(auth(other.token))).status).toBe(409);
    expect((await request(app).post(`/api/routes/${id}/propose`).set(auth(owner.token))).body.visibility).toBe("PENDING");
    expect((await request(app).post(`/api/routes/${id}/withdraw`).set(auth(owner.token))).body.visibility).toBe("PRIVATE");
    await request(app).post(`/api/routes/${id}/propose`).set(auth(owner.token));

    expect((await request(app).get("/api/admin/routes/pending")).status).toBe(401);
    const pending = await request(app).get("/api/admin/routes/pending").set(admin);
    expect(pending.body.routes).toHaveLength(1);
    expect(pending.body.routes[0]).toMatchObject({ id, name: "Ma boucle", visibility: "PENDING" });
    expect(pending.body.routes[0].creator.id).toBe(owner.userId);
    expect(pending.body.routes[0].coordinates).toHaveLength(2);

    expect((await request(app).patch(`/api/admin/routes/${id}`).set(admin).send({ decision: "MAYBE" })).status).toBe(400);
    expect((await request(app).patch(`/api/admin/routes/${id}`).set(admin).send({ decision: "APPROVE" })).status).toBe(200);
    const detail = await request(app).get(`/api/routes/${id}`).set(auth(other.token));
    expect(detail.body.route).toMatchObject({ visibility: "PUBLIC", verifiedAt: null });
    // Déjà publié : plus de décision possible.
    expect((await request(app).patch(`/api/admin/routes/${id}`).set(admin).send({ decision: "REJECT" })).status).toBe(409);
  });

  it("ne propose qu'un parcours généré et privé", async () => {
    const owner = await createUser();
    const osm = await insertRoute({ sportIds: [hiking], creatorId: owner.userId });
    expect((await request(app).post(`/api/routes/${osm}/propose`).set(auth(owner.token))).status).toBe(409);
  });
});

describe("Sports déduits des itinéraires de randonnée", () => {
  it("ajoute Trail et, si le parcours est roulant, Running", async () => {
    const { token } = await createUser();
    const flat = await insertRoute({ name: "Plat", sportIds: [hiking], distanceM: 8000, ascentM: 60, terrain: { paved: 50, unpaved: 40, path: 10, unknown: 0 } });
    const steep = await insertRoute({ name: "Raide", sportIds: [hiking], distanceM: 8000, ascentM: 600 });
    const long = await insertRoute({ name: "Long", sportIds: [hiking], distanceM: 70_000, ascentM: 900 });
    const unknownAscent = await insertRoute({ name: "Sans D+", sportIds: [hiking], distanceM: 8000, ascentM: null });

    expect(await recomputeDerivedSports()).toBe(4); // Plat ×2, Raide, Sans D+ (Trail)
    // Idempotent.
    expect(await recomputeDerivedSports()).toBe(4);

    const sportsOf = async (id: string) =>
      (await request(app).get(`/api/routes/${id}`).set(auth(token))).body.route.sports.map(
        (sport: { name: string; derived: boolean }) => `${sport.name}${sport.derived ? "*" : ""}`
      );
    expect(await sportsOf(flat)).toEqual(["Randonnée", "Running*", "Trail*"]);
    expect(await sportsOf(steep)).toEqual(["Randonnée", "Trail*"]);
    expect(await sportsOf(long)).toEqual(["Randonnée"]);
    expect(await sportsOf(unknownAscent)).toEqual(["Randonnée", "Trail*"]);

    // Le filtre par sport inclut les parcours déduits.
    const runningList = await request(app)
      .get("/api/routes")
      .query({ lat: CANET[1], lng: CANET[0], sportId: running })
      .set(auth(token));
    expect(runningList.body.routes.map((route: { name: string }) => route.name)).toEqual(["Plat"]);
  });
});
