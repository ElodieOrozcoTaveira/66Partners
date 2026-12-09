import request from "supertest";
import app from "../../src/app.js";
import { routes, routeSports, userSports, type LngLat } from "../../src/db/schema.js";
import { closeTestDb, createSport, createUser, resetAll, testDb } from "../helpers/db.js";

// Départs : Perpignan, Canet (~10 km), Prades (~39 km), Carcassonne (~75 km).
const PERPIGNAN: LngLat = [2.8956, 42.6986];
const CANET: LngLat = [3.0079, 42.7053];
const PRADES: LngLat = [2.422, 42.6175];
const CARCASSONNE: LngLat = [2.3491, 43.213];

/** Petit tracé de ~1,1 km vers le nord à partir de `start`. */
function lineFrom([lon, lat]: LngLat): LngLat[] {
  return [[lon, lat], [lon, lat + 0.005], [lon, lat + 0.01]];
}

async function insertRoute(
  overrides: Partial<typeof routes.$inferInsert> & { start: LngLat; sportIds: string[] }
): Promise<string> {
  const { start, sportIds, ...values } = overrides;
  const [row] = await testDb
    .insert(routes)
    .values({
      name: "Parcours",
      geom: lineFrom(start),
      distanceM: 10_000,
      ascentM: 300,
      descentM: 300,
      isLoop: false,
      difficulty: "EASY",
      terrain: { paved: 20, unpaved: 30, path: 50, unknown: 0 },
      source: "OSM",
      sourceRef: `relation/${Math.floor(Math.random() * 1e9)}`,
      sourceLicense: "ODbL-1.0",
      sourceAttribution: "© contributeurs OpenStreetMap",
      visibility: "PUBLIC",
      ...values,
    })
    .returning({ id: routes.id });
  await testDb.insert(routeSports).values(sportIds.map((sportId) => ({ routeId: row!.id, sportId })));
  return row!.id;
}

function search(token: string, query: Record<string, string | number>) {
  return request(app)
    .get("/api/routes")
    .query({ lat: PERPIGNAN[1], lng: PERPIGNAN[0], ...query })
    .set("Authorization", `Bearer ${token}`);
}

let hiking: string;
let cycling: string;

beforeEach(async () => {
  await resetAll();
  hiking = await createSport("Randonnée");
  cycling = await createSport("Cyclisme");
});

afterAll(async () => {
  await closeTestDb();
});

