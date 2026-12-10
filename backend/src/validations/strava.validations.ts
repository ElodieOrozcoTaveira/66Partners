import { z } from "zod";

/** Point : [longitude, latitude, secondes Unix, altitude ou null]. */
const pointSchema = z.tuple([
  z.number().min(-180).max(180),
  z.number().min(-90).max(90),
  z.number().int().positive(),
  z.number().min(-500).max(9000).nullable(),
]);

/**
 * POST /strava/recordings — sortie enregistrée en suivant un parcours.
 * Un segment par reprise après une pause ; 50 000 points au plus.
 */
export const stravaRecordingSchema = z
  .object({
    routeId: z.uuid("Identifiant de parcours invalide"),
    segments: z.array(z.array(pointSchema).min(1)).min(1).max(100),
  })
  .refine((body) => body.segments.reduce((sum, segment) => sum + segment.length, 0) >= 2, {
    message: "La trace enregistrée est trop courte",
    path: ["segments"],
  })
  .refine((body) => body.segments.reduce((sum, segment) => sum + segment.length, 0) <= 50_000, {
    message: "La trace enregistrée est trop longue",
    path: ["segments"],
  });

export type StravaRecordingInput = z.infer<typeof stravaRecordingSchema>;
