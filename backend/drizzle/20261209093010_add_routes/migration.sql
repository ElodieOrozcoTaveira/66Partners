CREATE EXTENSION IF NOT EXISTS postgis;--> statement-breakpoint
CREATE TYPE "route_difficulty" AS ENUM('EASY', 'MODERATE', 'HARD', 'VERY_HARD');--> statement-breakpoint
CREATE TYPE "route_source" AS ENUM('OSM', 'GENERATED', 'COMMUNITY');--> statement-breakpoint
CREATE TYPE "route_visibility" AS ENUM('PRIVATE', 'PENDING', 'PUBLIC');--> statement-breakpoint
CREATE TABLE "route_sports" (
	"route_id" uuid,
	"sport_id" uuid,
	CONSTRAINT "route_sports_pkey" PRIMARY KEY("route_id","sport_id")
);
--> statement-breakpoint
CREATE TABLE "routes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"name" varchar(200) NOT NULL,
	"description" text,
	"geom" geometry(LineString,4326) NOT NULL,
	"start_point" geography(Point,4326) GENERATED ALWAYS AS ((ST_StartPoint(geom))::geography) STORED,
	"start_latitude" double precision GENERATED ALWAYS AS (ST_Y(ST_StartPoint(geom))) STORED,
	"start_longitude" double precision GENERATED ALWAYS AS (ST_X(ST_StartPoint(geom))) STORED,
	"start_city" varchar(100),
	"start_insee_code" varchar(5),
	"department_code" varchar(3),
	"territory_id" uuid,
	"distance_m" integer NOT NULL,
	"ascent_m" integer,
	"descent_m" integer,
	"min_altitude_m" integer,
	"max_altitude_m" integer,
	"elevation_profile" jsonb,
	"elevation_source" varchar(50),
	"is_loop" boolean NOT NULL,
	"difficulty" "route_difficulty",
	"terrain" jsonb,
	"source" "route_source" NOT NULL,
	"source_ref" varchar(100),
	"source_license" varchar(50),
	"source_attribution" varchar(255),
	"source_updated_at" timestamp,
	"visibility" "route_visibility" DEFAULT 'PRIVATE'::"route_visibility" NOT NULL,
	"creator_id" uuid,
	"verified_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "route_sports_sport_id_idx" ON "route_sports" ("sport_id");--> statement-breakpoint
CREATE UNIQUE INDEX "routes_source_ref_unique" ON "routes" ("source","source_ref");--> statement-breakpoint
CREATE INDEX "routes_start_point_idx" ON "routes" USING gist ("start_point");--> statement-breakpoint
CREATE INDEX "routes_geom_idx" ON "routes" USING gist ("geom");--> statement-breakpoint
CREATE INDEX "routes_visibility_idx" ON "routes" ("visibility");--> statement-breakpoint
CREATE INDEX "routes_creator_id_idx" ON "routes" ("creator_id");--> statement-breakpoint
ALTER TABLE "route_sports" ADD CONSTRAINT "route_sports_route_id_routes_id_fkey" FOREIGN KEY ("route_id") REFERENCES "routes"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "route_sports" ADD CONSTRAINT "route_sports_sport_id_sports_id_fkey" FOREIGN KEY ("sport_id") REFERENCES "sports"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "routes" ADD CONSTRAINT "routes_territory_id_territories_id_fkey" FOREIGN KEY ("territory_id") REFERENCES "territories"("id") ON DELETE SET NULL;--> statement-breakpoint
ALTER TABLE "routes" ADD CONSTRAINT "routes_creator_id_users_id_fkey" FOREIGN KEY ("creator_id") REFERENCES "users"("id") ON DELETE SET NULL;