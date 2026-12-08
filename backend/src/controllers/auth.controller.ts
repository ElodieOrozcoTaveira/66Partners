import type { Request, Response } from "express";
import { AuthService, AuthError } from "../services/auth.services.js";
import { TerritoryError } from "../services/territory.services.js";
import { verifyGoogleCredential } from "../services/google.services.js";
import { SocialAuthError } from "../services/socialAuthError.js";
import { signToken } from "../utils/jwt.js";
import type { AuthenticatedRequest } from "../middlewares/auth.middleware.js";

/**
 * CONTRÔLEUR D'AUTHENTIFICATION
 *
 * Orchestre les requêtes HTTP et délègue la logique métier au service
 */
export class AuthController {
  /**
   * POST /api/auth/register
   * Inscription d'un nouvel utilisateur
   */
  static async register(req: Request, res: Response): Promise<void> {
    try {
      const newUser = await AuthService.registerUser(req.body);
      const token = signToken({ id: newUser.id });

      res.status(201).json({
        success: true,
        message: "Inscription réussie",
        user: newUser,
        token,
      });
    } catch (error) {
      if (error instanceof AuthError || error instanceof TerritoryError) {
        res.status(error.statusCode).json({
          success: false,
          message: error.message,
          code: error.code,
        });
        return;
      }

      console.error("Erreur lors de l'inscription:", error);
      res.status(500).json({
        success: false,
        message: "Erreur interne lors de l'inscription",
      });
    }
  }

  /**
   * POST /api/auth/login
   * Connexion d'un utilisateur existant
   */
  static async login(req: Request, res: Response): Promise<void> {
    try {
      const user = await AuthService.authenticateUser(req.body);
      const token = signToken({ id: user.id });

      res.status(200).json({
        success: true,
        message: "Connexion réussie",
        user,
        token,
      });
    } catch (error) {
      if (error instanceof AuthError) {
        res.status(error.statusCode).json({
          success: false,
          message: error.message,
          code: error.code,
        });
        return;
      }

      console.error("Erreur lors de la connexion:", error);
      res.status(500).json({
        success: false,
        message: "Erreur interne lors de la connexion",
      });
    }
  }

  /**
   * POST /api/auth/forgot-password
   * Demande d'envoi d'un email de réinitialisation de mot de passe
   */
  static async forgotPassword(req: Request, res: Response): Promise<void> {
    try {
      await AuthService.requestPasswordReset(req.body.email);

      // Réponse volontairement identique que le compte existe ou non
      res.status(200).json({
        success: true,
        message:
          "Si un compte existe avec cet email, un lien de réinitialisation vient de lui être envoyé.",
      });
    } catch (error) {
      console.error("Erreur lors de la demande de réinitialisation:", error);
      res.status(500).json({
        success: false,
        message: "Erreur interne lors de la demande de réinitialisation",
      });
    }
  }

  /**
   * POST /api/auth/reset-password
   * Finalise la réinitialisation à partir du token reçu par email
   */
  static async resetPassword(req: Request, res: Response): Promise<void> {
    try {
      const { token, password } = req.body;
      await AuthService.resetPassword(token, password);

      res.status(200).json({
        success: true,
        message: "Ton mot de passe a été mis à jour avec succès.",
      });
    } catch (error) {
      if (error instanceof AuthError) {
        res.status(error.statusCode).json({
          success: false,
          message: error.message,
          code: error.code,
        });
        return;
      }

      console.error("Erreur lors de la réinitialisation du mot de passe:", error);
      res.status(500).json({
        success: false,
        message: "Erreur interne lors de la réinitialisation du mot de passe",
      });
    }
  }

  /** POST /api/auth/verify-email : confirme l'adresse email. */
  static async verifyEmail(req: Request, res: Response): Promise<void> {
    try {
      await AuthService.verifyEmail(req.body.token);
      res.status(200).json({ success: true, message: "Ton adresse email est confirmée." });
    } catch (error) {
      if (error instanceof AuthError) {
        res.status(error.statusCode).json({ success: false, message: error.message, code: error.code });
        return;
      }
      console.error("Erreur lors de la confirmation de l'email:", error);
      res.status(500).json({ success: false, message: "Erreur interne lors de la confirmation de l'email" });
    }
  }

