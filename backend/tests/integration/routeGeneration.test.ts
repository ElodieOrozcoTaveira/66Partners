import { jest } from "@jest/globals";
import request from "supertest";
import { eq } from "drizzle-orm";
import app from "../../src/app.js";
import { routeGenerations, userSports, type LngLat } from "../../src/db/schema.js";
import { destinationPoint } from "../../src/services/routeGeneration.services.js";
import { closeTestDb, createSport, createUser, resetAll, testDb } from "../helpers/db.js";

// Aucun appel réseau réel : ORS, IGN et geo.api sont simulés.
const PERPIGNAN = { lat: 42.6986, lng: 2.8956 };

/** Boucle carrée de ~4,4 km autour du départ, en 3D (altitudes SRTM simulées). */
const LOOP: [number, number, number][] = [
  [2.8956, 42.6986, 30],
  [2.9056, 42.6986, 35],
  [2.9056, 42.7086, 60],
  [2.8956, 42.7086, 40],
  [2.8956, 42.6986, 30],
];

function orsResponse(coordinates = LOOP, distance = 4400) {
  return {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        geometry: { type: "LineString", coordinates },
        properties: {
          summary: { distance, duration: 3000 },
          segments: [
            {
              steps: [
                { type: 11, name: "Rue Raphael", distance: 820, way_points: [0, 1] },
                { type: 0, name: "-", distance: 1100, way_points: [1, 2] },
                { type: 7, name: "Rond-point", distance: 900, way_points: [2, 3], exit_number: 2 },
                { type: 10, name: "", distance: 0, way_points: [4, 4] },
              ],
            },
          ],
          // Surface : asphalte puis terre ; type de voie : rue, sentier.
          extras: {
            surface: { values: [[0, 2, 3], [2, 4, 11]] },
            waytype: { values: [[0, 2, 3], [2, 4, 4]] },
          },
        },
      },
    ],
  };
}

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

let fetchMock: jest.SpiedFunction<typeof fetch>;
let orsBodies: Record<string, unknown>[];
let orsReply: () => Response;
let ignAvailable: boolean;

let hiking: string;
let cycling: string;
let tennis: string;

beforeEach(async () => {
  await resetAll();
  hiking = await createSport("Randonnée");
  cycling = await createSport("Cyclisme");
  tennis = await createSport("Tennis");
  process.env.ORS_API_KEY = "test-key";
  delete process.env.ROUTE_GENERATIONS_PER_USER_DAY;
  delete process.env.ROUTE_GENERATIONS_GLOBAL_DAY;
  orsBodies = [];
  orsReply = () => jsonResponse(orsResponse());
  ignAvailable = true;

  fetchMock = jest.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.includes("openrouteservice")) {
      expect((init?.headers as Record<string, string>).Authorization).toBe("test-key");
      orsBodies.push(JSON.parse(String(init?.body)));
      return orsReply();
    }
    if (url.includes("elevationLine")) {
      if (!ignAvailable) return jsonResponse({}, 500);
      return jsonResponse({
        elevations: [12, 20, 48, 30, 12].map((z, index) => ({ lon: 2.8956 + index * 0.002, lat: 42.6986, z })),
      });
    }
    if (url.includes("geo.api.gouv.fr")) {
      return jsonResponse([{ nom: "Perpignan", code: "66136", codeDepartement: "66" }]);
    }
    throw new Error(`Appel réseau inattendu : ${url}`);
  });
});

afterEach(() => {
  fetchMock.mockRestore();
});

afterAll(async () => {
  await closeTestDb();
});

function generate(token: string, body: Record<string, unknown>) {
  return request(app).post("/api/routes/generate").set("Authorization", `Bearer ${token}`).send(body);
}

const loopRequest = (sportId: string, extra: Record<string, unknown> = {}) => ({
  sportId,
  type: "LOOP",
  start: PERPIGNAN,
  distanceKm: 4.5,
  ...extra,
});

