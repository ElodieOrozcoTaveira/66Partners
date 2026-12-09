import {
  buildProfile,
  classifyTerrain,
  decimate,
  elevationGain,
  estimateDifficulty,
  estimateDurationMinutes,
  haversineM,
  lineLengthM,
  terrainPercentages,
} from "../../src/utils/routeMetrics.js";

describe("routeMetrics", () => {
  it("calcule une distance haversine (1° de latitude ≈ 111,2 km)", () => {
    expect(haversineM([2.9, 42], [2.9, 43])).toBeGreaterThan(111_100);
    expect(haversineM([2.9, 42], [2.9, 43])).toBeLessThan(111_300);
    expect(lineLengthM([[2.9, 42], [2.9, 42.5], [2.9, 43]])).toBeCloseTo(haversineM([2.9, 42], [2.9, 43]), 0);
  });

  it("réduit une liste en gardant le premier et le dernier point", () => {
    const items = Array.from({ length: 101 }, (_, index) => index);
    const result = decimate(items, 11);
    expect(result).toHaveLength(11);
    expect(result[0]).toBe(0);
    expect(result[10]).toBe(100);
    expect(decimate([1, 2, 3], 10)).toEqual([1, 2, 3]);
  });

  it("ignore le bruit d'altitude sous le seuil", () => {
    // Oscillations de 1 m sur du plat : aucun dénivelé.
    expect(elevationGain([100, 101, 100, 101, 100, 101])).toEqual({ ascent: 0, descent: 0 });
    // Montée franche puis descente.
    expect(elevationGain([100, 120, 110, 150, 100])).toEqual({ ascent: 60, descent: 60 });
    expect(elevationGain([])).toEqual({ ascent: 0, descent: 0 });
  });

  it("construit un profil distance/altitude", () => {
    const profile = buildProfile([
      { lon: 2.9, lat: 42.0, z: 10.04 },
      { lon: 2.9, lat: 42.01, z: 20 },
    ]);
    expect(profile[0]).toEqual([0, 10]);
    expect(profile[1]![0]).toBeGreaterThan(1100);
    expect(profile[1]![1]).toBe(20);
  });

  it("estime la difficulté, et rien sans dénivelé connu", () => {
    expect(estimateDifficulty("HIKING", 8000, 100)).toBe("EASY");
    expect(estimateDifficulty("HIKING", 12000, 600)).toBe("MODERATE");
    expect(estimateDifficulty("HIKING", 15000, 1200)).toBe("HARD");
    expect(estimateDifficulty("HIKING", 20000, 1600)).toBe("VERY_HARD");
    expect(estimateDifficulty("ROAD_CYCLING", 60000, 500)).toBe("MODERATE");
    expect(estimateDifficulty("HIKING", 8000, null)).toBeNull();
  });

  it("estime une durée indicative par sport", () => {
    // Randonnée DIN 33466 : 12 km → 3 h ; 600 m D+ et D- → 2 h + 1,2 h = 3,2 h.
    // 3,2 h + 3 h / 2 = 4,7 h = 282 min → 280.
    expect(estimateDurationMinutes("HIKING", 12000, 600, 600)).toBe(280);
    // Course, niveau intermédiaire : (10 + 1) km-effort × 6 min = 66 min → 65.
    expect(estimateDurationMinutes("RUNNING", 10000, 100, 100)).toBe(65);
    // Vélo de route intermédiaire : 46 km / 23 km/h + 700 m / 700 m/h = 3 h.
    expect(estimateDurationMinutes("ROAD_CYCLING", 46000, 700, 700)).toBe(180);
    // Plus rapide pour un niveau expert.
    expect(estimateDurationMinutes("RUNNING", 10000, 0, 0, "EXPERT")).toBeLessThan(
      estimateDurationMinutes("RUNNING", 10000, 0, 0, "BEGINNER")
    );
  });

  it("classe le terrain d'après les tags OSM", () => {
    expect(classifyTerrain({ highway: "residential" })).toBe("paved");
    expect(classifyTerrain({ highway: "track" })).toBe("unpaved");
    expect(classifyTerrain({ highway: "path" })).toBe("path");
    expect(classifyTerrain({ highway: "path", surface: "asphalt" })).toBe("paved");
    expect(classifyTerrain({ highway: "track", surface: "gravel" })).toBe("unpaved");
    expect(classifyTerrain({ highway: "path", surface: "ground" })).toBe("path");
    expect(classifyTerrain({})).toBe("unknown");
  });

  it("convertit les longueurs de terrain en pourcentages", () => {
    expect(terrainPercentages({ paved: 500, unpaved: 250, path: 250, unknown: 0 })).toEqual({
      paved: 50, unpaved: 25, path: 25, unknown: 0,
    });
    expect(terrainPercentages({ paved: 0, unpaved: 0, path: 0, unknown: 0 }).unknown).toBe(100);
  });
});
