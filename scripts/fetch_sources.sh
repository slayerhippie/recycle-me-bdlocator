#!/usr/bin/env bash
# Downloads raw source data into data/raw/. Failures are logged, not fatal,
# so one broken source doesn't block the rest.
set -u
OUT="data/raw"
mkdir -p "$OUT"
UA="Mozilla/5.0 (compatible; recycle-me-bdlocator data refresh)"

get() { # name url
  echo "== $1 <- $2"
  curl -sSL --retry 3 -m 120 -A "$UA" -o "$OUT/$1" -w "   HTTP %{http_code}, %{size_download} bytes\n" "$2" || echo "   FAILED"
}

# Oregon Liquor and Cannabis Commission: bottle bill redemption centers
get olcc_redemption_centers.pdf "https://www.oregon.gov/olcc/Docs/bottle_bill/RedemptionCenters.pdf"
get olcc_redemption_centers.html "https://www.oregon.gov/olcc/pages/redemption-centers.aspx"
# BottleDrop location finder
get bottledrop_locations.html "https://bottledrop.com/locations/"
# Oregon DEQ: E-Cycles collection sites and recycling lists
get deq_ecycles.html "https://www.oregon.gov/deq/ecycles/Pages/default.aspx"
get deq_ecycles_sites.pdf "https://www.oregon.gov/deq/ecycles/Documents/ecCollSiteList0225.pdf"
get deq_rem_list.pdf "https://www.oregon.gov/deq/recycling/Documents/recREMlist.pdf"
get deq_material_lists.html "https://www.oregon.gov/deq/recycling/pages/material-lists.aspx"

# OpenStreetMap: all recycling points and centres in Oregon
cat > /tmp/osm.q <<'Q'
[out:json][timeout:180];
area["ISO3166-2"="US-OR"][admin_level=4]->.or;
(
  nwr["amenity"="recycling"](area.or);
  nwr["shop"="scrap"](area.or);
  nwr["amenity"="waste_transfer_station"](area.or);
);
out center tags;
Q
echo "== osm_oregon_recycling.json <- overpass"
curl -sS --retry 3 -m 300 -A "$UA" --data-urlencode "data@/tmp/osm.q" \
  -o "$OUT/osm_oregon_recycling.json" -w "   HTTP %{http_code}, %{size_download} bytes\n" \
  https://overpass-api.de/api/interpreter || echo "   FAILED"

ls -la "$OUT"
