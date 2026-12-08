"""Parse the OLCC "Redemption Centers" PDF into individual sites.

The PDF is a multi-column layout:
  left side   - one block per full-service BottleDrop Redemption Center (RC),
                with the retailers in its zones (Zone 1 / Zone 2 / Low Impact /
                Convenience Zone) and nearby exempt retailers
  right side  - Dealer Redemption Centers (DRC) and BottleDrop Express (BDE)
                stores, grouped under UPPERCASE city headings
"""
import json, re, sys
import pdfplumber

RC_X, ZONE1_X, ZONE2_X, EXEMPT_X, RIGHT_X, BDE_X = 120, 245, 350, 505, 620, 9999
ADDRESS_RE = re.compile(r"^(\d|hwy|highway|us[- ]\d|po box|one |main st)", re.I)


def looks_like_address(t):
    return bool(ADDRESS_RE.match(t)) and not re.match(r"^\d+(st|nd|rd|th) street beverage", t, re.I)


def lines_of(page):
    words = sorted(page.extract_words(x_tolerance=3), key=lambda w: (round(w["top"]), w["x0"]))
    out = []
    for w in words:
        prev = out[-1] if out else None
        if prev and abs(prev["top"] - w["top"]) < 2 and 0 <= w["x0"] - prev["x1"] < 6:
            prev["text"] += " " + w["text"]
            prev["x1"] = w["x1"]
        else:
            out.append({"x": w["x0"], "x1": w["x1"], "top": w["top"], "text": w["text"]})
    return out


def fix_letter_spacing(t):
    """Undo PDF letter-spacing artifacts like 'F r e d M eyer'."""
    toks = t.split(" ")
    if sum(len(x) == 1 and x.isalpha() for x in toks) < 2:
        return t
    out = [toks[0]]
    for x in toks[1:]:
        if x[:1].islower() and (len(x) == 1 or len(out[-1]) == 1 or out[-1][-1:].islower() and len(x) <= 2):
            out[-1] += x
        else:
            out.append(x)
    return " ".join(out)


def pair_entries(lines):
    """Alternate name/address lines into entries; non-address lines that
    appear where an address is expected become notes on the previous entry."""
    out, cur = [], None
    for t in map(fix_letter_spacing, lines):
        if cur and cur.get("address") is None:
            if looks_like_address(t) or not out and False:
                cur["address"] = t
                continue
            # a wrapped name line
            cur["name"] += " " + t
            continue
        cur = {"name": t, "address": None}
        out.append(cur)
    return out


