"""Merge all raw sources into data/processed/locations.{json,csv}.

Run from the repo root:  python3 scripts/build_dataset.py [--geocode]
--geocode looks up missing coordinates with the free US Census geocoder
(needs internet; results are cached in data/processed/geocode_cache.json).
"""
import csv, datetime, glob, io, json, os, re, sys, urllib.request

sys.path.insert(0, os.path.dirname(__file__))
import parse_bottledrop, parse_ecycles, parse_olcc

RAW, OUT = "data/raw", "data/processed"
TODAY = datetime.date.today().isoformat()

DEPOSIT_LABELS = {
    "full_service_redemption_center": "Full-service BottleDrop Redemption Center",
    "dealer_redemption_center": "Dealer Redemption Center (bag drop + 24 containers)",
    "bottledrop_express": "BottleDrop Express store (bag drop + 144 containers)",
    "bottledrop_plus": "BottleDrop Plus (20% more for bag returns)",
    "hand_count": "Hand count available",
    "self_serve_machine": "Self-serve return machines",
    "green_bag_drop": "Green/Blue Bag drop",
    "retail_exempt_limit": "Retailer: up to 144 containers/day",
    "retail_zone_limited": "Retailer in RC zone: up to 24 containers",
    "retail_zone_no_returns": "Retailer in RC zone: may refuse returns",
}

BD_ICON_MAP = {
    "bottleDrop_customer_service": ["full_service_redemption_center", "hand_count"],
    "hand_count_services": ["hand_count"],
    "bottle_return_machines": ["self_serve_machine"],
    "bag_drop": ["green_bag_drop"],
    "bottleDrop_plus_locations": ["bottledrop_plus"],
}
BD_ACCOUNT_ICONS = {
    "withdraw_funds": "Withdraw BottleDrop account cash",
    "card": "Get account card",
    "purchase_green_bags": "Buy Green Bags",
    "pick_up_blue_bags": "Pick up Blue Bags",
}

OSM_MATERIALS = {
    "beverage_containers": ["cans", "glass_bottles", "plastic_bottles", "beverage_cartons", "PET"],
    "electronics": ["electrical_appliances", "small_appliances", "computers", "mobile_phones", "electrical_items", "printer_cartridges", "printer_toner_cartridges"],
    "batteries": ["batteries", "car_batteries"],
    "paint": ["paint"],
    "plastics": ["plastic", "plastic_packaging", "plastic_bags", "PET", "PVC", "polyethylene"],
    "paper_cardboard": ["paper", "cardboard", "newspaper", "magazines", "paper_packaging", "cartons"],
    "glass": ["glass", "glass_bottles"],
    "metals_scrap": ["scrap_metal", "metal", "aluminium", "cans", "copper", "iron"],
    "household_hazardous_waste": ["hazardous_waste", "chemicals", "pesticides", "household_hazardous_waste"],
    "motor_oil": ["engine_oil", "oil", "waste_oil", "cooking_oil"],
    "fluorescent_lights": ["fluorescent_tubes", "light_bulbs", "low_energy_bulbs"],
    "tires": ["tyres"],
    "yard_debris": ["green_waste", "garden_waste", "wood", "organic"],
    "textiles": ["clothes", "shoes", "textiles"],
    "appliances": ["white_goods", "fridge_and_freezer", "electrical_appliances"],
    "styrofoam": ["polystyrene_foam", "styrofoam"],
}


def norm_addr(a):
    a = (a or "").lower()
    a = re.sub(r"[.,#]", " ", a)
    subs = {"street": "st", "avenue": "ave", "road": "rd", "boulevard": "blvd", "highway": "hwy", "drive": "dr",
            "lane": "ln", "place": "pl", "court": "ct", "north": "n", "south": "s", "east": "e", "west": "w",
            "northeast": "ne", "northwest": "nw", "southeast": "se", "southwest": "sw", "parkway": "pkwy"}
    toks = [subs.get(t, t) for t in a.split()]
    return " ".join(toks[:3])


DIRS = {"n", "s", "e", "w", "ne", "nw", "se", "sw"}


def fuzzy_key(a, city):
    """House number (no unit letter) + first street word that isn't a direction."""
    toks = norm_addr(a + " x x x").split() if a else []
    toks = (a or "").lower().replace(".", " ").replace(",", " ").split()
    if not toks or not re.match(r"^\d", toks[0]):
        return None
    num = re.match(r"^\d+", toks[0]).group(0)
    word = next((t for t in toks[1:] if t not in DIRS and t not in ("north", "south", "east", "west")), "")
    return (num, word[:5], (city or "").lower().split(" ")[0])


