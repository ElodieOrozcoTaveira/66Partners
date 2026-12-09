import { Router, type Request } from "express";
import { RouteController } from "../controllers/route.controller.js";
import { requireAuth, type AuthenticatedRequest } from "../middlewares/auth.middleware.js";
import { createAuthRateLimiter } from "../middlewares/rateLimit.middleware.js";
import { validate } from "../middlewares/validation.middleware.js";
import {
  generationIdParamSchema,
  routeGenerateSchema,
  routeIdParamSchema,
  routeListQuerySchema,
  routeSaveSchema,
} from "../validations/route.validations.js";

/*
GET /routes — parcours publics autour d'un point (rayon, filtres)
GET /routes/mine — parcours créés par le membre
GET /routes/generations/quota — générations restantes aujourd'hui
POST /routes/generate — calculer un parcours (openrouteservice)
POST /routes/generations/:id/save — enregistrer un parcours généré (privé)
GET /routes/:id — fiche d'un parcours
DELETE /routes/:id — supprimer un de ses parcours (non public)
*/

// Par compte (requireAuth passe avant) : empêche d'aspirer la base de parcours.
const byUser = (req: Request) => (req as AuthenticatedRequest).userId!;

const readLimiter = createAuthRateLimiter({
  windowMs: 60 * 60 * 1000,
  limit: 600,
  message: "Trop de requêtes. Réessaie plus tard.",
  keyGenerator: byUser,
});

// Génération : en plus du quota quotidien (service), freine les rafales
// (l'offre ORS gratuite est limitée à 40 calculs par minute au total).
const generateLimiter = createAuthRateLimiter({
  windowMs: 60 * 1000,
  limit: 6,
  message: "Trop de demandes. Attends une minute avant de générer un autre parcours.",
  keyGenerator: byUser,
});

const writeLimiter = createAuthRateLimiter({
  windowMs: 60 * 60 * 1000,
  limit: 60,
  message: "Trop de requêtes. Réessaie plus tard.",
  keyGenerator: byUser,
});

const router = Router();

router.get("/", requireAuth, readLimiter, validate({ query: routeListQuerySchema }), RouteController.list);
router.get("/mine", requireAuth, readLimiter, RouteController.mine);
router.get("/generations/quota", requireAuth, readLimiter, RouteController.quota);
router.post(
  "/generate",
  requireAuth,
  generateLimiter,
  validate({ body: routeGenerateSchema }),
  RouteController.generate
);
router.post(
  "/generations/:id/save",
  requireAuth,
  writeLimiter,
  validate({ params: generationIdParamSchema, body: routeSaveSchema }),
  RouteController.saveGeneration
);
router.delete(
  "/:id",
  requireAuth,
  writeLimiter,
  validate({ params: routeIdParamSchema }),
  RouteController.remove
);
router.get(
  "/:id",
  requireAuth,
  readLimiter,
  validate({ params: routeIdParamSchema }),
  RouteController.getById
);

export default router;
