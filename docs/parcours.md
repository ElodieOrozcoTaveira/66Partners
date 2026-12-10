# Parcours — documentation technique

Module « parcours » : découvrir des itinéraires autour de soi, en générer, les
enregistrer et en faire des activités. Branche `parcours`. Réservé aux membres
connectés.

## Sources de données

| Besoin | Service | Conditions | Clé |
|---|---|---|---|
| Itinéraires balisés | Extraits OpenStreetMap Geofabrik (`languedoc-roussillon`, `midi-pyrenees`) | Licence ODbL : « © contributeurs OpenStreetMap » affiché sur la carte, la fiche et dans les GPX. Jamais les serveurs Overpass publics. | Non |
| Altitude, dénivelés, profil | IGN Géoplateforme, `elevationLine` (RGE ALTI®) | 5 000 points par requête, 5 requêtes/s par IP (au-delà : 429 et blocage 5 s). Licence Etalab 2.0. | Non |
| Commune de départ | geo.api.gouv.fr (Découpage administratif) | 50 requêtes/s par IP, latence parfois de plusieurs secondes. | Non |
| Génération d'itinéraires | OpenRouteService, `https://api.heigit.org/openrouteservice` | Offre gratuite ≈ 2 000 itinéraires/jour, 40/min ; boucles limitées à 100 km ; attribution « © openrouteservice.org by HeiGIT ». | `ORS_API_KEY`, serveur uniquement |

Les dénivelés des itinéraires balisés viennent toujours de l'IGN. Sans réponse
de l'IGN (hors de France, service indisponible), dénivelés, profil et
difficulté restent vides : rien n'est estimé à la place. Pour un parcours
**généré**, si l'IGN ne répond pas, on garde les altitudes SRTM renvoyées par
openrouteservice, avec la source affichée « SRTM (openrouteservice) ».

## Base de données

Migration `backend/drizzle/*_add_routes` (ne fait qu'ajouter ; PostGIS 3.5 est
déjà actif en prod).

- `routes` : tracé `geometry(LineString,4326)`, point de départ
  `geography(Point)` **calculé par Postgres** (colonne générée, index GiST,
  recherches `ST_DWithin`), latitude/longitude de départ (générées), commune et
  département de départ, territoire, distance, D+/D−, altitudes min/max, profil
  (200 points `[distance m, altitude m]`), boucle, difficulté estimée, terrain
  (% revêtu / non revêtu / sentier / inconnu), source (`OSM`, `GENERATED`,
  `COMMUNITY`), référence et licence de la source, date de la source,
  visibilité (`PRIVATE`, `PENDING`, `PUBLIC`), créateur, date de vérification.
- `route_sports` : sports pour lesquels un parcours convient.