def blank(**kw):
    rec = {"id": "", "name": "", "address": "", "city": "", "zip": "", "lat": None, "lng": None,
           "phone": "", "website": "", "email": "", "hours": "",
           "deposit_types": [], "deposit_acceptance": "", "zone": "", "near_redemption_center": "",
           "materials": [], "services": [], "notes": "", "sources": [], "last_verified": TODAY}
    rec.update(kw)
    return rec


def load_bottledrop():
    found = {}
    files = glob.glob(f"{RAW}/bottledrop/*.html") + [f"{RAW}/bottledrop_locations.html"]
    for f in files:
        try:
            h = open(f, encoding="utf8").read()
            data = parse_bottledrop.load_any(h)
        except Exception as e:  # one bad page shouldn't stop the build
            print("  skip", f, e)
            continue
        for d in data:
            found[d["id"]] = d
    out = []
    for d in found.values():
        icons = parse_bottledrop.services(d)
        dts = sorted({t for i in icons for t in BD_ICON_MAP.get(i, [])})
        name = d["name"].strip()
        if "Dealer Redemption Center" in name:
            dts.append("dealer_redemption_center")
        if re.search(r"BottleDrop Express", name, re.I):
            dts.append("bottledrop_express")
        if re.search(r"^BottleDrop (Redemption Center|[A-Z][a-z]+)", name) and "customer_service" in " ".join(icons):
            dts.append("full_service_redemption_center")
        a = d["address"]
        out.append(blank(
            id=f"bd-{d['id']}", name=name, address=a.get("street", ""), city=a.get("city", ""),
            zip=a.get("zip", "") if str(a.get("zip", "")).isdigit() else "",
            lat=float(d["latitude"]) if d.get("latitude") else None,
            lng=float(d["longitude"]) if d.get("longitude") else None,
            phone=d.get("phone", ""), hours=re.sub(r"<[^>]+>", " ", d.get("hours") or "").strip(),
            website=(re.search(r'href="([^"]+)"', d.get("customAtmInfo", "")) or [None, ""])[1],
            deposit_types=sorted(set(dts)), materials=["beverage_containers"],
            services=[BD_ACCOUNT_ICONS[i] for i in icons if i in BD_ACCOUNT_ICONS],
            sources=["BottleDrop location finder"]))
    return out


def load_olcc():
    res = parse_olcc.parse(f"{RAW}/olcc_redemption_centers.pdf")
    out = []
    for i, s in enumerate(res["sites"]):
        out.append(blank(
            id=f"olcc-{i:04d}", name=s["name"], address=s["address"], city=s.get("city") or "",
            deposit_types=[s["deposit_type"]], deposit_acceptance=s.get("acceptance", ""),
            zone=s.get("zone", ""), near_redemption_center=s.get("near_rc", ""),
            materials=["beverage_containers"], notes=s.get("notes", ""),
            sources=[f"OLCC redemption center list (revised {res['revised']})"]))
    return out


def load_ecycles():
    res = parse_ecycles.parse(f"{RAW}/deq_ecycles_sites.pdf")
    return [blank(id=f"ecy-{i:04d}", name=s["name"], address=s["address"], city=s["city"], zip=s["zip"],
                  materials=s["materials"], notes=s["notes"],
                  sources=[f"DEQ Oregon E-Cycles list ({res['valid_as_of']})"])
            for i, s in enumerate(res["sites"])]


def load_osm():
    p = f"{RAW}/osm_oregon_recycling.json"
    try:
        data = json.load(open(p))
    except Exception:
        print("  OSM data missing or invalid, skipping")
        return []
    out = []
    for el in data.get("elements", []):
        t = el.get("tags", {})
        lat = el.get("lat") or el.get("center", {}).get("lat")
        lng = el.get("lon") or el.get("center", {}).get("lon")
        accepted = {k.split(":", 1)[1] for k, v in t.items() if k.startswith("recycling:") and v == "yes"}
        mats = sorted({m for m, keys in OSM_MATERIALS.items() if accepted & set(keys)})
        if t.get("shop") == "scrap":
            mats = sorted(set(mats) | {"metals_scrap"})
        if t.get("amenity") == "waste_transfer_station" and not mats:
            mats = ["general_recycling"]
        if not mats:
            mats = ["general_recycling"]
        name = t.get("name") or t.get("operator") or ""
        kind = t.get("recycling_type", "")
        if not name and kind == "container":
            continue  # unnamed street-side bins are too noisy for agencies
        addr = " ".join(x for x in [t.get("addr:housenumber"), t.get("addr:street")] if x)
        out.append(blank(
            id=f"osm-{el['type']}-{el['id']}", name=name or "Recycling drop-off", address=addr,
            city=t.get("addr:city", ""), zip=t.get("addr:postcode", "")[:5], lat=lat, lng=lng,
            phone=t.get("phone") or t.get("contact:phone", ""), website=t.get("website") or t.get("contact:website", ""),
            email=t.get("email") or t.get("contact:email", ""), hours=t.get("opening_hours", ""),
            materials=mats, notes=("Recycling centre" if kind == "centre" else ""),
            sources=["OpenStreetMap"]))
    return out


