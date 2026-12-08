# Recycle.me BDLocator

A free, installable app (phones and laptops) that helps recycling collection agencies find the nearest Oregon recycling sites by category.

## Goals

- Every BottleDrop / bottle-bill redemption center in Oregon, tagged by service type (full service, express/drop-off, hand count, and others).
- Every facility that accepts recyclable materials, tagged by material (bottles/cans, electronics, batteries, paint, plastics, metals, hazardous waste, etc.).
- Filter by one or more categories; search by typing or voice.
- Results sorted by distance, on a map and in a list.
- Each site: address, phone, website, hours, accepted materials, and one-tap directions.
- Data merged from all available public sources, de-duplicated, refreshed on a schedule.
- $0 budget: free tools and data only, built in house.

## Plan

1. **Build the data.** Collect every source into one clean, de-duplicated Oregon dataset with categories, contact info, and coordinates.
2. **Build the core app.** Map plus list, nearest-first results, category filters, site details, directions.
3. **Add voice search and offline support,** then test on a phone and a laptop.
4. **Automatic data refresh and a "report a problem" flow,** then publish.

## Candidate data sources

- OLCC redemption center list: https://www.oregon.gov/olcc/pages/redemption-centers.aspx
- BottleDrop locations: https://bottledrop.com/
- Oregon E-Cycles collection sites (DEQ): https://www.oregon.gov/deq/ecycles
- DEQ Recycling Modernization Act material lists: https://www.oregon.gov/deq/recycling/pages/material-lists.aspx
- PaintCare drop-off sites
- Call2Recycle (batteries)
- OpenStreetMap (`amenity=recycling`)

Check each source's terms of use before collecting; prefer official downloads over scraping.

## Proposed stack (all free)

- Progressive Web App (one codebase, installable on phone and laptop)
- OpenStreetMap tiles + Leaflet for maps
- Directions via hand-off to Google Maps / Apple Maps links
- Browser Web Speech API for voice search
- GitHub Pages for hosting, GitHub Actions for scheduled data refresh

## Layout

- `data/raw/` – source data as downloaded
- `data/processed/` – merged, cleaned dataset used by the app
- `scripts/` – data collection and cleaning scripts
- `app/` – the web app
- `docs/` – notes and decisions

## Running the app locally

```
cp data/processed/locations.json app/data/locations.json
cd app && python3 -m http.server 8000
```
Then open http://localhost:8000. Try `?q=hand count near Salem` in the URL or say it with the 🎤 button.
