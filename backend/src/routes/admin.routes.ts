import { Router } from "express";
import { AdminController } from "../controllers/admin.controller.js";
import { PushController } from "../controllers/push.controller.js";
import { pushSubscribeSchema, pushUnsubscribeSchema } from "../validations/push.validations.js";
import { requireAdminAuth } from "../middlewares/adminAuth.middleware.js";
import { RouteController } from "../controllers/route.controller.js";
import { adminRouteDecisionSchema, adminRouteIdParamSchema } from "../validations/route.validations.js";
import { validateBody, validateParams, validateQuery } from "../middlewares/validation.middleware.js";
import {
  adminForgotPasswordLimiter,
  adminResetPasswordLimiter,
} from "../middlewares/rateLimit.middleware.js";
import {
  adminLoginSchema,
  adminResetPasswordSchema,
  adminActivityIdParamSchema,
  adminTerritoryQuerySchema,
  adminUserIdParamSchema,
  statsRangeQuerySchema,
} from "../validations/admin.validations.js";
import {
  adminReportIdParamSchema,
  adminReportStatusSchema,
  adminReportsQuerySchema,
} from "../validations/moderation.validations.js";

/*
POST /admin/auth/login
POST /admin/auth/forgot-password
POST /admin/auth/reset-password
GET /admin/territories
GET /admin/stats/overview
GET /admin/stats/user-evolution
GET /admin/stats/territory-breakdown
GET /admin/stats/insights
GET /admin/users
GET /admin/users/:userId
DELETE /admin/users/:userId
GET /admin/activities
GET /admin/activities/:activityId
GET /admin/reports
PATCH /admin/reports/:reportId
POST /admin/push/subscribe
POST /admin/push/unsubscribe
*/

const router = Router();

router.post("/auth/login", validateBody(adminLoginSchema), AdminController.login);
router.post("/auth/forgot-password", adminForgotPasswordLimiter, AdminController.forgotPassword);
router.post(
  "/auth/reset-password",
  adminResetPasswordLimiter,
  validateBody(adminResetPasswordSchema),
  AdminController.resetPassword
);

router.get("/territories", requireAdminAuth, AdminController.listTerritories);

router.get(
  "/stats/overview",
  requireAdminAuth,
  validateQuery(statsRangeQuerySchema),
  AdminController.statsOverview
);
router.get(
  "/stats/user-evolution",
  requireAdminAuth,
  validateQuery(statsRangeQuerySchema),
  AdminController.userEvolution
);
router.get(
  "/stats/territory-breakdown",
  requireAdminAuth,
  validateQuery(statsRangeQuerySchema),
  AdminController.territoryBreakdown
);

router.get(
  "/stats/insights",
  requireAdminAuth,
  validateQuery(adminTerritoryQuerySchema),
  AdminController.insights
);

router.get(
  "/users",
  requireAdminAuth,
  validateQuery(adminTerritoryQuerySchema),
  AdminController.listUsers
);
router.get(
  "/users/:userId",
  requireAdminAuth,
  validateParams(adminUserIdParamSchema),
  AdminController.userDetail
);
router.delete(
  "/users/:userId",
  requireAdminAuth,
  validateParams(adminUserIdParamSchema),
  AdminController.deleteUser
);
router.get(
  "/activities",
  requireAdminAuth,
  validateQuery(adminTerritoryQuerySchema),
  AdminController.listActivities
);
router.get(
  "/activities/:activityId",
  requireAdminAuth,
  validateParams(adminActivityIdParamSchema),
  AdminController.activityDetail
);

router.get(
  "/reports",
  requireAdminAuth,
  validateQuery(adminReportsQuerySchema),
  AdminController.listReports
);
router.patch(
  "/reports/:reportId",
  requireAdminAuth,
  validateParams(adminReportIdParamSchema),
  validateBody(adminReportStatusSchema),
  AdminController.updateReport
);

// Parcours proposés par les membres (validation avant publication).
router.get("/routes/pending", requireAdminAuth, RouteController.adminPending);
router.patch(
  "/routes/:routeId",
  requireAdminAuth,
  validateParams(adminRouteIdParamSchema),
  validateBody(adminRouteDecisionSchema),
  RouteController.adminDecide
);

// Alertes push admin (nouvelle inscription) sur l'appareil de l'admin.
router.post(
  "/push/subscribe",
  requireAdminAuth,
  validateBody(pushSubscribeSchema),
  PushController.adminSubscribe
);
router.post(
  "/push/unsubscribe",
  requireAdminAuth,
  validateBody(pushUnsubscribeSchema),
  PushController.adminUnsubscribe
);

export default router;
