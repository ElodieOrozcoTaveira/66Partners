import { Router } from "express";
import { StravaController } from "../controllers/strava.controller.js";
import { requireAuth } from "../middlewares/auth.middleware.js";
import { createAuthRateLimiter } from "../middlewares/rateLimit.middleware.js";
import { idParamSchema, validateBody, validateParams } from "../middlewares/validation.middleware.js";
import { stravaRecordingSchema } from "../validations/strava.validations.js";

/*
GET    /strava/status                   — compte Strava relié ou non
GET    /strava/connect                  — URL d'autorisation Strava
GET    /strava/callback                 — retour OAuth de Strava (public, state signé)
DELETE /strava                          — délie le compte Strava
GET    /strava/activities/:id/validation — rencontre déjà validée ou non
POST   /strava/activities/:id/validate  — « Valider notre rencontre »
POST   /strava/recordings               — envoyer une sortie enregistrée (« Suivre ce parcours »)
*/

const stravaLimiter = createAuthRateLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  message: "Trop de demandes vers Strava. Réessaie plus tard.",
});

const router = Router();

router.get("/status", requireAuth, StravaController.status);
router.get("/connect", requireAuth, stravaLimiter, StravaController.connect);
router.get("/callback", stravaLimiter, StravaController.callback);
router.delete("/", requireAuth, StravaController.disconnect);
router.get(
  "/activities/:id/validation",
  requireAuth,
  validateParams(idParamSchema),
  StravaController.meetingValidation,
);
router.post(
  "/activities/:id/validate",
  requireAuth,
  stravaLimiter,
  validateParams(idParamSchema),
  StravaController.validateMeeting,
);

router.post("/recordings", requireAuth, stravaLimiter, validateBody(stravaRecordingSchema), StravaController.uploadRecording);

export default router;