def merge(groups):
    """Merge records that share a normalized street address (and city when known)."""
    by_key, by_fuzzy, merged = {}, {}, []
    for recs in groups:
        for r in recs:
            key = norm_addr(r["address"])
            city = (r["city"] or "").lower().split(" ")[0]
            k = (key, city) if key and re.match(r"^\d", key) else None
            hit = by_key.get(k) if k else None
            if hit is None and k:
                # allow a city mismatch (OLCC groups by RC area, not postal city)
                hit = next((m for (kk, _), m in by_key.items() if kk == key), None) if key.count(" ") >= 2 else None
            fk = fuzzy_key(r["address"], r["city"])
            if hit is None and fk:
                hit = by_fuzzy.get(fk)
            if hit is None and "full_service_redemption_center" in r["deposit_types"]:
                # one full-service centre per city: match on city even if the address differs slightly
                hit = next((m for m in merged if "full_service_redemption_center" in m["deposit_types"]
                            and m["city"].lower() == (r["city"] or "").lower()
                            and fuzzy_key(m["address"], "")[1:2] == (fk or (None, None))[1:2]), None)
            if hit:
                for f in ("deposit_types", "materials", "services", "sources"):
                    hit[f] = sorted(set(hit[f]) | set(r[f]))
                for f in ("lat", "lng", "phone", "website", "email", "hours", "zip", "deposit_acceptance", "zone", "near_redemption_center"):
                    if not hit[f] and r[f]:
                        hit[f] = r[f]
                if r["notes"] and r["notes"] not in hit["notes"]:
                    hit["notes"] = (hit["notes"] + "; " + r["notes"]).strip("; ")
                hit.setdefault("_ids", []).append(r["id"])
            else:
                merged.append(r)
                if k:
                    by_key[k] = r
                if fk:
                    by_fuzzy.setdefault(fk, r)
    return merged


def name_tokens(n):
    n = (n or "").lower().replace("'", "").replace("’", "")
    toks = re.findall(r"[a-z]{3,}", n)
    stop = {"the", "market", "store", "foods", "food", "bottledrop", "dealer", "redemption", "center", "pharmacy"}
    return {t for t in toks if t not in stop}


def enrich_phones(recs):
    """Fill phone/website/hours from OpenStreetMap stores within ~200 m with a matching name."""
    p = f"{RAW}/osm_oregon_shops.json"
    if not os.path.exists(p):
        return 0
    try:
        shops = json.load(open(p)).get("elements", [])
    except Exception:
        return 0
    import math
    pts = []
    for e in shops:
        t = e.get("tags", {})
        lat = e.get("lat") or e.get("center", {}).get("lat")
        lng = e.get("lon") or e.get("center", {}).get("lon")
        if lat is None:
            continue
        toks = name_tokens(t.get("name", "")) | name_tokens(t.get("brand", ""))
        pts.append((lat, lng, toks, t))
    n = 0
    for r in recs:
        if r["phone"] or r["lat"] is None:
            continue
        rt = name_tokens(r["name"])
        best = None
        for lat, lng, toks, t in pts:
            dy = (lat - r["lat"]) * 111000
            dx = (lng - r["lng"]) * 111000 * math.cos(math.radians(r["lat"]))
            d = math.hypot(dx, dy)
            if d < 200 and rt & toks and (best is None or d < best[0]):
                best = (d, t)
        if best:
            t = best[1]
            r["phone"] = t.get("phone") or t.get("contact:phone", "")
            r["website"] = r["website"] or t.get("website") or t.get("contact:website", "")
            r["hours"] = r["hours"] or t.get("opening_hours", "")
            if "OpenStreetMap (phone/hours)" not in r["sources"]:
                r["sources"].append("OpenStreetMap (phone/hours)")
            n += 1
    return n


