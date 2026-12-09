import "dotenv/config";
import { importOsmRoutes, OCCITANIE_DEPARTMENTS } from "../services/osmRouteImport.services.js";

/**
 * Import des itinéraires balisés OSM (cf. services/osmRouteImport.services.ts).
 *
 *   npm run routes:import -- <fichier.opl> [--departments=66,11] [--prune]
 *   (prod : node dist/src/db/import-osm-routes.js <fichier.opl> --prune)
 *
 * --departments : départements gardés (défaut : toute l'Occitanie).
 * --prune       : supprime les parcours OSM de ces départements absents du
 *                 fichier (relation supprimée dans OSM). À n'utiliser qu'avec
 *                 un extrait couvrant tous ces départements.
 */

const args = process.argv.slice(2);
const oplPath = args.find((arg) => !arg.startsWith("--"));
const departmentsArg = args.find((arg) => arg.startsWith("--departments="));

if (!oplPath) {
  console.error("Usage : import-osm-routes <fichier.opl> [--departments=66,11] [--prune]");
  process.exit(1);
}

const departments = departmentsArg
  ? departmentsArg.slice("--departments=".length).split(",").map((code) => code.trim())
  : OCCITANIE_DEPARTMENTS;

const startedAt = Date.now();
const stats = await importOsmRoutes({
  oplPath,
  departments,
  prune: args.includes("--prune"),
  log: (message) => console.log(message),
});

console.log(JSON.stringify(stats, null, 2));
console.log(`Terminé en ${Math.round((Date.now() - startedAt) / 1000)} s.`);
process.exit(0);
