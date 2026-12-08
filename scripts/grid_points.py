"""Print lat/lng search points covering Oregon for the BottleDrop finder."""
def frange(a, b, step):
    x = a
    while x <= b + 1e-9:
        yield round(x, 3)
        x += step

pts = set()
for lat in frange(42.0, 46.2, 0.5):
    for lng in frange(-124.5, -116.5, 0.5):
        pts.add((lat, lng))
for lat in frange(43.9, 45.8, 0.15):  # Willamette Valley / Portland metro
    for lng in frange(-123.4, -122.3, 0.15):
        pts.add((lat, lng))
for lat, lng in sorted(pts):
    print(lat, lng)
