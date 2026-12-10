import { jest } from "@jest/globals";
import { eq } from "drizzle-orm";
import { routes, routeSports, sports } from "../../src/db/schema.js";
import { generateTownLoops, retracedShare, townLoopName } from "../../src/services/townLoops.services.js";
import { closeTestDb, createSport, resetAll, testDb } from "../helpers/db.js";

// Aucun appel réseau réel : ORS, IGN et geo.api sont simulés.

/** Boucle carrée de ~4,4 km (≈ 5 km demandés : dans la tolérance de 25 %). */
const LOOP: [number, number][] = [
  [2.8956, 42.6986], [2.9056, 42.6986], [2.9056, 42.7086], [2.8956, 42.7086], [2.8956, 42.6986],
];
/** Aller-retour sur la même voie. */
const OUT_AND_BACK: [number, number][] = [
  [2.8956, 42.6986], [2.9106, 42.6986], [2.9256, 42.6986], [2.9106, 42.6986], [2.8956, 42.6986],
];

function orsResponse(coordinates: [number, number][], distance: number) {
  return {
    type: "FeatureCollection",
    features: [{
      type: "Feature",
      geometry: { type: "LineString", coordinates },
      properties: {
        summary: { distance, duration: 1800 },
        segments: [{ steps: [{ type: 11, name: "Rue Raphael", distance, way_points: [0, coordinates.length - 1] }] }],
      },
    }],
  };
}

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

let fetchMock: jest.SpiedFunction<typeof fetch>;
let orsReplies: Response[];
let orsCalls: number;

const COMMUNES = [
  { nom: "Perpignan", code: "66136", codeDepartement: "66", population: 120_000, centre: { type: "Point", coordinates: [2.8956, 42.6986] } },
  { nom: "Céret", code: "66049", codeDepartement: "66", population: 7_800, centre: { type: "Point", coordinates: [2.75, 42.485] } },
  { nom: "Village", code: "66999", codeDepartement: "66", population: 300, centre: { type: "Point", coordinates: [2.5, 42.6] } },
];

beforeEach(async () => {
  await resetAll();
  await createSport("Running");
  await createSport("Cyclisme");
  process.env.ORS_API_KEY = "test-key";
  orsReplies = [];
  orsCalls = 0;
  fetchMock = jest.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.includes("openrouteservice")) {
      orsCalls += 1;
      return orsReplies.shift() ?? jsonResponse(orsResponse(LOOP, 4400));
    }
    if (url.includes("elevationLine")) {
      return jsonResponse({ elevations: [12, 20, 48, 30, 12].map((z, index) => ({ lon: 2.8956 + index * 0.002, lat: 42.6986, z })) });
    }
    if (url.includes("/departements/66/communes")) return jsonResponse(COMMUNES);
    if (url.includes("geo.api.gouv.fr/communes")) {
      const lat = Number(new URL(url).searchParams.get("lat"));
      return jsonResponse([lat > 42.6 ? { nom: "Perpignan", code: "66136", codeDepartement: "66" } : { nom: "Céret", code: "66049", codeDepartement: "66" }]);
    }
    throw new Error(`Appel réseau inattendu : ${url}`);
  });
});

afterEach(() => fetchMock.mockRestore());
afterAll(async () => closeTestDb());

const plans = [{ sport: "Running", distanceKm: 5, minPopulation: 2_000 }];

describe("generateTownLoops", () => {
  it("calcule une boucle publique non vérifiée par commune assez peuplée, sans la refaire ensuite", async () => {
    // Céret : la boucle calculée part de Perpignan (point recalé ailleurs) → écartée.
    const stats = await generateTownLoops({ departments: ["66"], plans, spacingMs: 0 });
    expect(stats).toMatchObject({ communes: 2, calls: 2, created: 1, skipped: { outside_commune: 1 } });

    const [route] = await testDb.select().from(routes);
    expect(route).toMatchObject({
      name: "Boucle de 4,4 km à Perpignan",
      source: "GENERATED",
      visibility: "PUBLIC",
      creatorId: null,
      verifiedAt: null,
      sourceRef: "town-loop:66136:running:5",
      startCity: "Perpignan",
      isLoop: true,
    });
    expect(route!.instructions).toHaveLength(1);
    const links = await testDb
      .select({ name: sports.name })
      .from(routeSports)
      .innerJoin(sports, eq(sports.id, routeSports.sportId));
    expect(links).toEqual([{ name: "Running" }]);

    const again = await generateTownLoops({ departments: ["66"], plans, spacingMs: 0 });
    expect(again.alreadyDone).toBe(1);
    expect(again.created).toBe(0);
  });

  it("écarte les allers-retours et les distances trop éloignées de la demande, après un second essai", async () => {
    orsReplies = [
      jsonResponse(orsResponse(OUT_AND_BACK, 4900)),
      jsonResponse(orsResponse(LOOP, 9000)),
      jsonResponse(orsResponse(LOOP, 8000)),
    ];
    const stats = await generateTownLoops({ departments: ["66"], plans, spacingMs: 0 });
    expect(stats).toMatchObject({ calls: 3, skipped: { out_and_back: 1, too_far_from_request: 1 } });
    expect(await testDb.select().from(routes)).toHaveLength(0);
  });

  it("redemande une longueur corrigée quand la première boucle est trop longue", async () => {
    orsReplies = [jsonResponse(orsResponse(LOOP, 9000))];
    const bodies: Record<string, unknown>[] = [];
    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes("openrouteservice")) {
        bodies.push(JSON.parse(String(init?.body)));
        return orsReplies.shift() ?? jsonResponse(orsResponse(LOOP, 4400));
      }
      if (url.includes("elevationLine")) return jsonResponse({ elevations: [{ lon: 2.8956, lat: 42.6986, z: 10 }, { lon: 2.9, lat: 42.7, z: 20 }] });
      if (url.includes("/departements/66/communes")) return jsonResponse(COMMUNES.slice(0, 1));
      return jsonResponse([{ nom: "Perpignan", code: "66136", codeDepartement: "66" }]);
    });
    const stats = await generateTownLoops({ departments: ["66"], plans, spacingMs: 0 });
    expect(stats).toMatchObject({ calls: 2, created: 1 });
    const lengths = bodies.map((body) => (body.options as { round_trip: { length: number; seed: number } }).round_trip);
    expect(lengths[0]).toMatchObject({ length: 5000, seed: 0 });
    expect(lengths[1]!.seed).toBe(1);
    expect(lengths[1]!.length).toBeLessThan(5000);
  });

  it("s'arrête au plafond d'appels et quand ORS signale son quota atteint", async () => {
    const capped = await generateTownLoops({ departments: ["66"], plans, maxCalls: 1, spacingMs: 0 });
    expect(capped).toMatchObject({ calls: 1, stoppedByBudget: true });

    await resetAll();
    await createSport("Running");
    orsReplies = [jsonResponse({ error: { code: 429, message: "Quota exceeded" } }, 429)];
    const limited = await generateTownLoops({ departments: ["66"], plans, spacingMs: 0 });
    expect(limited).toMatchObject({ calls: 1, created: 0, stoppedByBudget: true });
    expect(orsCalls).toBe(2);
  });
});

describe("outils", () => {
  it("mesure la part parcourue deux fois et nomme la boucle", () => {
    expect(retracedShare(LOOP)).toBe(0);
    expect(retracedShare(OUT_AND_BACK)).toBeCloseTo(0.5);
    expect(townLoopName(10_400, "Céret")).toBe("Boucle de 10 km à Céret");
    expect(townLoopName(5_000, "Céret")).toBe("Boucle de 5 km à Céret");
  });
});
