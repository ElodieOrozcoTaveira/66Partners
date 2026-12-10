import { jest } from "@jest/globals";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { eq, sql } from "drizzle-orm";
import { routes, routeSports, sports } from "../../src/db/schema.js";
import { assembleRoute, autoRouteName, chainWays, importOsmRoutes, reorderWays } from "../../src/services/osmRouteImport.services.js";
import { closeTestDb, resetAll, testDb } from "../helpers/db.js";

/**
 * Import OSM sur un petit fichier OPL écrit à la main. Les services externes
 * (IGN, geo.api.gouv.fr) sont simulés : aucun appel réseau.
 */

// Carré d'environ 1,1 km de côté à Perpignan : n1 → n2 → n3 → n4 → n1.
const OPL = [
  "n1 v1 dV c0 t2026-01-01T00:00:00Z i0 u T x2.8900000 y42.7000000",
  "n2 v1 dV c0 t2026-01-01T00:00:00Z i0 u T x2.9036000 y42.7000000",
  "n3 v1 dV c0 t2026-01-01T00:00:00Z i0 u T x2.9036000 y42.7100000",
  "n4 v1 dV c0 t2026-01-01T00:00:00Z i0 u T x2.8900000 y42.7100000",
  "n5 v1 dV c0 t2026-01-01T00:00:00Z i0 u T x2.9500000 y42.7500000",
  "n6 v1 dV c0 t2026-01-01T00:00:00Z i0 u T x2.9600000 y42.7500000",
  "n7 v1 dV c0 t2026-01-01T00:00:00Z i0 u T x2.9800000 y42.7600000",
  "n8 v1 dV c0 t2026-01-01T00:00:00Z i0 u T x2.9900000 y42.7600000",
  "w10 v1 dV c0 t2026-01-01T00:00:00Z i0 u Thighway=path Nn1,n2,n3",
  "w11 v1 dV c0 t2026-01-01T00:00:00Z i0 u Thighway=residential Nn3,n4,n1",
  "w12 v1 dV c0 t2026-01-01T00:00:00Z i0 u Thighway=track Nn5,n6",
  "w13 v1 dV c0 t2026-01-01T00:00:00Z i0 u Thighway=track Nn7,n8",
  // Retenue : boucle nommée (nom échappé à la manière d'OPL).
  "r100 v3 dV c0 t2026-05-01T10:00:00Z i0 u Troute=hiking,type=route,name=Boucle%20%des%20%Vignes,description=Petit%20%tour Mw10@,w11@,n1@guidepost",
  // Retenue aussi : sans nom dans OSM, nommée à l'import.
  "r101 v1 dV c0 t2026-05-01T10:00:00Z i0 u Troute=hiking,type=route Mw10@",
  // Rejetées.
  "r102 v1 dV c0 t2026-05-01T10:00:00Z i0 u Troute=hiking,type=superroute,name=GR Mr100@",
  "r103 v1 dV c0 t2026-05-01T10:00:00Z i0 u Troute=mtb,type=route,name=Trous Mw12@,w13@",
  "r104 v1 dV c0 t2026-05-01T10:00:00Z i0 u Troute=bicycle,type=route,name=Incomplet Mw10@,w999@",
  "r105 v1 dV c0 t2026-05-01T10:00:00Z i0 u Troute=hiking,type=route,name=Projet,state=proposed Mw10@",
].join("\n");

let workdir: string;
let oplPath: string;
let fetchMock: jest.SpiedFunction<typeof fetch>;

/** Contours simulés : une commune couvrant le carré, dans le département demandé. */
function communesOf(url: string) {
  const department = /departements\/(\d+)\//.exec(url)?.[1];
  if (department !== "66") return { type: "FeatureCollection", features: [] };
  return {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        properties: { nom: "Perpignan", code: "66136", codeDepartement: "66" },
        geometry: {
          type: "Polygon",
          coordinates: [[[2.85, 42.65], [3.05, 42.65], [3.05, 42.80], [2.85, 42.80], [2.85, 42.65]]],
        },
      },
    ],
  };
}

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
}

beforeAll(() => {
  workdir = mkdtempSync(path.join(tmpdir(), "osm-import-"));
  oplPath = path.join(workdir, "routes.opl");
  writeFileSync(oplPath, OPL);
});

afterAll(async () => {
  rmSync(workdir, { recursive: true, force: true });
  await closeTestDb();
});

