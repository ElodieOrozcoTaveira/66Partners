import "dotenv/config";
import { OCCITANIE_DEPARTMENTS } from "../services/osmRouteImport.services.js";
import { generateTownLoops } from "../services/townLoops.services.js";

/**
 * Boucles pré-générées autour des communes (cf. services/townLoops.services.ts).
 *
 *   npm run routes:town-loops -- [--departments=66,11] [--max-calls=400]
 *   (prod : node dist/src/db/generate-town-loops.js --departments=66)
 *
 * Les boucles déjà calculées sont sautées : relancer les jours suivants pour
 * continuer quand le plafond d'appels est atteint.
 */

const args = process.argv.slice(2);
const value = (name: string) => args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);

const departments = value("departments")?.split(",").map((code) => code.trim()) ?? OCCITANIE_DEPARTMENTS;
const maxCalls = Number(value("max-calls") ?? 400);
if (!Number.isInteger(maxCalls) || maxCalls < 1 || maxCalls > 500) {
  console.error("--max-calls : entre 1 et 500 (l'offre ORS gratuite est partagée avec les membres)");
  process.exit(1);
}

const startedAt = Date.now();
const stats = await generateTownLoops({ departments, maxCalls, log: (message) => console.log(message) });
console.log(JSON.stringify(stats, null, 2));
if (stats.stoppedByBudget) console.log("Plafond d'appels atteint : relancer demain pour continuer.");
console.log(`Terminé en ${Math.round((Date.now() - startedAt) / 1000)} s.`);
process.exit(0);