def geocode(recs):
    cache_p = f"{OUT}/geocode_cache.json"
    cache = json.load(open(cache_p)) if os.path.exists(cache_p) else {}
    todo = [r for r in recs if r["lat"] is None and r["address"]]
    for r in todo:
        q = f"{r['address']}, {r['city']}, OR {r['zip']}".strip()
        if q in cache:
            r["lat"], r["lng"] = cache[q] or (None, None)
    missing = [r for r in todo if r["lat"] is None and f"{r['address']}, {r['city']}, OR {r['zip']}".strip() not in cache]
    if "--geocode" in sys.argv and missing:
        for i in range(0, len(missing), 1000):
            chunk = missing[i:i + 1000]
            buf = io.StringIO()
            w = csv.writer(buf)
            for j, r in enumerate(chunk):
                w.writerow([j, r["address"], r["city"], "OR", r["zip"]])
            boundary = "----recycleme"
            body = (f"--{boundary}\r\nContent-Disposition: form-data; name=\"benchmark\"\r\n\r\nPublic_AR_Current\r\n"
                    f"--{boundary}\r\nContent-Disposition: form-data; name=\"addressFile\"; filename=\"a.csv\"\r\n"
                    f"Content-Type: text/csv\r\n\r\n{buf.getvalue()}\r\n--{boundary}--\r\n").encode()
            req = urllib.request.Request("https://geocoding.geo.census.gov/geocoder/locations/addressbatch",
                                         data=body, headers={"Content-Type": f"multipart/form-data; boundary={boundary}"})
            try:
                resp = urllib.request.urlopen(req, timeout=600).read().decode()
            except Exception as e:
                print("  geocoder error", e)
                break
            for row in csv.reader(io.StringIO(resp)):
                if len(row) < 3:
                    continue
                r = chunk[int(row[0])]
                q = f"{r['address']}, {r['city']}, OR {r['zip']}".strip()
                if row[2] == "Match" and len(row) > 5 and row[5]:
                    lng, lat = map(float, row[5].split(","))
                    r["lat"], r["lng"] = lat, lng
                    m = re.search(r"(\d{5})$", row[4])
                    if m and not r["zip"]:
                        r["zip"] = m.group(1)
                    cache[q] = [lat, lng]
                else:
                    cache[q] = None
        json.dump(cache, open(cache_p, "w"), indent=0, sort_keys=True)


def main():
    os.makedirs(OUT, exist_ok=True)
    sources = [("BottleDrop", load_bottledrop), ("OLCC", load_olcc), ("E-Cycles", load_ecycles), ("OpenStreetMap", load_osm)]
    groups = []
    for name, fn in sources:
        try:
            recs = fn()
        except Exception as e:
            print(f"{name}: FAILED {e}")
            recs = []
        print(f"{name}: {len(recs)} records")
        groups.append(recs)
    recs = merge(groups)
    for r in recs:
        if "full_service_redemption_center" in r["deposit_types"] and not any("BottleDrop" in x for x in r["sources"]):
            r["notes"] = (r["notes"] + "; Listed by OLCC but not on BottleDrop's finder, verify before visiting").strip("; ")
    geocode(recs)
    print(f"phones added from OpenStreetMap stores: {enrich_phones(recs)}")
    for r in recs:
        if "full_service_redemption_center" in r["deposit_types"] and not r["phone"]:
            r["phone"] = "503-542-5252"  # BottleDrop customer service (statewide)
            r["notes"] = (r["notes"] + "; Phone is BottleDrop customer service").strip("; ")
    for r in recs:
        r.pop("_ids", None)
        r["deposit_labels"] = [DEPOSIT_LABELS.get(d, d) for d in r["deposit_types"]]
    recs.sort(key=lambda r: (r["city"].lower(), r["name"].lower()))
    json.dump({"generated": TODAY, "count": len(recs), "locations": recs},
              open(f"{OUT}/locations.json", "w"), indent=1)
    cols = ["id", "name", "address", "city", "zip", "lat", "lng", "phone", "website", "email", "hours",
            "deposit_labels", "deposit_acceptance", "zone", "near_redemption_center", "materials", "services",
            "notes", "sources", "last_verified"]
    with open(f"{OUT}/locations.csv", "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(cols)
        for r in recs:
            w.writerow(["; ".join(r[c]) if isinstance(r[c], list) else r[c] for c in cols])
    print(f"merged: {len(recs)} locations; with coordinates: {sum(r['lat'] is not None for r in recs)}")


if __name__ == "__main__":
    main()