beforeEach(async () => {
  await resetAll();
  await testDb.insert(sports).values(["Randonnée", "Running", "VTT", "Cyclisme"].map((name) => ({ name })));
  fetchMock = jest.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.includes("geo.api.gouv.fr")) {
      return jsonResponse(communesOf(url));
    }
    if (url.includes("elevationLine")) {
      return jsonResponse({
        elevations: [10, 30, 20, 50, 10].map((z, index) => ({ lon: 2.89 + index * 0.003, lat: 42.7, z })),
      });
    }
    throw new Error(`Appel réseau inattendu : ${url}`);
  });
});

afterEach(() => {
  fetchMock.mockRestore();
});

describe("importOsmRoutes", () => {
  it("importe les itinéraires valides et explique les rejets", async () => {
    const stats = await importOsmRoutes({ oplPath, departments: ["66"] });

    expect(stats.created).toBe(2);
    expect(stats.recovered).toEqual({ autoNamed: 1, reordered: 0, partial: 0 });
    expect(stats.skipped).toEqual({
      not_a_route: 1,
      not_continuous: 1,
      incomplete: 1,
      inactive: 1,
    });

    const [route] = await testDb
      .select({
        id: routes.id,
        name: routes.name,
        description: routes.description,
        distanceM: routes.distanceM,
        ascentM: routes.ascentM,
        descentM: routes.descentM,
        isLoop: routes.isLoop,
        difficulty: routes.difficulty,
        terrain: routes.terrain,
        startCity: routes.startCity,
        startLatitude: routes.startLatitude,
        visibility: routes.visibility,
        sourceRef: routes.sourceRef,
        sourceAttribution: routes.sourceAttribution,
        elevationProfile: routes.elevationProfile,
      })
      .from(routes)
      .where(eq(routes.sourceRef, "relation/100"));

    const [unnamed] = await testDb
      .select({ name: routes.name, isLoop: routes.isLoop })
      .from(routes)
      .where(eq(routes.sourceRef, "relation/101"));
    expect(unnamed).toEqual({ name: "Itinéraire de 2,2 km depuis Perpignan", isLoop: false });

    expect(route).toMatchObject({
      name: "Boucle des Vignes",
      description: "Petit tour",
      ascentM: 50,
      descentM: 50,
      isLoop: true,
      difficulty: "EASY",
      terrain: { paved: 50, unpaved: 0, path: 50, unknown: 0 },
      startCity: "Perpignan",
      visibility: "PUBLIC",
      sourceRef: "relation/100",
      sourceAttribution: "© contributeurs OpenStreetMap",
    });
    // Périmètre d'un carré de ~1,1 km de côté.
    expect(route!.distanceM).toBeGreaterThan(4300);
    expect(route!.distanceM).toBeLessThan(4600);
    expect(route!.startLatitude).toBeCloseTo(42.7, 1);
    expect(route!.elevationProfile).toHaveLength(5);

    const links = await testDb
      .select({ name: sports.name })
      .from(routeSports)
      .innerJoin(sports, eq(sports.id, routeSports.sportId))
      .where(eq(routeSports.routeId, route!.id));
    expect(links).toEqual([{ name: "Randonnée" }]);

    // Recherche par proximité sur le point de départ (index GiST).
    const nearby = await testDb.execute<{ count: number }>(sql`
      SELECT count(*)::int AS count FROM routes
      WHERE ST_DWithin(start_point, ST_SetSRID(ST_MakePoint(2.895, 42.70), 4326)::geography, 5000)
    `);
    expect(nearby.rows[0]!.count).toBe(2);
  });

  it("ne recalcule pas un itinéraire inchangé dans OSM", async () => {
    await importOsmRoutes({ oplPath, departments: ["66"] });
    fetchMock.mockClear();

    const stats = await importOsmRoutes({ oplPath, departments: ["66"] });
    expect(stats.unchanged).toBe(2);
    expect(stats.created).toBe(0);
    // Seuls les contours des communes sont rechargés : aucun appel à l'IGN.
    const urls = fetchMock.mock.calls.map(([input]) => String(input));
    expect(urls.some((url) => url.includes("elevationLine"))).toBe(false);
  });

  it("écarte un départ hors des départements demandés", async () => {
    const stats = await importOsmRoutes({ oplPath, departments: ["34"] });
    expect(stats.created).toBe(0);
    expect(stats.skipped.outside_area).toBe(2);
  });

  it("enregistre le parcours sans dénivelé quand l'IGN ne couvre pas le tracé", async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("geo.api.gouv.fr")) {
        return jsonResponse(communesOf(url));
      }
      return jsonResponse({ elevations: [{ lon: 2.89, lat: 42.7, z: 10 }, { lon: 2.9, lat: 42.7, z: -99999 }] });
    });

    const stats = await importOsmRoutes({ oplPath, departments: ["66"] });
    expect(stats.withoutElevation).toBe(2);
    const [route] = await testDb
      .select({ ascentM: routes.ascentM, difficulty: routes.difficulty, profile: routes.elevationProfile })
      .from(routes);
    expect(route).toEqual({ ascentM: null, difficulty: null, profile: null });
  });
});

