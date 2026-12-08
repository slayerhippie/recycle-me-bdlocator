# Location data schema

Each site in `data/processed/locations.json` (and the review spreadsheet) has:

| Field | Type | Notes |
|---|---|---|
| id | string | Stable id, e.g. `bd-portland-001` or `osm-node-123` |
| name | string | |
| address, city, zip | string | Oregon only |
| lat, lng | number | WGS84 |
| phone, website, email | string | Optional |
| hours | string | As published |
| deposit_services | list | Bottle bill services, see below |
| materials | list | Accepted materials, see below |
| sources | list | Which source(s) the record came from |
| last_verified | date | Date the source was last downloaded |

## deposit_services (bottle bill)

- `full_service_redemption_center` – BottleDrop Redemption Center (staff, machines, hand count)
- `bottledrop_plus` – BottleDrop Plus (higher payout)
- `hand_count` – staff hand count available
- `self_serve_machine` – reverse vending machines
- `green_bag_drop` – Green/Blue Bag drop door (Express-style)
- `retail_return` – retailer accepting returns per OLCC rules
- `retail_exempt` – retailer exempt from accepting returns (listed for completeness)

## materials

`beverage_containers`, `electronics`, `batteries`, `paint`, `plastics`, `paper_cardboard`, `glass`, `metals_scrap`, `household_hazardous_waste`, `motor_oil`, `fluorescent_lights`, `tires`, `yard_debris`, `textiles`, `appliances`, `styrofoam`, `general_recycling`
