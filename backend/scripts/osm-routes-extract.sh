#!/bin/sh
# Prépare le fichier d'entrée de l'import des parcours (import-osm-routes).
#
#   backend/scripts/osm-routes-extract.sh <dossier de travail>
#
# 1. Télécharge les extraits Geofabrik couvrant l'Occitanie (Geofabrik découpe
#    encore selon les anciennes régions) et vérifie leurs sommes MD5.
# 2. Avec osmium (dans un conteneur Debian jetable, rien à installer) : garde
#    les relations route=hiking|foot|running|mtb|bicycle et les voies/nœuds
#    qu'elles utilisent, fusionne les deux régions, écrit routes.opl.
#
# Données © contributeurs OpenStreetMap, licence ODbL. Ne jamais remplacer ce
# téléchargement par des requêtes aux serveurs Overpass publics.
set -eu

WORKDIR=${1:?Usage : osm-routes-extract.sh <dossier de travail>}
REGIONS="languedoc-roussillon midi-pyrenees"
BASE_URL="https://download.geofabrik.de/europe/france"

mkdir -p "$WORKDIR"
cd "$WORKDIR"

for region in $REGIONS; do
  echo "Téléchargement de $region…"
  curl -fsSL -o "$region-latest.osm.pbf" "$BASE_URL/$region-latest.osm.pbf"
  curl -fsSL -o "$region-latest.osm.pbf.md5" "$BASE_URL/$region-latest.osm.pbf.md5"
  md5sum -c "$region-latest.osm.pbf.md5"
done

docker run --rm -v "$PWD":/data -w /data debian:bookworm-slim sh -c '
  set -e
  apt-get update -qq >/dev/null && apt-get install -y -qq osmium-tool >/dev/null
  for region in '"$REGIONS"'; do
    osmium tags-filter "$region-latest.osm.pbf" r/route=hiking,foot,running,mtb,bicycle -o "$region-routes.osm.pbf" --overwrite
  done
  osmium merge *-routes.osm.pbf -o routes.osm.pbf --overwrite
  osmium cat routes.osm.pbf -f opl -o routes.opl --overwrite
  chmod a+r routes.opl
'

echo "Prêt : $WORKDIR/routes.opl"
