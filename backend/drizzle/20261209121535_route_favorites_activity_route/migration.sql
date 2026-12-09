ALTER TYPE "report_context" ADD VALUE 'ROUTE';--> statement-breakpoint
CREATE TABLE "route_favorites" (
	"user_id" uuid,
	"route_id" uuid,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "route_favorites_pkey" PRIMARY KEY("user_id","route_id")
);
--> statement-breakpoint
ALTER TABLE "activities" ADD COLUMN "route_id" uuid;--> statement-breakpoint
ALTER TABLE "route_sports" ADD COLUMN "derived" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX "activities_route_id_idx" ON "activities" ("route_id");--> statement-breakpoint
CREATE INDEX "route_favorites_route_id_idx" ON "route_favorites" ("route_id");--> statement-breakpoint
ALTER TABLE "activities" ADD CONSTRAINT "activities_route_id_routes_id_fkey" FOREIGN KEY ("route_id") REFERENCES "routes"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "route_favorites" ADD CONSTRAINT "route_favorites_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "route_favorites" ADD CONSTRAINT "route_favorites_route_id_routes_id_fkey" FOREIGN KEY ("route_id") REFERENCES "routes"("id") ON DELETE CASCADE;