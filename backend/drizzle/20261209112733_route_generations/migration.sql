CREATE TABLE "route_generations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"user_id" uuid NOT NULL,
	"sport_id" uuid,
	"params" jsonb NOT NULL,
	"params_hash" varchar(64) NOT NULL,
	"ors_calls" integer DEFAULT 0 NOT NULL,
	"result" jsonb,
	"error_code" varchar(50),
	"saved_route_id" uuid,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "routes" ADD COLUMN "instructions" jsonb;--> statement-breakpoint
CREATE INDEX "route_generations_user_created_idx" ON "route_generations" ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "route_generations_hash_created_idx" ON "route_generations" ("params_hash","created_at");--> statement-breakpoint
CREATE INDEX "route_generations_created_idx" ON "route_generations" ("created_at");--> statement-breakpoint
ALTER TABLE "route_generations" ADD CONSTRAINT "route_generations_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "route_generations" ADD CONSTRAINT "route_generations_sport_id_sports_id_fkey" FOREIGN KEY ("sport_id") REFERENCES "sports"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "route_generations" ADD CONSTRAINT "route_generations_saved_route_id_routes_id_fkey" FOREIGN KEY ("saved_route_id") REFERENCES "routes"("id") ON DELETE SET NULL;