describe("chainWays", () => {
  it("enchaîne les voies dans l'ordre en retournant celles saisies à l'envers", () => {
    expect(
      chainWays([
        [[0, 0], [0, 0.001]],
        [[0, 0.002], [0, 0.001]], // à l'envers
        [[0, 0.002], [0, 0.003]],
      ])
    ).toEqual([[0, 0], [0, 0.001], [0, 0.002], [0, 0.003]]);
  });

  it("retourne la première voie si c'est elle qui est à l'envers", () => {
    expect(chainWays([[[0, 0.001], [0, 0]], [[0, 0.001], [0, 0.002]]])).toEqual([
      [0, 0], [0, 0.001], [0, 0.002],
    ]);
  });

  it("comble un petit écart mais rejette un trou", () => {
    // ~11 m d'écart : comblé (les deux extrémités sont gardées).
    expect(chainWays([[[0, 0], [0, 0.001]], [[0, 0.0011], [0, 0.002]]])).toHaveLength(4);
    // ~111 m d'écart : pas un parcours continu.
    expect(chainWays([[[0, 0], [0, 0.001]], [[0, 0.002], [0, 0.003]]])).toBeNull();
  });
});

describe("assembleRoute", () => {
  it("remet dans l'ordre des voies saisies dans le désordre", () => {
    const result = assembleRoute([
      [[0, 0.002], [0, 0.003]],
      [[0, 0], [0, 0.001]],
      [[0, 0.001], [0, 0.002]],
    ]);
    expect(result?.method).toBe("reordered");
    expect(result?.coordinates).toHaveLength(4);
    expect(result?.coordinates[0]![1]).toBeCloseTo(0.003);
  });

  it("comble un écart de moins de 100 m une fois les voies remises dans l'ordre", () => {
    // ~67 m entre les deux voies, données dans le désordre.
    expect(reorderWays([[[0, 0.0016], [0, 0.003]], [[0, 0], [0, 0.001]]], 100)).toHaveLength(4);
    expect(reorderWays([[[0, 0.0016], [0, 0.003]], [[0, 0], [0, 0.001]]], 25)).toBeNull();
  });

  it("garde le plus long tronçon continu s'il couvre au moins 80 % de l'itinéraire", () => {
    const long: [number, number][] = [[0, 0], [0, 0.01]];
    const short: [number, number][] = [[0, 0.05], [0, 0.051]];
    expect(assembleRoute([long, short])).toEqual({ coordinates: long, method: "partial" });
    // Deux moitiés éloignées : rien n'est gardé.
    expect(assembleRoute([long, [[0, 0.05], [0, 0.06]]])).toBeNull();
  });
});

describe("autoRouteName", () => {
  it("nomme une boucle, un aller simple avec départ et arrivée, ou à défaut d'après la commune", () => {
    expect(autoRouteName({ isLoop: true, distanceM: 7_530, city: "Céret", from: null, to: null })).toBe("Boucle de 7,5 km à Céret");
    expect(autoRouteName({ isLoop: true, distanceM: 8_020, city: "Céret", from: null, to: null })).toBe("Boucle de 8 km à Céret");
    expect(autoRouteName({ isLoop: false, distanceM: 12_400, city: "Prades", from: "Prades", to: "Molitg" })).toBe("Prades – Molitg");
    expect(autoRouteName({ isLoop: false, distanceM: 12_400, city: "Prades", from: null, to: null })).toBe("Itinéraire de 12 km depuis Prades");
  });
});
