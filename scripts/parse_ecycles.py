"""Parse DEQ's Oregon E-Cycles collection site list (PDF) into sites."""
import json, re, subprocess, sys


def titlefix(s):
    # the PDF title-cases ordinals and directions oddly: "61St", "Ne"
    s = re.sub(r"\b(\d+)(St|Nd|Rd|Th)\b", lambda m: m.group(1) + m.group(2).lower(), s)
    return re.sub(r"\b(Ne|Nw|Se|Sw)\b", lambda m: m.group(1).upper(), s)


def parse(path):
    text = subprocess.run(["pdftotext", "-layout", path, "-"], capture_output=True, text=True, check=True).stdout
    m = re.search(r"Valid as of ([A-Za-z.]+ \d+, \d{4})", text)
    sites = []
    for line in text.splitlines():
        parts = [p.strip() for p in re.split(r"\s{2,}", line.strip()) if p.strip()]
        if len(parts) == 4 and re.fullmatch(r"\d{5}(-\d{4})?", parts[3]):
            name, addr, city, z = parts
            sites.append({"name": name, "address": titlefix(addr), "city": city, "zip": z[:5],
                          "materials": ["electronics"],
                          "notes": "Oregon E-Cycles: free recycling of computers, monitors, TVs, printers, keyboards and mice"})
    return {"valid_as_of": m.group(1) if m else None, "sites": sites}


if __name__ == "__main__":
    res = parse(sys.argv[1])
    json.dump(res, open(sys.argv[2], "w"), indent=1)
    print("valid as of", res["valid_as_of"], "sites", len(res["sites"]))
