import type { Request, Response } from "express";
import type { AuthenticatedRequest } from "../middlewares/auth.middleware.js";
import { RouteError, RouteService } from "../services/route.services.js";
import { RouteGenerationService } from "../services/routeGeneration.services.js";
import { routeListQuerySchema } from "../validations/route.validations.js";

function handleError(res: Response, error: unknown, context: string): void {
  if (error instanceof RouteError) {
    res.status(error.statusCode).json({ success: false, message: error.message, code: error.code });
    return;
  }
  console.error(`Erreur ${context}:`, error);
  res.status(500).json({ success: false, message: "Erreur interne" });
}

function sendGpx(res: Response, file: { fileName: string; content: string }): void {
  res.setHeader("Content-Type", "application/gpx+xml; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${file.fileName}"`);
  res.status(200).send(file.content);
}

export class RouteController {
  /** GET /api/routes : parcours publics autour d'un point. */
  static async list(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      // Déjà validée par le middleware ; reparsée ici car req.query (getter
      // Express 5) rend la chaîne brute, pas les valeurs converties.
      const query = routeListQuerySchema.parse(req.query);
      const routes = await RouteService.list(req.userId!, query);
      res.status(200).json({ success: true, radiusKm: query.radiusKm, routes });
    } catch (error) {
      handleError(res, error, "lors de la recherche de parcours");
    }
  }

  /** GET /api/routes/:id : fiche d'un parcours. */
  static async getById(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const route = await RouteService.getById(req.userId!, req.params.id as string);
      res.status(200).json({ success: true, route });
    } catch (error) {
      handleError(res, error, "lors de la lecture d'un parcours");
    }
  }

  /** GET /api/routes/mine : parcours créés par le membre. */
  static async mine(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const routes = await RouteService.mine(req.userId!);
      res.status(200).json({ success: true, routes });
    } catch (error) {
      handleError(res, error, "lors de la lecture de mes parcours");
    }
  }

  /** DELETE /api/routes/:id : supprime un parcours du membre (non public). */
  static async remove(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      await RouteService.remove(req.userId!, req.params.id as string);
      res.status(200).json({ success: true });
    } catch (error) {
      handleError(res, error, "lors de la suppression d'un parcours");
    }
  }

  /** GET /api/routes/generations/quota : générations restantes aujourd'hui. */
  static async quota(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const quota = await RouteGenerationService.quota(req.userId!);
      res.status(200).json({ success: true, quota });
    } catch (error) {
      handleError(res, error, "lors de la lecture du quota de génération");
    }
  }

  /** POST /api/routes/generate : calcule un parcours (non enregistré). */
  static async generate(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const generation = await RouteGenerationService.generate(req.userId!, req.body);
      res.status(200).json({ success: true, generation });
    } catch (error) {
      handleError(res, error, "lors de la génération d'un parcours");
    }
  }

  /** POST /api/routes/generations/:id/save : enregistre un parcours généré. */
  static async saveGeneration(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const route = await RouteGenerationService.save(req.userId!, req.params.id as string, req.body);
      res.status(201).json({ success: true, route });
    } catch (error) {
      handleError(res, error, "lors de l'enregistrement d'un parcours généré");
    }
  }

  /** GET /api/routes/:id/gpx : fichier GPX d'un parcours. */
  static async gpx(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      sendGpx(res, await RouteService.gpx(req.userId!, req.params.id as string));
    } catch (error) {
      handleError(res, error, "lors de l'export GPX d'un parcours");
    }
  }

  /** GET /api/routes/generations/:id/gpx?name= : GPX d'un parcours généré. */
  static async generationGpx(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const name = typeof req.query.name === "string" ? req.query.name : undefined;
      sendGpx(res, await RouteGenerationService.gpx(req.userId!, req.params.id as string, name));
    } catch (error) {
      handleError(res, error, "lors de l'export GPX d'un parcours généré");
    }
  }

  /** GET /api/routes/favorites : parcours mis en favori. */
  static async favorites(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const routes = await RouteService.favorites(req.userId!);
      res.status(200).json({ success: true, routes });
    } catch (error) {
      handleError(res, error, "lors de la lecture des favoris");
    }
  }

  /** PUT / DELETE /api/routes/:id/favorite */
  static async setFavorite(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const favorite = req.method === "PUT";
      await RouteService.setFavorite(req.userId!, req.params.id as string, favorite);
      res.status(200).json({ success: true, isFavorite: favorite });
    } catch (error) {
      handleError(res, error, "lors de la mise à jour d'un favori");
    }
  }

  /** POST /api/routes/:id/propose et /withdraw : proposition à la communauté. */
  static async propose(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const withdraw = req.path.endsWith("/withdraw");
      if (withdraw) await RouteService.withdraw(req.userId!, req.params.id as string);
      else await RouteService.propose(req.userId!, req.params.id as string);
      res.status(200).json({ success: true, visibility: withdraw ? "PRIVATE" : "PENDING" });
    } catch (error) {
      handleError(res, error, "lors de la proposition d'un parcours");
    }
  }

  /** GET /api/admin/routes/pending (admin) */
  static async adminPending(_req: Request, res: Response): Promise<void> {
    try {
      const routes = await RouteService.pendingForAdmin();
      res.status(200).json({ success: true, routes });
    } catch (error) {
      handleError(res, error, "lors de la lecture des parcours proposés");
    }
  }

  /** PATCH /api/admin/routes/:routeId { decision } (admin) */
  static async adminDecide(req: Request, res: Response): Promise<void> {
    try {
      await RouteService.decide(req.params.routeId as string, req.body.decision);
      res.status(200).json({ success: true });
    } catch (error) {
      handleError(res, error, "lors de la décision sur un parcours proposé");
    }
  }
}
