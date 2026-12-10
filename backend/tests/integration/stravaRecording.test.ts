import { jest } from "@jest/globals";
import request from "supertest";
import app from "../../src/app.js";
import { routes, routeSports, stravaAccounts, type LngLat } from "../../src/db/schema.js";
import { checkRecording } from "../../src/services/strava.services.js";
import { encryptSecret } from "../../src/utils/secretBox.js";
import { closeTestDb, createSport, createUser, resetAll, testDb } from "../helpers/db.js";

// Phase 4 bis : envoi à Strava d'une sortie enregistrée en suivant un parcours.

process.env.STRAVA_CLIENT_ID = "12345";
process.env.STRAVA_CLIENT_SECRET = "secret";
process.env.STRAVA_REDIRECT_URI = "http://localhost:3000/api/strava/callback";
process.env.STRAVA_TOKEN_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
process.env.FRONTEND_URL = "http://front.test";
process.env.STRAVA_UPLOAD_POLL_MS = "0";

const CANET: LngLat = [3.0079, 42.7053];
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

let fetchMock: jest.SpiedFunction<typeof fetch>;
let uploadReplies: Response[];
let sentForms: FormData[];

/** Sortie de 10 minutes : un point toutes les 10 s, ~25 m entre deux points (2,5 m/s). */
function recording(startS = Math.floor(Date.now() / 1000) - 3600) {
  return [Array.from({ length: 61 }, (_, i) => [CANET[0], CANET[1] + i * 0.000225, startS + i * 10, 12.5] as const)];
}

async function setup() {
  const running = await createSport("Running");
  const [route] = await testDb
    .insert(routes)
    .values({
      name: "Boucle de Canet",
      geom: [CANET, [CANET[0], CANET[1] + 0.01]],
      distanceM: 1_100,
      isLoop: false,
      source: "OSM",
      sourceRef: "relation/1",
      visibility: "PUBLIC",
    })
    .returning({ id: routes.id });
  await testDb.insert(routeSports).values({ routeId: route!.id, sportId: running });
  const member = await createUser();
  await testDb.insert(stravaAccounts).values({
    userId: member.userId,
    stravaAthleteId: 42,
    accessTokenEncrypted: encryptSecret("access"),
    refreshTokenEncrypted: encryptSecret("refresh"),
    expiresAt: new Date(Date.now() + 3_600_000),
    scope: "read,activity:read_all,activity:write",
  });
  return { routeId: route!.id, token: member.token };
}

beforeEach(async () => {
  await resetAll();
  sentForms = [];
  uploadReplies = [];
  fetchMock = jest.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url === "https://www.strava.com/api/v3/uploads" && init?.method === "POST") {
      sentForms.push(init.body as FormData);
      return json({ id: 7, status: "Your activity is still being processed.", error: null, activity_id: null }, 201);
    }
    if (url === "https://www.strava.com/api/v3/uploads/7") {
      return uploadReplies.shift() ?? json({ id: 7, status: "Your activity is ready.", error: null, activity_id: 999 });
    }
    throw new Error(`Appel réseau inattendu : ${url}`);
  });
});

afterEach(() => fetchMock.mockRestore());
afterAll(async () => closeTestDb());

const send = (token: string, body: unknown) =>
  request(app).post("/api/strava/recordings").set("Authorization", `Bearer ${token}`).send(body);

describe("POST /api/strava/recordings", () => {
  it("envoie la trace horodatée avec le bon sport et renvoie le lien de l'activité", async () => {
    const { routeId, token } = await setup();
    uploadReplies = [json({ id: 7, status: "Your activity is still being processed.", error: null, activity_id: null })];
    const res = await send(token, { routeId, segments: recording() });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: "ready", activityUrl: "https://www.strava.com/activities/999" });
    const form = sentForms[0]!;
    expect(form.get("data_type")).toBe("gpx");
    expect(form.get("sport_type")).toBe("Run");
    expect(form.get("name")).toBe("Boucle de Canet");
    expect(String(form.get("description"))).toContain(`http://front.test/parcours/${routeId}`);
    expect(String(form.get("external_id"))).toMatch(/^66partners-[0-9a-f]{24}$/);
    const gpx = await (form.get("file") as Blob).text();
    expect(gpx.match(/<trkpt /g)).toHaveLength(61);
    expect(gpx).toContain("<time>");
    expect(gpx).toContain("<ele>12.5</ele>");
    expect(gpx).not.toContain("OpenStreetMap");
  });

  it("signale un doublon déjà présent sur Strava", async () => {
    const { routeId, token } = await setup();
    uploadReplies = [json({ id: 7, status: "There was an error processing your activity.", error: "sortie.gpx duplicate of activity 555", activity_id: null })];
    const res = await send(token, { routeId, segments: recording() });
    expect(res.body).toMatchObject({ status: "duplicate", activityUrl: "https://www.strava.com/activities/555" });
  });

  it("refuse une trace incohérente, un parcours invisible ou un compte Strava non relié", async () => {
    const { routeId, token } = await setup();
    const tooOld = recording(Math.floor(Date.now() / 1000) - 8 * 24 * 3600);
    expect((await send(token, { routeId, segments: tooOld })).body.code).toBe("RECORDING_INVALID");
    expect((await send(token, { routeId: "00000000-0000-4000-8000-000000000000", segments: recording() })).status).toBe(404);
    expect((await send(token, { routeId, segments: [[[3, 42, 1, null]]] })).status).toBe(400);
    const other = await createUser();
    expect((await send(other.token, { routeId, segments: recording() })).body.code).toBe("STRAVA_NOT_LINKED");
    expect(sentForms).toHaveLength(0);
  });
});

describe("checkRecording", () => {
  it("accepte une pause entre deux segments mais pas un saut de position", () => {
    const now = 1_800_000_000;
    const a: [number, number, number, null][] = [[3, 42, now - 600, null], [3, 42.001, now - 570, null]];
    const b: [number, number, number, null][] = [[3.5, 42.001, now - 300, null], [3.5, 42.002, now - 270, null]];
    expect(checkRecording([a, b], now)).toBeNull();
    expect(checkRecording([[...a, ...b]], now)).toBe("La trace enregistrée contient des sauts de position impossibles.");
    expect(checkRecording([[a[1]!, a[0]!]], now)).toBe("L'heure de la trace enregistrée est incohérente.");
  });
});
