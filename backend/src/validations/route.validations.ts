import { z } from "zod";
import { routeDifficultyEnum } from "../db/schema.js";

/** Rayon de recherche des parcours (km) : réglable, contrairement aux membres. */
export const ROUTE_RADIUS_MIN_KM = 5;
export const ROUTE_RADIUS_MAX_KM = 100;
export const ROUTE_RADIUS_DEFAULT_KM = 50;

/**
 * GET /routes — parcours publics dont le départ est dans le rayon.
 * `terrain` : terrain majoritaire (au moins la moitié de la distance).
 */
export const routeListQuerySchema = z
  .object({
    lat: z.coerce.number().min(-90).max(90),
    lng: z.coerce.number().min(-180).max(180),
    radiusKm: z.coerce
      .number()
      .int()
      .min(ROUTE_RADIUS_MIN_KM)
      .max(ROUTE_RADIUS_MAX_KM)
      .default(ROUTE_RADIUS_DEFAULT_KM),
    sportId: z.uuid("Identifiant de sport invalide").optional(),
    minKm: z.coerce.number().min(0).max(500).optional(),
    maxKm: z.coerce.number().min(0).max(500).optional(),
    maxAscent: z.coerce.number().int().min(0).max(10_000).optional(),
    difficulty: z.enum(routeDifficultyEnum.enumValues).optional(),
    loop: z.enum(["true", "false"]).transform((value) => value === "true").optional(),
    terrain: z.enum(["paved", "unpaved", "path"]).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
  .refine((query) => query.minKm === undefined || query.maxKm === undefined || query.minKm <= query.maxKm, {
    message: "La distance minimale doit être inférieure à la distance maximale",
    path: ["minKm"],
  });

export type RouteListQuery = z.infer<typeof routeListQuerySchema>;

export const routeIdParamSchema = z.object({
  id: z.uuid("Identifiant de parcours invalide"),
});

const pointSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

/**
 * POST /routes/generate — demande de parcours généré.
 * Boucle : distance obligatoire. Aller simple : arrivée choisie, ou distance
 * (l'arrivée est alors placée automatiquement). Les bornes de distance par
 * sport sont vérifiées par le service.
 */
export const routeGenerateSchema = z
  .object({
    sportId: z.uuid("Identifiant de sport invalide"),
    type: z.enum(["LOOP", "ONE_WAY"]),
    start: pointSchema,
    end: pointSchema.optional(),
    distanceKm: z.number().min(1).max(200).optional(),
    level: z.enum(["BEGINNER", "INTERMEDIATE", "ADVANCED", "EXPERT"]).optional(),
    // « Générer un autre » : même demande, variante suivante.
    variant: z.number().int().min(0).max(999).default(0),
  })
  .refine((body) => body.type === "ONE_WAY" || body.end === undefined, {
    message: "Une boucle n'a pas de point d'arrivée",
    path: ["end"],
  })
  .refine((body) => body.distanceKm !== undefined || body.end !== undefined, {
    message: "Indique une distance",
    path: ["distanceKm"],
  });

export type RouteGenerateInput = z.infer<typeof routeGenerateSchema>;

export const generationIdParamSchema = z.object({
  id: z.uuid("Identifiant de génération invalide"),
});

/** POST /routes/generations/:id/save — enregistrer un parcours généré dans « Mes parcours ». */
export const routeSaveSchema = z.object({
  name: z.string().trim().min(3, "Le nom doit faire au moins 3 caractères").max(200),
  description: z.string().trim().max(2000).optional(),
});

export type RouteSaveInput = z.infer<typeof routeSaveSchema>;

/** PATCH /admin/routes/:routeId */
export const adminRouteIdParamSchema = z.object({
  routeId: z.uuid("Identifiant de parcours invalide"),
});

export const adminRouteDecisionSchema = z.object({
  decision: z.enum(["APPROVE", "REJECT"]),
});