  /** POST /api/auth/resend-verification : renvoie le lien de confirmation. */
  static async resendVerification(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      const { alreadyVerified } = await AuthService.resendVerification(req.userId!);
      res.status(200).json({
        success: true,
        alreadyVerified,
        message: alreadyVerified
          ? "Ton adresse email est déjà confirmée."
          : "Un nouveau lien de confirmation vient de t'être envoyé.",
      });
    } catch (error) {
      if (error instanceof AuthError) {
        res.status(error.statusCode).json({ success: false, message: error.message, code: error.code });
        return;
      }
      console.error("Erreur lors du renvoi du lien de confirmation:", error);
      res.status(500).json({ success: false, message: "Impossible d'envoyer l'email pour le moment." });
    }
  }

  /**
   * GET /api/auth/me
   * Récupérer le profil de l'utilisateur authentifié (via le token JWT)
   */
  static async getProfile(
    req: AuthenticatedRequest,
    res: Response
  ): Promise<void> {
    try {
      if (!req.userId) {
        res.status(401).json({
          success: false,
          message: "Authentification requise",
          code: "UNAUTHENTICATED",
        });
        return;
      }

      const user = await AuthService.getUserById(req.userId);

      if (!user) {
        res.status(404).json({
          success: false,
          message: "Utilisateur non trouvé",
          code: "USER_NOT_FOUND",
        });
        return;
      }

      res.status(200).json({
        success: true,
        user,
      });
    } catch (error) {
      console.error("Erreur lors de la récupération du profil:", error);
      res.status(500).json({
        success: false,
        message: "Erreur interne lors de la récupération du profil",
      });
    }
  }

  /**
   * POST /api/auth/google
   * Constate l'état d'un compte Google (connecté / nouveau / email déjà pris)
   * — ne crée et ne fusionne jamais rien (cf. AuthService.loginWithGoogle).
   */
  static async googleAuth(req: Request, res: Response): Promise<void> {
    try {
      const { credential } = req.body;
      const profile = await verifyGoogleCredential(credential);
      const result = await AuthService.loginWithGoogle(profile);

      if (result.status === "LOGGED_IN") {
        const token = signToken({ id: result.user.id });
        res.status(200).json({
          success: true,
          status: "LOGGED_IN",
          message: "Connexion réussie",
          user: result.user,
          token,
        });
        return;
      }

      res.status(200).json({ success: true, status: result.status, email: result.email });
    } catch (error) {
      AuthController.handleSocialAuthError(
        error,
        res,
        "Erreur lors de l'authentification Google",
        "l'authentification Google"
      );
    }
  }

  /**
   * POST /api/auth/google/complete
   * Seule voie de création d'un compte Google — exige termsAccepted=true
   * (déjà revalidé par Zod avant ce handler).
   */
  static async googleComplete(req: Request, res: Response): Promise<void> {
    try {
      const { credential } = req.body;
      const profile = await verifyGoogleCredential(credential);
      const newUser = await AuthService.completeGoogleSignup(profile, true, req.body.birthDate, req.body.territoryCode, req.body.language);
      const token = signToken({ id: newUser.id });

      res.status(201).json({
        success: true,
        message: "Inscription réussie",
        user: newUser,
        token,
      });
    } catch (error) {
      AuthController.handleSocialAuthError(
        error,
        res,
        "Erreur lors de l'inscription avec Google",
        "l'inscription avec Google"
      );
    }
  }

  /**
   * POST /api/auth/google/link
   * Associe Google au compte déjà authentifié (req.userId, requireAuth) —
   * jamais de fusion automatique par email seul.
   */
  static async googleLink(req: AuthenticatedRequest, res: Response): Promise<void> {
    try {
      if (!req.userId) {
        res.status(401).json({
          success: false,
          message: "Authentification requise",
          code: "UNAUTHENTICATED",
        });
        return;
      }

      const { credential } = req.body;
      const profile = await verifyGoogleCredential(credential);
      await AuthService.linkGoogleAccount(req.userId, profile);

      res.status(200).json({ success: true, message: "Compte Google associé." });
    } catch (error) {
      AuthController.handleSocialAuthError(
        error,
        res,
        "Erreur lors de l'association du compte Google",
        "l'association du compte Google"
      );
    }
  }

  // Jamais logger `req.body`/le jeton du provider — uniquement le message de
  // l'erreur, cf. audit sécurité Google.
  private static handleSocialAuthError(
    error: unknown,
    res: Response,
    logPrefix: string,
    actionLabel: string
  ): void {
    if (error instanceof SocialAuthError) {
      res.status(error.statusCode).json({
        success: false,
        message: error.message,
        code: error.code,
      });
      return;
    }

    if (error instanceof AuthError || error instanceof TerritoryError) {
      res.status(error.statusCode).json({
        success: false,
        message: error.message,
        code: error.code,
      });
      return;
    }

    console.error(logPrefix + ":", error instanceof Error ? error.message : "erreur inconnue");
    res.status(500).json({
      success: false,
      message: `Erreur interne lors de ${actionLabel}`,
    });
  }
}