describe("GET /api/routes", () => {
  it("exige d'être connecté", async () => {
    const res = await request(app).get("/api/routes").query({ lat: 42.7, lng: 2.9 });
    expect(res.status).toBe(401);
  });

  it("refuse un rayon hors limites ou une position manquante", async () => {
    const { token } = await createUser();
    expect((await search(token, { radiusKm: 500 })).status).toBe(400);
    expect((await request(app).get("/api/routes").set("Authorization", `Bearer ${token}`)).status).toBe(400);
    expect((await search(token, { minKm: 20, maxKm: 5 })).status).toBe(400);
  });

  it("renvoie les parcours publics du rayon, du plus proche au plus loin", async () => {
    const { token } = await createUser();
    await insertRoute({ name: "Prades", start: PRADES, sportIds: [hiking] });
    await insertRoute({ name: "Canet", start: CANET, sportIds: [hiking] });
    await insertRoute({ name: "Carcassonne", start: CARCASSONNE, sportIds: [hiking] });

    const res = await search(token, {});
    expect(res.status).toBe(200);
    expect(res.body.radiusKm).toBe(50);
    expect(res.body.routes.map((route: { name: string }) => route.name)).toEqual(["Canet", "Prades"]);

    const [canet] = res.body.routes;
    expect(canet.sports).toEqual([{ id: hiking, name: "Randonnée", derived: false }]);
    expect(canet.distanceFromSearchM).toBeGreaterThan(9000);
    expect(canet.distanceFromSearchM).toBeLessThan(11000);
    expect(canet.start[0]).toBeCloseTo(CANET[0], 4);
    expect(canet.preview.length).toBeGreaterThanOrEqual(2);
    // Randonnée DIN 33466, 10 km / 300 m : 2,5 h + 1,6 h / 2 = 3,3 h → 200 min.
    expect(canet.estimatedDurationMin).toBe(200);

    const wider = await search(token, { radiusKm: 100 });
    expect(wider.body.routes).toHaveLength(3);
    const narrower = await search(token, { radiusKm: 20 });
    expect(narrower.body.routes.map((route: { name: string }) => route.name)).toEqual(["Canet"]);
  });

  it("applique les filtres", async () => {
    const { token } = await createUser();
    await insertRoute({ name: "Rando courte", start: CANET, sportIds: [hiking], distanceM: 6000, isLoop: true });
    await insertRoute({
      name: "Vélo",
      start: CANET,
      sportIds: [cycling],
      distanceM: 40_000,
      ascentM: 900,
      difficulty: "HARD",
      terrain: { paved: 90, unpaved: 10, path: 0, unknown: 0 },
    });
    await insertRoute({ name: "Sans D+", start: CANET, sportIds: [hiking], ascentM: null, difficulty: null });

    const names = async (query: Record<string, string | number>) =>
      (await search(token, query)).body.routes.map((route: { name: string }) => route.name).sort();

    expect(await names({ sportId: cycling })).toEqual(["Vélo"]);
    expect(await names({ maxKm: 8 })).toEqual(["Rando courte"]);
    expect(await names({ minKm: 20 })).toEqual(["Vélo"]);
    expect(await names({ loop: "true" })).toEqual(["Rando courte"]);
    expect(await names({ difficulty: "HARD" })).toEqual(["Vélo"]);
    expect(await names({ terrain: "paved" })).toEqual(["Vélo"]);
    // Dénivelé inconnu : exclu dès qu'un maximum est demandé.
    expect(await names({ maxAscent: 500 })).toEqual(["Rando courte"]);
  });

  it("ne montre pas les parcours privés, même ceux du membre", async () => {
    const owner = await createUser();
    await insertRoute({ name: "Privé", start: CANET, sportIds: [hiking], visibility: "PRIVATE", creatorId: owner.userId });
    await insertRoute({ name: "En attente", start: CANET, sportIds: [hiking], visibility: "PENDING", creatorId: owner.userId });
    expect((await search(owner.token, {})).body.routes).toEqual([]);
  });

  it("calcule la durée selon le niveau du membre dans le sport", async () => {
    const beginner = await createUser();
    const expert = await createUser();
    const running = await createSport("Running");
    await testDb.insert(userSports).values([
      { userId: beginner.userId, sportId: running, level: "BEGINNER" },
      { userId: expert.userId, sportId: running, level: "EXPERT" },
    ]);
    await insertRoute({ name: "Course", start: CANET, sportIds: [running], ascentM: 0, descentM: 0 });

    const [slow] = (await search(beginner.token, {})).body.routes;
    const [fast] = (await search(expert.token, {})).body.routes;
    // 10 km : 7,5 min/km → 75 min ; 4,25 min/km → 42,5 min → 45 (arrondi à 5).
    expect(slow.estimatedDurationMin).toBe(75);
    expect(fast.estimatedDurationMin).toBe(45);
  });
});

