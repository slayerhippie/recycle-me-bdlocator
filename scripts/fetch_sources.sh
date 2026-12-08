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
get bottledrop_locationsMap.js "https://bottledrop.com/wp-content/plugins/pixelspoke-bottle-drop-locations-map/public/js/locationsMap.js"
# The finder returns the ~100 sites nearest a point, so query a grid of points
# covering Oregon (coarse statewide, finer in the Willamette Valley).
mkdir -p "$OUT/bottledrop"
rm -f "$OUT"/bottledrop/*.html
BD_AJAX="https://bottledrop.com/wp-content/plugins/pixelspoke-bottle-drop-locations-map/public/ajax-apiToggle.php"
python3 scripts/grid_points.py | while read -r lat lng; do
  f="$OUT/bottledrop/${lat}_${lng}.html"
  curl -sS --retry 3 -m 60 -A "$UA" -X POST "$BD_AJAX" \
    --data-urlencode "latLng[lat]=$lat" --data-urlencode "latLng[lng]=$lng" \
    --data-urlencode "text=" --data-urlencode "isInitialPageLoad=false" \
    -o "$f" -w "   bd $lat,$lng HTTP %{http_code}, %{size_download} bytes\n" || echo "   FAILED $lat,$lng"
  sleep 1
done

# Oregon DEQ: E-Cycles collection sites and recycling lists
get deq_ecycles.html "https://www.oregon.gov/deq/ecycles/Pages/default.aspx"
get deq_ecycles_sites.pdf "https://www.oregon.gov/deq/ecycles/Documents/ecCollSiteList0225.pdf"
get deq_rem_list.pdf "https://www.oregon.gov/deq/recycling/Documents/recREMlist.pdf"
get deq_material_lists.html "https://www.oregon.gov/deq/recycling/pages/material-lists.aspx"

# Household hazardous waste programs by county (DEQ)
get deq_hhw_by_county.html "https://www.oregon.gov/deq/Hazards-and-Cleanup/hw/Pages/HHW-by-County.aspx"
curl -sS -m 120 -A "$UA" -H "Accept: application/json;odata=nometadata" -o "$OUT/deq_hhw_by_county_item.json" \
  "https://www.oregon.gov/deq/Hazards-and-Cleanup/hw/_api/web/lists(guid'9c89480c-c88d-44b3-98b8-d0703eac03c4')/items(17)" \
  -w "   deq_hhw_by_county_item.json HTTP %{http_code}\n" || echo "   FAILED"
get deq_hhw_events.html "https://www.oregon.gov/deq/Hazards-and-Cleanup/hw/Pages/HHW-Events.aspx"
# PaintCare paint drop-off sites
get paintcare_locator.html "https://www.paintcare.org/drop-off-locations/"
get paintcare_oregon.html "https://www.paintcare.org/states/oregon/"
# Call2Recycle battery drop-off sites
get call2recycle_locator.html "https://www.call2recycle.org/locator/"
get batterynetwork_locator.html "https://locator.batterynetwork.org/"
get paintcare_sites.json "https://www.paintcare.org/wp-content/uploads/pc-site-locator/sites.json"
# Oregon Metro "Find a recycler" (Portland region)
get metro_find_recycler.html "https://www.oregonmetro.gov/tools-living/garbage-and-recycling/find-a-recycler"
get metro_need_rid.html "https://www.oregonmetro.gov/waste-disposal-and-prevention/need-get-rid-something"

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
# Keep the last good copy if every mirror fails or returns an error page
ok=0
for ep in https://overpass-api.de/api/interpreter https://overpass.kumi.systems/api/interpreter https://overpass.private.coffee/api/interpreter; do
  for attempt in 1 2; do
    code=$(curl -sS -m 300 -A "recycle-me-bdlocator/0.1 (github.com/slayerhippie/recycle-me-bdlocator)" \
      -H "Accept: application/json" --data-urlencode "data@/tmp/osm.q" \
      -o /tmp/osm.json -w "%{http_code}" "$ep") || code=000
    echo "   $ep attempt $attempt HTTP $code"
    if [ "$code" = "200" ] && python3 -c "import json,sys; d=json.load(open('/tmp/osm.json')); sys.exit(0 if len(d.get('elements',[]))>50 else 1)"; then
      mv /tmp/osm.json "$OUT/osm_oregon_recycling.json"; ok=1; break 2
    fi
    sleep 30
  done
done
[ $ok = 1 ] || echo "   OpenStreetMap download failed; keeping previous copy"

# OpenStreetMap: Oregon stores with phone numbers (to fill in phones for retail return sites)
cat > /tmp/osm_shops.q <<'Q'
[out:json][timeout:240];
area["ISO3166-2"="US-OR"][admin_level=4]->.or;
(
  nwr["shop"~"^(supermarket|convenience|department_store|alcohol|variety_store|doityourself|hardware|wholesale|chemist|sports|general|beverages)$"]["phone"](area.or);
  nwr["shop"~"^(supermarket|convenience|department_store|alcohol|variety_store|doityourself|hardware|wholesale|chemist|sports|general|beverages)$"]["contact:phone"](area.or);
  nwr["amenity"="pharmacy"]["phone"](area.or);
);
out center tags;
Q
sleep 20
for ep in https://overpass-api.de/api/interpreter https://overpass.kumi.systems/api/interpreter; do
  code=$(curl -sS -m 300 -A "recycle-me-bdlocator/0.1 (github.com/slayerhippie/recycle-me-bdlocator)" \
    -H "Accept: application/json" --data-urlencode "data@/tmp/osm_shops.q" -o /tmp/osm_shops.json -w "%{http_code}" "$ep") || code=000
  echo "   shops $ep HTTP $code"
  if [ "$code" = "200" ] && python3 -c "import json,sys; d=json.load(open('/tmp/osm_shops.json')); sys.exit(0 if len(d.get('elements',[]))>100 else 1)"; then
    mv /tmp/osm_shops.json "$OUT/osm_oregon_shops.json"; break
  fi
  sleep 30
done

ls -la "$OUT"
