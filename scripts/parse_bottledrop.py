"""Parse BottleDrop's embedded location data (bottledrop.com/locations)."""
import json, re, sys, collections

def load(path):
    h = open(path, encoding="utf8").read()
    i = h.index("var psAtmMapPhpVariables = ") + len("var psAtmMapPhpVariables = ")
    outer, _ = json.JSONDecoder().raw_decode(h[i:])
    inner = outer["initialLoadData"]
    j = inner.index("var locationData = ") + len("var locationData = ")
    data, _ = json.JSONDecoder().raw_decode(inner[j:])
    return data

def load_any(h):
    """Accept either the full locations page or an ajax-apiToggle.php response."""
    if "var psAtmMapPhpVariables = " in h:
        i = h.index("var psAtmMapPhpVariables = ") + len("var psAtmMapPhpVariables = ")
        outer, _ = json.JSONDecoder().raw_decode(h[i:])
        h = outer["initialLoadData"]
    j = h.index("var locationData = ") + len("var locationData = ")
    data, _ = json.JSONDecoder().raw_decode(h[j:])
    return data


def services(d):
    return sorted(set(re.findall(r"icon_([a-zA-Z_]+)\.svg", d.get("properties", ""))))

if __name__ == "__main__":
    data = load(sys.argv[1])
    print(len(data), "locations; max distance", max(float(d.get("distance") or 0) for d in data))
    print(collections.Counter(s for d in data for s in services(d)))
    print(collections.Counter(d["address"]["state"] for d in data))
    for d in data[:3]: print(d["name"], d["address"], d["hours"], services(d))