describe("GET /api/routes/:id", () => {
  it("renvoie la fiche complète d'un parcours public", async () => {
    const { token } = await createUser();
    const id = await insertRoute({
      name: "Boucle",
      description: "Belle boucle",
      start: CANET,
      sportIds: [hiking],
      minAltitudeM: 5,
      maxAltitudeM: 120,
      elevationProfile: [[0, 5], [500, 120], [1100, 6]],
      elevationSource: "IGN RGE ALTI®",
      sourceRef: "relation/42",
      sourceUpdatedAt: new Date("2026-05-01T10:00:00Z"),
    });

    const res = await request(app).get(`/api/routes/${id}`).set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.route).toMatchObject({
      id,
      name: "Boucle",
      description: "Belle boucle",
      sports: [{ id: hiking, name: "Randonnée", derived: false }],
      distanceM: 10_000,
      ascentM: 300,
      minAltitudeM: 5,
      maxAltitudeM: 120,
      elevationProfile: [[0, 5], [500, 120], [1100, 6]],
      elevationSource: "IGN RGE ALTI®",
      source: "OSM",
      sourceAttribution: "© contributeurs OpenStreetMap",
      sourceUrl: "https://www.openstreetmap.org/relation/42",
      sourceUpdatedAt: "2026-05-01T10:00:00.000Z",
      verifiedAt: null,
      isOwner: false,
      durationLevel: "INTERMEDIATE",
      estimatedDurationMin: 200,
    });
    expect(res.body.route.coordinates).toHaveLength(3);
    expect(res.body.route.end[1]).toBeCloseTo(CANET[1] + 0.01, 5);
  });

  it("cache un parcours privé aux autres membres (404), pas à son créateur", async () => {
    const owner = await createUser();
    const other = await createUser();
    const id = await insertRoute({ start: CANET, sportIds: [hiking], visibility: "PRIVATE", creatorId: owner.userId });

    const asOther = await request(app).get(`/api/routes/${id}`).set("Authorization", `Bearer ${other.token}`);
    expect(asOther.status).toBe(404);
    const asOwner = await request(app).get(`/api/routes/${id}`).set("Authorization", `Bearer ${owner.token}`);
    expect(asOwner.status).toBe(200);
    expect(asOwner.body.route.isOwner).toBe(true);
  });

  it("répond 404 pour un parcours inconnu et 400 pour un identifiant invalide", async () => {
    const { token } = await createUser();
    const unknown = await request(app)
      .get("/api/routes/00000000-0000-4000-8000-000000000000")
      .set("Authorization", `Bearer ${token}`);
    expect(unknown.status).toBe(404);
    const invalid = await request(app).get("/api/routes/abc").set("Authorization", `Bearer ${token}`);
    expect(invalid.status).toBe(400);
  });
});

describe("GET /api/routes/:id/gpx", () => {
  it("renvoie un GPX téléchargeable du tracé, avec la mention de source", async () => {
    const { token } = await createUser();
    const id = await insertRoute({ name: "Boucle des Étangs & co", start: CANET, sportIds: [hiking] });
    const res = await request(app).get(`/api/routes/${id}/gpx`).set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("application/gpx+xml");
    expect(res.headers["content-disposition"]).toBe('attachment; filename="boucle-des-etangs-co.gpx"');
    const gpx = res.text;
    expect(gpx).toContain('<gpx version="1.1"');
    expect(gpx).toContain("<name>Boucle des Étangs &amp; co</name>");
    expect(gpx).toContain("© OpenStreetMap contributors (ODbL)");
    expect(gpx.match(/<trkpt /g)).toHaveLength(3);
    expect(gpx).toContain(`<trkpt lat="${CANET[1].toFixed(6)}" lon="${CANET[0].toFixed(6)}"/>`);
  });

  it("applique la même visibilité que la fiche", async () => {
    const owner = await createUser();
    const other = await createUser();
    const id = await insertRoute({ start: CANET, sportIds: [hiking], visibility: "PRIVATE", creatorId: owner.userId });
    expect((await request(app).get(`/api/routes/${id}/gpx`).set("Authorization", `Bearer ${other.token}`)).status).toBe(404);
    expect((await request(app).get(`/api/routes/${id}/gpx`).set("Authorization", `Bearer ${owner.token}`)).status).toBe(200);
    expect((await request(app).get(`/api/routes/${id}/gpx`)).status).toBe(401);
  });
});