describe("POST /api/routes/generate", () => {
  it("exige d'être connecté et valide la demande", async () => {
    expect((await request(app).post("/api/routes/generate").send(loopRequest(hiking))).status).toBe(401);
    const { token } = await createUser();
    // Boucle avec arrivée, distance manquante, sport non générable, distance hors bornes.
    expect((await generate(token, loopRequest(hiking, { end: PERPIGNAN }))).status).toBe(400);
    expect((await generate(token, { sportId: hiking, type: "LOOP", start: PERPIGNAN })).status).toBe(400);
    expect((await generate(token, loopRequest(tennis))).status).toBe(400);
    expect((await generate(token, loopRequest(hiking, { distanceKm: 60 }))).status).toBe(422);
    expect(orsBodies).toHaveLength(0);
  });

  it("calcule une boucle : altimétrie IGN, terrain, instructions sans texte", async () => {
    const { token } = await createUser();
    const res = await generate(token, loopRequest(hiking));
    expect(res.status).toBe(200);

    const [body] = orsBodies;
    expect(body).toMatchObject({
      coordinates: [[2.8956, 42.6986]],
      elevation: true,
      extra_info: ["surface", "waytype"],
      options: { round_trip: { length: 4500, points: 3, seed: 0 }, avoid_features: ["ferries", "fords"] },
    });
    // Pas de préférence de pente pour la marche.
    expect((body!.options as Record<string, unknown>).profile_params).toBeUndefined();

    const generation = res.body.generation;
    expect(generation).toMatchObject({
      sport: { id: hiking, name: "Randonnée" },
      type: "LOOP",
      requestedDistanceM: 4500,
      distanceM: 4400,
      isLoop: true,
      ascentM: 36,
      descentM: 36,
      minAltitudeM: 12,
      maxAltitudeM: 48,
      elevationSource: "IGN RGE ALTI®",
      startCity: "Perpignan",
      departmentCode: "66",
      difficulty: "EASY",
      durationLevel: "INTERMEDIATE",
      savedRouteId: null,
      quota: { used: 1, limit: 20, available: true },
    });
    expect(generation.sourceAttribution).toContain("openrouteservice");
    expect(generation.coordinates).toEqual(LOOP.map(([lon, lat]) => [lon, lat]));
    expect(generation.terrain.paved + generation.terrain.path).toBe(100);
    expect(generation.terrain.paved).toBeGreaterThan(40);
    expect(generation.instructions).toEqual([
      { type: 11, name: "Rue Raphael", distanceM: 820, at: 0 },
      { type: 0, name: null, distanceM: 1100, at: 1 },
      { type: 7, name: "Rond-point", distanceM: 900, at: 2, exit: 2 },
      { type: 10, name: null, distanceM: 0, at: 4 },
    ]);
  });

  it("à vélo, transmet la préférence de pente selon le niveau du membre", async () => {
    const { token, userId } = await createUser();
    await testDb.insert(userSports).values({ userId, sportId: cycling, level: "EXPERT" });
    const res = await generate(token, loopRequest(cycling, { distanceKm: 30 }));
    expect(res.status).toBe(200);
    expect(orsBodies[0]!.options).toMatchObject({
      profile_params: { weightings: { steepness_difficulty: 3 } },
      avoid_features: ["ferries", "fords", "steps"],
    });
    expect(res.body.generation.durationLevel).toBe("EXPERT");
  });

  it("se replie sur les altitudes ORS (SRTM) si l'IGN est indisponible", async () => {
    ignAvailable = false;
    const { token } = await createUser();
    const res = await generate(token, loopRequest(hiking));
    expect(res.status).toBe(200);
    expect(res.body.generation.elevationSource).toBe("SRTM (openrouteservice)");
    expect(res.body.generation.ascentM).toBe(30);
  });

  it("sert la même demande depuis le cache, sans appel ni quota consommé", async () => {
    const first = await createUser();
    const second = await createUser();
    await generate(first.token, loopRequest(hiking));
    // Départ à quelques mètres près : même tracé.
    const res = await generate(second.token, loopRequest(hiking, { start: { lat: 42.69862, lng: 2.89558 } }));
    expect(res.status).toBe(200);
    expect(orsBodies).toHaveLength(1);
    expect(res.body.generation.quota.used).toBe(0);

    // « Générer un autre » : nouvelle variante, nouvel appel.
    await generate(second.token, loopRequest(hiking, { variant: 1 }));
    expect(orsBodies).toHaveLength(2);
    expect((orsBodies[1]!.options as { round_trip: { seed: number } }).round_trip.seed).toBe(1);
  });

  const replyDistances = (distances: (number | "error")[]) => {
    let index = 0;
    orsReply = () => {
      const distance = distances[Math.min(index++, distances.length - 1)]!;
      return distance === "error"
        ? jsonResponse({ error: { code: 2099, message: "Unknown error" } }, 500)
        : jsonResponse(orsResponse(LOOP, distance));
    };
  };
  const askedLengths = () => orsBodies.map((body) => (body.options as { round_trip: { length: number } }).round_trip.length);

  it("boucle trop longue : redemande avec une longueur corrigée", async () => {
    const { token } = await createUser();
    replyDistances([12_000, 6_300]);
    const res = await generate(token, loopRequest(hiking, { distanceKm: 6 }));
    expect(res.status).toBe(200);
    // 6 km demandés, 12 km obtenus : on redemande 3 km, même variante.
    expect(askedLengths()).toEqual([6000, 3000]);
    expect((orsBodies[1]!.options as { round_trip: { seed: number } }).round_trip.seed).toBe(0);
    expect(res.body.generation.distanceM).toBe(6300);
    const [generation] = await testDb.select().from(routeGenerations);
    expect(generation!.orsCalls).toBe(2);
    expect(res.body.generation.quota.used).toBe(1);
  });

  it("garde le tracé le plus proche après trois essais", async () => {
    const { token } = await createUser();
    replyDistances([12_000, 4_000, 7_500]);
    const res = await generate(token, loopRequest(hiking, { distanceKm: 6 }));
    expect(res.status).toBe(200);
    expect(orsBodies).toHaveLength(3);
    expect(res.body.generation.distanceM).toBe(7500);
  });

  it("garde le premier tracé si l'essai de correction échoue", async () => {
    const { token } = await createUser();
    replyDistances([12_000, "error"]);
    const res = await generate(token, loopRequest(hiking, { distanceKm: 6 }));
    expect(res.status).toBe(200);
    expect(orsBodies).toHaveLength(2);
    expect(res.body.generation.distanceM).toBe(12_000);
  });

  it("aller simple sans arrivée : vise un point dans la direction de la variante", async () => {
    const { token } = await createUser();
    const res = await generate(token, { sportId: hiking, type: "ONE_WAY", start: PERPIGNAN, distanceKm: 13 });
    expect(res.status).toBe(200);
    const coordinates = orsBodies[0]!.coordinates as LngLat[];
    expect(coordinates[0]).toEqual([2.8956, 42.6986]);
    // Variante 0 : plein nord, à 13 km / 1,3 = 10 km.
    expect(coordinates[1]).toEqual(destinationPoint([2.8956, 42.6986], 0, 10_000));
    expect(coordinates[1]![1]).toBeCloseTo(42.6986 + 0.0899, 3);
    expect(res.body.generation.type).toBe("ONE_WAY");
    expect(res.body.generation.isLoop).toBe(false);
  });

  it("réessaie dans une autre direction quand aucun chemin n'atteint le point", async () => {
    const { token } = await createUser();
    let calls = 0;
    orsReply = () => {
      calls += 1;
      return calls === 1
        ? jsonResponse({ error: { code: 2010, message: "Could not find routable point" } }, 404)
        : jsonResponse(orsResponse(LOOP, 13_200));
    };
    const res = await generate(token, { sportId: hiking, type: "ONE_WAY", start: PERPIGNAN, distanceKm: 13 });
    expect(res.status).toBe(200);
    expect(orsBodies).toHaveLength(2);
    const [generation] = await testDb.select().from(routeGenerations);
    expect(generation!.orsCalls).toBe(2);
  });

  it("traduit un échec ORS en message clair et le compte dans le quota", async () => {
    const { token } = await createUser();
    orsReply = () => jsonResponse({ error: { code: 2009, message: "Route could not be found" } }, 404);
    const res = await generate(token, loopRequest(hiking));
    expect(res.status).toBe(422);
    expect(res.body.code).toBe("GENERATION_NO_ROUTE");
    const quota = await request(app).get("/api/routes/generations/quota").set("Authorization", `Bearer ${token}`);
    expect(quota.body.quota).toEqual({ used: 1, limit: 20, available: true });
  });

  it("applique le quota par membre et le budget global", async () => {
    process.env.ROUTE_GENERATIONS_PER_USER_DAY = "2";
    const { token } = await createUser();
    expect((await generate(token, loopRequest(hiking, { variant: 1 }))).status).toBe(200);
    expect((await generate(token, loopRequest(hiking, { variant: 2 }))).status).toBe(200);
    const blocked = await generate(token, loopRequest(hiking, { variant: 3 }));
    expect(blocked.status).toBe(429);
    expect(blocked.body.code).toBe("GENERATION_QUOTA_REACHED");
    // Une demande déjà en cache reste servie.
    expect((await generate(token, loopRequest(hiking, { variant: 1 }))).status).toBe(200);

    process.env.ROUTE_GENERATIONS_GLOBAL_DAY = "2";
    const other = await createUser();
    const budget = await generate(other.token, loopRequest(hiking, { variant: 9 }));
    expect(budget.status).toBe(503);
    expect(budget.body.code).toBe("GENERATION_BUDGET_REACHED");
    expect(orsBodies).toHaveLength(2);
  });

  it("est indisponible sans clé ORS", async () => {
    delete process.env.ORS_API_KEY;
    const { token } = await createUser();
    const res = await generate(token, loopRequest(hiking));
    expect(res.status).toBe(503);
    expect(res.body.code).toBe("GENERATION_UNAVAILABLE");
  });
});