Migration `backend/drizzle/*_route_favorites_activity_route` (ne fait
qu'ajouter) :

- `route_favorites` (membre, parcours, date) ;
- `activities.route_id` (parcours prévu, mis à `NULL` si le parcours est
  supprimé) ;
- `route_sports.derived` (sport déduit, voir plus bas) ;
- valeur `ROUTE` du type `report_context` (signalement d'un parcours).

Migration `backend/drizzle/*_route_generations` (ne fait qu'ajouter) :

- `routes.instructions` (jsonb, null par défaut) : étapes de guidage des
  parcours générés, **sans texte** (`type` openrouteservice, nom de voie,
  distance, indice du point) ; le site rédige la phrase dans la langue du membre.
- `route_generations` : une ligne par demande de génération (membre, sport,
  paramètres et leur empreinte SHA-256, nombre d'appels ORS faits, résultat ou
  code d'erreur, parcours enregistré). Sert de cache (7 jours), de quota par
  membre et de budget global quotidien.

Le tracé n'est jamais relu tel quel par Drizzle (le pilote renvoie du binaire) :
les requêtes le lisent avec `ST_AsGeoJSON`.

## Calculs (`backend/src/utils/routeMetrics.ts`)

Tous présentés comme des **estimations**.

- **Dénivelés** : points IGN tous les ~25 m, cumul avec un seuil de 3 m pour
  ignorer le bruit du modèle de terrain.
- **Difficulté** : kilomètres-effort (distance + D+/100 à pied, D+/40 en VTT,
  D+/50 à vélo de route), comparés à des seuils par famille de sport.
- **Durée indicative** : randonnée selon DIN 33466 (4 km/h, 300 m/h en montée,
  500 m/h en descente) ; course : km-effort × allure du niveau ; vélo :
  distance / vitesse à plat + D+ / vitesse ascensionnelle du niveau.
- **Terrain** : surface OSM déclarée, à défaut type de voie (route → revêtu,
  `track` → non revêtu, `path` → sentier).

- **Sports déduits** (« convient aussi à… », affichés comme estimation) :
  une randonnée balisée est aussi proposée en **Trail** si elle fait 3 à
  50 km, et en **Running** si elle fait 2 à 21 km avec au plus 20 m de D+ par
  km, au plus 30 % de sentier et moins de 50 % de terrain inconnu. Recalculés
  à la fin de chaque import, ou seuls avec `--sports-only`.

## Import OpenStreetMap

Relations `route=hiking|foot|running|mtb|bicycle` gardées si :
- `type=route` (pas les regroupements `superroute`), pas `state=proposed` ;
- toutes leurs voies sont dans l'extrait ;
- le tracé principal (rôles vides, `main`, `forward`) forme une ligne
  continue, essayé dans cet ordre :
  1. voies dans l'ordre des membres de la relation, chacune retournée si
     besoin, écarts de 25 m au plus comblés en ligne droite ;
  2. sinon voies remises dans l'ordre géographique (on rattache à chaque
     extrémité la voie la plus proche), écarts de 100 m au plus ;
  3. sinon le plus long tronçon continu, s'il couvre au moins 80 % de
     l'itinéraire (la description le signale) ;
- longueur admise : randonnée et pédestre 1–40 km, course 1–50 km, VTT 3–100 km,
  vélo 5–200 km (écarte les GR de plusieurs centaines de km) ;
- départ dans un des départements demandés (Occitanie par défaut).

Nom : `name:fr`, `name`, à défaut la référence balisée `ref` (ex. « PR12 »).
Sans aucun des trois, nom calculé après le départ : « Boucle de 8 km à
Céret », « De – À » (tags `from`/`to`), sinon « Itinéraire de 12 km depuis
Prades ».

Sports : `hiking`/`foot` → Randonnée, `running` → Running, `mtb` → VTT,
`bicycle` → Cyclisme. Les tags `distance`/`ascent` saisis à la main sont
ignorés : tout est recalculé.

### Lancer un import

```bash
# 1. Extrait (télécharge ~640 Mo, osmium dans un conteneur Debian jetable)
backend/scripts/osm-routes-extract.sh /chemin/travail

# 2. Import (dev)
cd backend && npm run routes:import -- /chemin/travail/routes.opl
#    un seul département :  ... routes.opl --departments=66
#    prod (image api)    :  node dist/src/db/import-osm-routes.js /data/routes.opl --prune
```

Premier import complet (9 décembre 2026, données Geofabrik du jour) :
4 197 relations lues, **1 336 parcours** retenus (1 066 randonnée, 135 VTT,
96 vélo, 39 course ; 780 boucles), de 13 (82) à 182 (12) par département ;
8 minutes. Principaux rejets : sans nom ni référence (1 351), tracé non
continu (828), incomplet dans l'extrait (222), longueur (236). Une dizaine de
parcours peuvent rester sans dénivelé si l'IGN ne répond pas à temps : ils
sont recalculés à l'import suivant.

Les relations sont traitées 4 par 4 ; les appels à l'IGN sont espacés de
250 ms (≤ 4/s, sous la limite de 5/s).

À relancer chaque mois. Une relation dont la date OSM n'a pas changé n'est pas
recalculée (aucun appel IGN). `--prune` supprime les parcours OSM des
départements traités qui ont disparu d'OSM ; il est annulé si plus de la
moitié des parcours disparaîtraient (extrait incomplet).

## Boucles pré-générées autour des communes

`backend/src/services/townLoops.services.ts`, lancé à la main (ou par cron) :

```bash
cd backend && npm run routes:town-loops -- --departments=66 --max-calls=400
#  prod (image api) : node dist/src/db/generate-town-loops.js --departments=66
```

Au départ du centre de chaque commune (geo.api.gouv.fr), plus peuplées
d'abord : Running 5 et 10 km dès 2 000 habitants, Cyclisme 40 km dès 5 000.
Calcul openrouteservice (boucle), altitudes IGN, instructions de guidage.

- Enregistrées publiques, source `GENERATED`, sans créateur, jamais vérifiées
  (la fiche affiche « tracé calculé automatiquement… non vérifié »).
- Écartées : distance à plus de 25 % de la demande, boucle non refermée,
  plus de 40 % du tracé parcouru deux fois (aller-retour), départ recalé
  hors de la commune.
- `source_ref` = `town-loop:<insee>:<sport>:<km>` : une boucle déjà calculée
  n'est pas refaite. Au plus `--max-calls` appels ORS par lancement (400 par
  défaut, 500 au plus : les 2 000 appels gratuits par jour sont partagés avec
  les 1 500 réservés aux membres) ; arrêt aussi si ORS répond « quota
  atteint ». Relancer les jours suivants pour continuer.

## Variables d'environnement

| Variable | Rôle | Défaut |
|---|---|---|
| `ORS_API_KEY` | Clé OpenRouteService (serveur uniquement) ; sans elle, le générateur est indisponible | — |
| `ORS_API_URL` | Service openrouteservice | `https://api.heigit.org/openrouteservice` |
| `ROUTE_GENERATIONS_PER_USER_DAY` | Générations par membre et par jour (hors cache, échecs compris) | `20` |
| `ROUTE_GENERATIONS_GLOBAL_DAY` | Appels ORS par jour, tous membres confondus | `1500` |
| `IGN_ELEVATION_URL` | Service altimétrique IGN | `https://data.geopf.fr/altimetrie/1.0/calcul/alti/rest/elevationLine.json` |
| `GEO_API_URL` | API Découpage administratif | `https://geo.api.gouv.fr` |

## Génération (`backend/src/services/routeGeneration.services.ts`)

- Sport → profil ORS : Randonnée et Trail `foot-hiking`, Marche et Running
  `foot-walking`, Cyclisme `cycling-road`, Gravel `cycling-regular`, VTT
  `cycling-mountain`. Évités : bacs et gués (plus les escaliers à vélo).
- Boucle : `round_trip` (3 points, graine = variante). Aller simple sans
  arrivée : point visé à distance / 1,3 dans une direction qui change à chaque
  variante (angle d'or), second essai à 90° si aucun chemin n'y mène.
- À vélo, le niveau règle `steepness_difficulty` (0 débutant … 3 expert).
- Altitudes IGN, commune de départ, terrain (surface et type de voie ORS),
  difficulté et durée comme pour les itinéraires balisés.
- Un parcours généré n'est jamais présenté comme vérifié : mention « Non
  vérifié » et avertissement (ni balisé ni vérifié sur le terrain).
- Enregistrement : en `PRIVATE`, à partir de la génération stockée côté
  serveur (le site n'envoie jamais de géométrie).

## API

Toutes les routes exigent d'être connecté (`requireAuth`). Un parcours
`PRIVATE` ou `PENDING` n'est visible que de son créateur, et des membres qui
voient une activité qui l'utilise.

| Méthode | Route | Rôle |
|---|---|---|
| GET | `/api/routes?lat&lng&radiusKm&sportId&minKm&maxKm&maxAscent&difficulty&loop&terrain&limit` | Parcours publics dont le départ est dans le rayon (5 à 100 km, 50 par défaut), triés par distance au départ. Résumé sans tracé complet, plus un tracé simplifié pour la carte. |
| GET | `/api/routes/:id` | Fiche : tracé complet (GeoJSON), profil, métriques, terrain, source et attribution, durée indicative selon le niveau du membre dans ce sport. |
| GET | `/api/routes/:id/gpx` | Fichier GPX (import Strava, montres). |
| GET | `/api/routes/generations/:id/gpx` | GPX d'une génération non enregistrée. |
| GET | `/api/routes/mine` | Mes parcours (générés et enregistrés). |
| GET | `/api/routes/favorites` | Parcours en favori. |
| PUT / DELETE | `/api/routes/:id/favorite` | Ajouter / retirer un favori. |
| POST | `/api/routes/:id/propose`, `/withdraw` | Proposer un parcours généré à la communauté / retirer la proposition. |
| GET | `/api/admin/routes/pending` | Admin : propositions en attente. |
| PATCH | `/api/admin/routes/:routeId` | Admin : `APPROVE` (public) ou `REJECT` (retour en privé). |
| DELETE | `/api/routes/:id` | Supprimer un de ses parcours non public. |
| GET | `/api/routes/generations/quota` | Générations restantes aujourd'hui. |
| POST | `/api/routes/generate` | Calculer un parcours (boucle ou aller simple), sans l'enregistrer. |
| POST | `/api/routes/generations/:id/save` | L'enregistrer dans « Mes parcours » (privé). |

Détail des paramètres et erreurs : `backend/docs/api-routes.md`.

Signalement : `POST /api/reports` avec `context: "ROUTE"` (parcours visible du
membre ; l'auteur signalé est le créateur, aucun pour un parcours importé).

Activités : `activities.route_id` (facultatif) indique le parcours prévu.
Le créateur ne peut choisir qu'un parcours public ou à lui ; les membres qui
voient l'activité voient alors ce parcours, même privé.

## Suivre ce parcours (site, `/parcours/:id/suivre`)

`frontend/src/pages/SuivreParcours`, calculs dans `frontend/src/lib/routeFollow.ts`.

- Position (`watchPosition`, haute précision) placée sur le tracé : recherche
  d'abord près de la dernière position connue (aller-retour, boucle qui
  repasse au même endroit), sinon sur tout le tracé.
- Hors du parcours à plus de 40 m (deux positions de suite, précision
  ≤ 35 m), de retour sous 25 m : bandeau, vibration, voix.
- Indications de direction pour les parcours générés (instructions ORS) :
  annonce à ~120 m puis au carrefour ; parcours OSM : « suis le balisage ».
  Annonce à chaque kilomètre, et à l'arrivée.
- Voix : Web Speech, dans la langue du site, coupable. Écran gardé allumé
  (Wake Lock). **Limite du web** : le suivi s'arrête quand le téléphone se
  verrouille (dit au membre avant de démarrer) ; l'app mobile le fera plus tard.
- Enregistrement : un point si précision ≤ 35 m et déplacement ≥ 5 m (ou
  15 s), un segment par reprise après pause, gardé dans le `localStorage` du
  téléphone (reprise après fermeture de la page).
- Fin : résumé, envoi vers Strava (`POST /api/strava/recordings`, rien n'est
  gardé côté serveur), téléchargement du GPX de la sortie, suppression.

Instructions de direction des parcours OSM (Valhalla) : pas encore.