def parse(path):
    pdf = pdfplumber.open(path)
    revised = None
    blocks, block = [], None
    right = {"DRC": [], "BDE": []}
    right_city = {"DRC": None, "BDE": None}

    for pno, page in enumerate(pdf.pages):
        lines = lines_of(page)
        text = " ".join(l["text"] for l in lines)
        m = re.search(r"Revised\s+([\d/]+)", text)
        if m:
            revised = m.group(1)
        headers = sorted({round(l["top"]) for l in lines if "radius from RC" in l["text"]})
        footnote_top = min([l["top"] for l in lines if l["text"].startswith("*Bag drop")] or [9999])

        for l in sorted(lines, key=lambda l: (l["top"], l["x"])):
            x, top, t = l["x"], l["top"], l["text"]
            if pno == 0 and top < 100:  # page title area
                continue
            if top >= footnote_top - 1:
                continue
            if "Revised" in t or t.startswith("NOTE:"):
                continue
            # ---------- right side: DRC / BDE ----------
            if x >= EXEMPT_X:
                col = "DRC" if x < RIGHT_X else "BDE"
                if re.match(r"^[A-Z]", t) and t.isupper() or re.fullmatch(r"[A-Z .'\-]+(\([A-Za-z .]+\))?", t):
                    right_city[col] = t.title()
                    right[col].append({"city_heading": right_city[col]})
                else:
                    right[col].append({"line": t})
                continue
            # ---------- left side: RC blocks ----------
            starts = [h for h in headers if h - 10 <= top]
            if starts:
                bstart = max(starts)
                if block is None or block["_key"] != (pno, bstart):
                    block = {"city": None, "rc": [], "zone1": [], "zone2": [], "exempt": [], "zone_labels": {}, "_key": (pno, bstart)}
                    blocks.append(block)
                in_header = top - bstart <= 14
            else:
                in_header = False
            if block is None:
                continue
            if in_header:
                if x < RC_X and not re.match(r"^\d", t):
                    block["city"] = t
                elif 150 < x < 245 and ("Low Impact" in t or "Convenience" in t or t.startswith("Zone 1")):
                    block["zone_labels"]["zone1"] = re.sub(r"\s+", " ", t)
                elif "radius" in t:
                    block["zone_labels"][("zone2" if x >= 245 else "zone1") + "_radius"] = t
                if x >= RC_X or not re.match(r"^\d", t):
                    continue
            if x < RC_X:
                block["rc"].append(t)
            elif x < ZONE1_X:
                block["zone1"].append(t)
            elif x < ZONE2_X:
                block["zone2"].append(t)
            else:
                block["exempt"].append(t)

    sites = []
    for b in blocks:
        city = b["city"]
        rc_lines = [t for t in b["rc"]]
        addr, approved = [], None
        for t in rc_lines:
            if t.startswith("approved"):
                approved = t.replace("approved", "").strip()
            elif not approved:
                addr.append(t)
        rc_addr = " ".join(addr).replace("- ", "-").strip()
        sites.append({
            "name": f"BottleDrop Redemption Center - {city}",
            "address": rc_addr, "city": city,
            "deposit_type": "full_service_redemption_center",
            "acceptance": "Full service: hand count, return machines, Green Bag drop",
            "notes": f"Approved {approved}" if approved else "",
        })
        z1 = b["zone_labels"].get("zone1", "Zone 1")
        z2_present = bool(b["zone2"])
        for key, dtype, acc in [
            ("zone1", "retail_zone_no_returns", "Within RC zone: retailer may refuse returns (accept 0)"),
            ("zone2", "retail_zone_limited", "Within RC zone 2: accepts up to 24 containers, 8AM-8PM"),
            ("exempt", "retail_exempt_limit", "Accepts 144 containers per person per day by hand count or machine, 8AM-8PM"),
        ]:
            for e in pair_entries(b[key]):
                star = "*" in e["name"]
                sites.append({
                    "name": e["name"].replace("*", "").strip(),
                    "address": e["address"] or "",
                    "city": city,
                    "deposit_type": dtype,
                    "acceptance": acc,
                    "zone": (z1 if key == "zone1" else ("Zone 2" if key == "zone2" else "")) + (f" ({b['zone_labels'].get(key + '_radius')})" if b["zone_labels"].get(key + "_radius") else ""),
                    "notes": "Bag drop facility 7AM-10PM" if star else "",
                    "near_rc": city,
                })

    for col, dtype, acc in [
        ("DRC", "dealer_redemption_center", "Accepts bag drop-offs and 24 containers per person per day by hand count or machine, 8AM-8PM"),
        ("BDE", "bottledrop_express", "Accepts 144 containers per person per day by hand count or machine, and bag drop-offs, 8AM-8PM"),
    ]:
        city, buf = None, []

        def flush():
            for e in pair_entries(buf):
                sites.append({"name": e["name"].replace("*", "").strip(), "address": e["address"] or "",
                              "city": city, "deposit_type": dtype, "acceptance": acc, "notes": ""})

        for item in right[col]:
            if "city_heading" in item:
                flush(); buf = []
                city = item["city_heading"]
            else:
                t = item["line"]
                if t.startswith(("Convenience Zone", "Bags are accepted", "Accept", "person per", "from 8", "of Portland", "hand count", "bag drop")):
                    # attach as a note to the most recent site in this column
                    if buf:
                        buf.append("__NOTE__" + t)
                    continue
                buf.append(t)
        flush()

    # move __NOTE__ lines that slipped into names/addresses
    for s in sites:
        for k in ("name", "address"):
            if "__NOTE__" in (s.get(k) or ""):
                parts = s[k].split("__NOTE__")
                s[k] = parts[0].strip()
                s["notes"] = (s.get("notes", "") + " " + " ".join(parts[1:])).strip()
    for s in sites:
        s["name"] = fix_letter_spacing(s["name"])
    sites = [s for s in sites if len(s["name"]) > 2 and not s["name"].startswith("__NOTE__")]
    return {"revised": revised, "sites": sites}


if __name__ == "__main__":
    res = parse(sys.argv[1])
    json.dump(res, open(sys.argv[2], "w"), indent=1)
    from collections import Counter
    print("revised", res["revised"], "sites", len(res["sites"]))
    print(Counter(s["deposit_type"] for s in res["sites"]))
    print("missing address:", sum(1 for s in res["sites"] if not s["address"]))