describe("Enregistrement et « Mes parcours »", () => {
  async function generated(token: string) {
    const res = await generate(token, loopRequest(hiking));
    return res.body.generation.id as string;
  }

  function save(token: string, generationId: string, body: Record<string, unknown> = { name: "Ma boucle" }) {
    return request(app)
      .post(`/api/routes/generations/${generationId}/save`)
      .set("Authorization", `Bearer ${token}`)
      .send(body);
  }

  it("enregistre un parcours généré en privé, une seule fois", async () => {
    const { token, userId } = await createUser();
    const generationId = await generated(token);

    expect((await save(token, generationId, { name: "a" })).status).toBe(400);
    const res = await save(token, generationId, { name: "Ma boucle", description: "Par les quais" });
    expect(res.status).toBe(201);
    const routeId = res.body.route.id;
    expect((await save(token, generationId)).body.route.id).toBe(routeId);

    const detail = await request(app).get(`/api/routes/${routeId}`).set("Authorization", `Bearer ${token}`);
    expect(detail.body.route).toMatchObject({
      name: "Ma boucle",
      description: "Par les quais",
      source: "GENERATED",
      visibility: "PRIVATE",
      isOwner: true,
      verifiedAt: null,
      sourceUrl: null,
      distanceM: 4400,
      ascentM: 36,
      elevationSource: "IGN RGE ALTI®",
      sports: [{ id: hiking, name: "Randonnée", derived: false }],
    });
    expect(detail.body.route.instructions).toHaveLength(4);

    const [generation] = await testDb.select().from(routeGenerations).where(eq(routeGenerations.userId, userId));
    expect(generation!.savedRouteId).toBe(routeId);

    // Privé : absent de la découverte.
    const list = await request(app)
      .get("/api/routes")
      .query({ lat: PERPIGNAN.lat, lng: PERPIGNAN.lng })
      .set("Authorization", `Bearer ${token}`);
    expect(list.body.routes).toEqual([]);
  });

  it("exporte en GPX une génération du membre, sans l'enregistrer", async () => {
    const owner = await createUser();
    const other = await createUser();
    const generationId = await generated(owner.token);
    const res = await request(app)
      .get(`/api/routes/generations/${generationId}/gpx`)
      .query({ name: "Ma boucle" })
      .set("Authorization", `Bearer ${owner.token}`);
    expect(res.status).toBe(200);
    expect(res.headers["content-disposition"]).toBe('attachment; filename="ma-boucle.gpx"');
    expect(res.text.match(/<trkpt /g)).toHaveLength(LOOP.length);
    expect(res.text).toContain("Not waymarked, not verified on the ground");
    const forbidden = await request(app)
      .get(`/api/routes/generations/${generationId}/gpx`)
      .set("Authorization", `Bearer ${other.token}`);
    expect(forbidden.status).toBe(404);
  });

  it("refuse d'enregistrer la génération d'un autre membre", async () => {
    const owner = await createUser();
    const other = await createUser();
    const generationId = await generated(owner.token);
    expect((await save(other.token, generationId)).status).toBe(404);
  });

  it("liste mes parcours et permet de les supprimer", async () => {
    const owner = await createUser();
    const other = await createUser();
    const routeId = (await save(owner.token, await generated(owner.token))).body.route.id;

    const mine = await request(app).get("/api/routes/mine").set("Authorization", `Bearer ${owner.token}`);
    expect(mine.status).toBe(200);
    expect(mine.body.routes).toHaveLength(1);
    expect(mine.body.routes[0]).toMatchObject({
      id: routeId,
      name: "Ma boucle",
      visibility: "PRIVATE",
      source: "GENERATED",
      distanceFromSearchM: null,
    });
    const othersList = await request(app).get("/api/routes/mine").set("Authorization", `Bearer ${other.token}`);
    expect(othersList.body.routes).toEqual([]);

    expect(
      (await request(app).delete(`/api/routes/${routeId}`).set("Authorization", `Bearer ${other.token}`)).status
    ).toBe(404);
    expect(
      (await request(app).delete(`/api/routes/${routeId}`).set("Authorization", `Bearer ${owner.token}`)).status
    ).toBe(200);
    expect(
      (await request(app).get(`/api/routes/${routeId}`).set("Authorization", `Bearer ${owner.token}`)).status
    ).toBe(404);
  });
});

describe("purge des demandes de génération", () => {
  it("supprime les demandes de plus de 30 jours et garde les récentes", async () => {
    const { userId } = await createUser();
    const old = new Date(Date.now() - 31 * 24 * 60 * 60 * 1000);
    await testDb.insert(routeGenerations).values([
      { userId, params: {}, paramsHash: "a".repeat(64), createdAt: old },
      { userId, params: {}, paramsHash: "b".repeat(64) },
    ]);
    const { RouteGenerationService } = await import("../../src/services/routeGeneration.services.js");
    expect(await RouteGenerationService.purgeOld()).toBe(1);
    const left = await testDb.select({ hash: routeGenerations.paramsHash }).from(routeGenerations);
    expect(left).toEqual([{ hash: "b".repeat(64) }]);
  });
});
