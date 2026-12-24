# Georgia trout app: public data sources

Researched 2026-12-24 (UTC). Scope: public feeds a browser-only PWA (Leaflet/MapLibre) can call for trout fishing in Georgia.

## How to read this file

Each feed carries one of three verification levels:

- **LIVE**: I called the endpoint from the research sandbox and read the response (schema, a sample query, or response headers).
- **CATALOG**: the URL comes from the ArcGIS Online item catalog (`www.arcgis.com/sharing/rest`), which I queried directly. The item is listed as public, but the service host itself was blocked by the sandbox network, so layer schemas and CORS were not checked.
- **SEARCH**: the URL appeared in web search results pointing at the publisher's own REST directory or docs. I could not open the page myself.

The sandbox blocked most hosts (`services6.arcgis.com`, `apps.fs.usda.gov`, `hydro.nationalmap.gov`, `api.waterdata.usgs.gov`, `georgiawildlife.com`, `onxmaps.com`, `troutroutes.com`, OSM hosts). A block there says nothing about whether the service is up.

CORS: ArcGIS Online hosted services (`services*.arcgis.com`) send `Access-Control-Allow-Origin: *`; I confirmed this on `services.arcgis.com`. Self-hosted ArcGIS Servers (USFS, USGS hydro) usually allow CORS too, but each is marked "unverified" below unless I saw the header.

Things to do first once on an unrestricted network:

1. Open `…/Trout_Fishing/FeatureServer/layers?f=json` and `…/Recently_Stocked_Streams/FeatureServer/0?f=json` on `services6.arcgis.com` and record the full field lists and value domains.
2. Confirm CORS on `apps.fs.usda.gov` and `hydro.nationalmap.gov` with a browser `fetch`.
3. Request a USGS API key and move stream-flow calls to `api.waterdata.usgs.gov` (the legacy endpoint shuts down 2027-02-22).

---

## 1. Georgia designated trout streams

### 1a. GA DNR WRD "Trout_Fishing" feature service (the layer behind the official interactive map)

- **Publisher:** Georgia DNR Wildlife Resources Division (ArcGIS Online org `9QlSLDqa0P1cHLhu`, portal `gadnrwrd.maps.arcgis.com`).
- **Endpoint:** `https://services6.arcgis.com/9QlSLDqa0P1cHLhu/arcgis/rest/services/Trout_Fishing/FeatureServer`
- **Format:** ArcGIS FeatureServer (query as JSON/GeoJSON). No API key; item access is `public`.
- **Verification:** CATALOG. Layer list and field names below come from the official "Trout Map" web map definition (item `3e5d05a698a947a6aa76a1b1266edca0`), which I read directly. Field types and value domains are not verified.
- **CORS:** expected `*` (ArcGIS Online hosted); unverified for this host.
- **Licence:** none stated on the items. Item text says boundaries "are not exact and are meant only for reference".

| Layer | Name in web map | Fields seen in the web map popup config |
|---|---|---|
| 0 | ADA Access | `Id`, `Type`, `Directions`, `Location` |
| 1 | Trout Stream | `Name`, `Basin`, `Label`, `Hvy_stock` (Heavily Stocked), `Delay_har` (Delayed Harvest), `Spec_Reg` and `Regs` (Special Regulations), `d_FCode` |
| 2 | Non-Trout Stream | `Id`, `Name`, `Basin` |
| 3 | Special Regulations | not configured in popup; unknown |
| 4 | Waterbodies | `GNIS_Name`, `Regs`, `Acres`, `URL` |
| 5 | Heavily Stocked | unknown |
| 6 | DNR Lands | `Type` (values rendered: `State Park`, `Wildlife Management Area`, `Other`), `MANAGING_A`, `NAME`, `Link` |
| 7 | National Forest | `MANAGING_A`, `NAME`, `Link` |
| 8 | Counties | unknown |

Notes:

- Streams are derived from EPA NHDPlus V2 and simplified, so they will not line up exactly with NHD/3DHP lines (stated in the item description).
- The trout stream layer has **no primary/secondary class field** in the popup config. Primary/secondary is an EPD water-quality designation (see 1c) and may not be in this layer at all. Check the full schema.

Sources: item `7e9c45d9721e47bc9a8edc0b8cfb83b6` at `https://www.arcgis.com/sharing/rest/content/items/7e9c45d9721e47bc9a8edc0b8cfb83b6?f=json`; web map data at `https://www.arcgis.com/sharing/rest/content/items/3e5d05a698a947a6aa76a1b1266edca0/data?f=json`.

### 1b. "Georgia Trout Streams Public Download All Layers"

- **Endpoint:** `https://services6.arcgis.com/9QlSLDqa0P1cHLhu/arcgis/rest/services/Georgia_Trout_Streams_Public_Download_All_Layers/FeatureServer`
- **Publisher / format / key:** same org; FeatureServer; no key. Item modified 2025-06-05, newer than `Trout_Fishing` (2019), so this may be the better-maintained copy.
- **Verification:** CATALOG. Layers per the item summary: ADA Access, Trout Streams, Non-Trout Streams, Special Regulation Streams, Heavily Stocked Streams. Layer ids and fields not verified.
- **Terms in the item description:** "a public copy of those used to create the Trout Streams of Georgia interactive map"; data can be accessed without an account, but downloading needs an ArcGIS Online account. "Heavily stocked" means streams "on public property that receive the most stocked fish and are more easily accessible".
- Source: `https://www.arcgis.com/sharing/rest/content/items/c019227530f545f1ad74d71ab3ff9144?f=json`

### 1c. Official interactive map (for reference, not a feed)

- `https://gadnrwrd.maps.arcgis.com/apps/webappviewer/index.html?id=af50967627004b178ccd7264124fe5fd` ("Trout Streams of Georgia", Web AppBuilder app). CATALOG.

### 1d. EPD primary/secondary designation

- **No GIS feed found.** EPD publishes a PDF, "Trout Stream Designations by County" (compiled March 2014): `https://epd.georgia.gov/document/document/trout-stream-designations-county-compiled-mar-2014/download`. SEARCH; whether it is still current is unverified.
- Definitions (Rule 391-3-6-.03(15), from search summaries of the EPD document): **primary** trout waters support a self-sustaining population of rainbow, brown or brook trout; **secondary** trout waters have no evidence of natural reproduction but can support trout year-round. Primary waters allow no temperature increase; secondary allow up to 2°F.
- To show primary/secondary on the map, the PDF would need to be hand-converted to a lookup table. That is a build-time job, not a live feed.

### 1e. Regulation facts (not a feed; hard-code and date-stamp them)

Gathered from search summaries of eRegulations (`https://www.eregulations.com/georgia/fishing/trout-fishing`), GA DNR pages and NPS. I could not open the pages, so treat every item as "needs checking against the current regulations":

- All designated trout waters are open year-round (the closed season ended in 2015).
- A trout licence is needed, in addition to a fishing licence, to fish for or keep trout.
- General daily limit: eight trout.
- Fishing is allowed 24 hours a day on trout streams, with some listed exceptions I could not read.
- **Delayed harvest:** five streams; 1 November to 14 May; catch-and-release, artificial lures with a single hook only. General rules apply 15 May to 31 October. Only one section was confirmed by name: Chattahoochee River from Sope Creek to US 41 (Cobb Parkway). **The other four were not confirmed** — read them from the `Delay_har` field or rule 391-4-3-.14 (`https://rules.sos.ga.gov/GAC/391-4-3`).
- A 2023 DNR proposal would have moved the season to 15 October – 14 April and added Waters Creek and Raccoon Creek. Later DNR releases still give 1 November – 14 May; adoption is unverified.
- **Artificial lures only (list from one search summary):** Chattahoochee River, Coleman River, Conasauga River (1 November to the last Saturday in March), Hoods Creek, Jones Creek, Mountaintown Creek, Noontootla Creek, Stanley Creek, Walnut Creek. Sections are not given; check before use.
- Dukes Creek (Smithgall Woods) is open year-round by reservation only.

---

## 2. Trout stocking

### 2a. "Recently Stocked Streams" feature service (best feed)

- **Publisher:** GA DNR WRD.
- **Endpoint:** `https://services6.arcgis.com/9QlSLDqa0P1cHLhu/arcgis/rest/services/Recently_Stocked_Streams/FeatureServer/0`
- **Format:** ArcGIS FeatureServer, no key. CATALOG.
- **Key field:** `LastStock` (date). The official web map filters it with `LastStock BETWEEN CURRENT_TIMESTAMP - 7 AND CURRENT_TIMESTAMP` ("Streams Stocked in Last Week") and a second 8–14 day filter. Other fields unverified.
- **How it updates:** item description says a Python script updates the "Last Date Stocked" column as hatchery staff log stockings in a Survey123 form. Added March 2021.
- **Caveat:** the item's own metadata was last modified 2021-03-17; that does not tell us whether the data is still being refreshed. Check `editingInfo.lastEditDate` on the layer during stocking season.
- Source: `https://www.arcgis.com/sharing/rest/content/items/2cf0fd97ff01494ca2a25fd8a755cfa4?f=json`

### 2b. Weekly Trout Stocking Report (PDF)

- `https://georgiawildlife.com/sites/default/files/wrd/pdf/trout/Weekly%20Stocking%20Report.pdf` — columns are county, date, waterbody. SEARCH. Several similarly named PDFs exist on DNR domains (`Weekly_Stocking_Report.pdf`, `_0`, `_1`, `_rev`), so the filename is not stable; follow the link from `https://georgiawildlife.com/fishing/trout`.
- PDF only, and `georgiawildlife.com` CORS is unverified. Not practical to parse in a browser; link out to it.
- Stocking runs roughly March through October, with the regular season ending at Labor Day.

### 2c. Stocking frequency list (PDF)

- `https://georgiawildlife.com/sites/default/files/wrd/pdf/trout/2026%20Trout%20Stocking%20Frequencies%20050726.pdf` — waterbodies grouped by how often they are stocked. SEARCH. The year is in the filename, so the URL changes annually.

### 2d. Email bulletins

- GA DNR sends "Trout Fishing: Weekly Stocking Report" emails through GovDelivery (`content.govdelivery.com/accounts/GADNR/...`). No API found.

### 2e. Related

- Hatchery locations: `https://services6.arcgis.com/9QlSLDqa0P1cHLhu/arcgis/rest/services/Hatchery_Points/FeatureServer` (CATALOG).
- A public dashboard "Stocking Frequency in Georgia Streams (copy)" exists (item `b48fde3a5c2741608ab4648e3df182e7`), owned by a non-DNR account; its data source was not inspected.

---

## 3. Public land

### 3a. PAD-US 4.1 Fee Managers (best single statewide public-land layer)

- **Publisher:** USGS Gap Analysis Project.
- **Endpoint:** `https://services.arcgis.com/v01gqwM5QqNysAAi/arcgis/rest/services/Fee_Managers_PADUS/FeatureServer/0`
- **Format:** FeatureServer; JSON, GeoJSON, PBF; max 2000 records per request. No key.
- **Verification:** LIVE. Layer name `PADUS4_1FeeManagers`; `State_Nm='GA'` returns 4,274 features. CORS `Access-Control-Allow-Origin: *` confirmed.
- **Key fields:** `Unit_Nm`, `Loc_Nm`, `Mang_Type`, `Mang_Name` (e.g. `USFS`, `SDNR`, `NPS`, `USACE`, `FWS`, `CITY`, `CNTY`), `Own_Name`, `Des_Tp` (e.g. `SP` state park, `SCA` state conservation area, `NWR`), `Pub_Access`, `GAP_Sts`, `GIS_Acres`, `State_Nm`.
- **Licence/citation:** "U.S. Geological Survey (USGS) Gap Analysis Project (GAP), 2025, Protected Areas Database of the United States (PAD-US) 4.1: U.S. Geological Survey data release, https://doi.org/10.5066/P96WBCHS". US government work.
- Sibling services in the same org (LIVE listing): `Manager_Name_PADUS`, `Manager_Type_PADUS`, `PADUS_Public_Access`, `Federal_Fee_Managers_Authoritative_PADUS`, `Proclamation_and_Other_Planning_Boundaries_PADUS`.
- USGS overview page: `https://www.usgs.gov/core-science-systems/science-analytics-and-synthesis/gap/science/pad-us-web-services` (SEARCH).

### 3b. Chattahoochee-Oconee National Forest (USFS EDW)

- **Publisher:** USDA Forest Service Enterprise Data Warehouse.
- **Endpoint:** `https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_ForestSystemBoundaries_01/MapServer` — layer `1` is "Forest Administrative Boundaries" per the USFS ArcGIS Online item `09e4c1162a4d4af3a84163cbc76108c4`.
- **Format:** ArcGIS MapServer (supports `query` and `export`). No key. CATALOG + SEARCH. CORS unverified. Field names (and the exact forest name value to filter on) unverified.
- **Caution:** an administrative or proclaimed boundary includes private inholdings. For "can I stand here", use actual ownership: PAD-US (3a) or the EDW surface-ownership service. I did not confirm the surface-ownership service name; look in `https://apps.fs.usda.gov/arcx/rest/services/EDW`.
- Also seen: `EDW_ProclaimedForestBoundaries_01/MapServer` and `EDW_PADUS_01/MapServer` in the same folder (SEARCH).
- USFS disclaimer on these services: data "may not be used to determine title, ownership, legal descriptions or boundaries".

### 3c. GA DNR lands (WMAs, PFAs, state parks)

All on `https://services6.arcgis.com/9QlSLDqa0P1cHLhu/arcgis/rest/services/…`, FeatureServer, no key, CATALOG (public items; schemas unverified; no licence stated).

| Service | What it is (from item text) | Item modified |
|---|---|---|
| `WRD_WMA_Public/FeatureServer` | "View of master geodatabase of WMA boundaries and related features for use in publicly available webmaps/apps." Boundaries are approximate, not legal. | 2026-08-25 |
| `GADNR_Managed_Lands/FeatureServer` | "Georgia DNR Managed Lands version 18b" | 2022-10-27 |
| `State_Parks_Boundary/FeatureServer` | State Parks and Historic Sites boundaries, received July 2021; approximate | 2025-03-31 |
| `Georgia_Conservation_Lands_23_proof_v2/FeatureServer` | "Conserved lands across Georgia", updated annually; credit GA DNR WRD | 2026-03-19 |
| `PFA_Ponds/FeatureServer` | Public Fishing Area ponds (no description) | 2018-12-21 |
| `WMA_point/FeatureServer`, `WMA_centroid/FeatureServer` | WMA point locations | 2023 / 2024 |
| `Trout_Fishing/FeatureServer/6` | DNR Lands as drawn on the trout map (`Type`, `NAME`, `Link`) | 2019 |

Correction to the brief: `services1.arcgis.com/aT1T0pU1ZdpuDk1t` is **not** Georgia DNR. Its service list (LIVE) is student coursework from a North Carolina university. The GA DNR WRD org id is `9QlSLDqa0P1cHLhu` on `services6.arcgis.com`.

### 3d. National Park Service units

- **Endpoint:** `https://services1.arcgis.com/fBc8EJBxQRMcHlei/arcgis/rest/services/NPS_Land_Resources_Division_Boundary_and_Tract_Data_Service/FeatureServer` — layers `0` centroids, `1` tracts, `2` boundary.
- **Publisher:** NPS Land Resources Division. FeatureServer, no key. LIVE.
- **Key fields (layer 2):** `UNIT_CODE`, `UNIT_NAME`, `UNIT_TYPE`, `STATE`. `STATE='GA'` returned nine units including Chattahoochee River National Recreation Area (`CHAT`), which holds the Chattahoochee tailwater trout fishery.
- CORS: expected `*` (ArcGIS Online hosted); not separately checked.

### 3e. Esri Living Atlas copies (fallbacks)

On `https://services.arcgis.com/P3ePLMYs2RVChkJx/arcgis/rest/services/` (LIVE listing): `USA_Federal_Lands`, `USA_Forest_Service_Lands`, `USA_Parks`, `USA_Detailed_Parks`. These are Esri-owned items; Esri's terms of use apply and were not reviewed. Prefer the agency sources above.

---

## 4. Access

### 4a. USFS roads and trails (EDW)

- Roads: `https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_RoadBasic_01/MapServer` — layer `0` National Forest System Roads, layer `1` roads closed to motorized uses (USFS items `10342a0126564b0fb468b8dcb1b94b3a`, `b365db10bd29460dbd5ab152aa2116c0`).
- Trails: `https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_TrailNFSPublish_01/MapServer/0` (USFS item `0969eb1cbb2f4a1d861ee58fff587cc2`).
- Format: MapServer with query; no key; road and trail data "kept current by daily updates". CATALOG + SEARCH. Fields and CORS unverified.

### 4b. Trailheads and recreation sites (USFS)

- `https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_RecreationOpportunities_01/MapServer/0` — symbolised by `MARKERTYPE`, which includes a "Trailhead" value; max 1000 records. CATALOG + SEARCH.
- `https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_InfraRecreationSites_01/MapServer/0` — "Recreation Sites INFRA", includes a `TRAILHEAD` class. SEARCH.

### 4c. GA DNR boat ramps and water access

- `https://services6.arcgis.com/9QlSLDqa0P1cHLhu/arcgis/rest/services/WRD_Water_Access_Points/FeatureServer` — "Water access points including boat ramps, marinas and fishing locations for large and small water bodies." Modified 2024-06-17. CATALOG.
- `https://services6.arcgis.com/9QlSLDqa0P1cHLhu/arcgis/rest/services/WRD_F41_Boat_Ramps_Not_Editable/FeatureServer` — "Georgia DNR WRD F41 Boat Ramps". CATALOG.
- `https://services6.arcgis.com/9QlSLDqa0P1cHLhu/arcgis/rest/services/Georgia_Water_Trails/FeatureServer` — CATALOG, not inspected.
- ADA fishing access: `Trout_Fishing/FeatureServer/0` (see 1a).

### 4d. Bridges and road crossings

- **National Bridge Inventory (USDOT BTS, NTAD):** `https://services.arcgis.com/xOi1kZaI0eWDREZv/arcgis/rest/services/NTAD_National_Bridge_Inventory/FeatureServer/0`
- FeatureServer points; JSON/GeoJSON/PBF; max 2000; no key. LIVE: `STATE_CODE_001='13'` returns 15,090 Georgia bridges.
- **Key fields:** `STRUCTURE_NUMBER_008`, `FEATURES_DESC_006A` (feature crossed, e.g. a creek name, 24 characters), `FACILITY_CARRIED_007` (road), `LOCATION_009`, `COUNTY_CODE_003`, `LAT_016`, `LONG_017`.
- **Licence:** "a work of the United States government … not protected by any U.S. copyrights … available for unrestricted public use" (service copyright text).
- Limits: NBI only covers public-road bridges over about 20 ft; small culvert crossings are missing. A bridge is not a legal access point by itself. Georgia stream-access law at bridges was not researched.
- A fuller set of crossings can be computed at build time by intersecting trout stream lines with a road layer (USFS roads, or OpenStreetMap data under ODbL).

---

## 5. Real-time stream flow

### 5a. Legacy: USGS WaterServices Instantaneous Values (works today, retiring)

- **Endpoint:** `https://waterservices.usgs.gov/nwis/iv/`
- Example: `https://waterservices.usgs.gov/nwis/iv/?format=json&stateCd=ga&parameterCd=00060,00065,00010&siteStatus=active`
- Per site: `https://waterservices.usgs.gov/nwis/iv/?format=json&sites=02330450&parameterCd=00060,00065,00010`
- **Format:** WaterML-JSON. No key. **CORS:** `Access-Control-Allow-Origin: *` (LIVE).
- **LIVE check:** site 02330450 (Chattahoochee River at Helen) returned discharge 337 ft³/s, gage height 1.65 ft, water temperature 10.5 °C, timestamped 2026-12-24 14:00 EST, with lat/lon in `sourceInfo.geoLocation`.
- **Gotcha:** `siteStatus=active` still returned temperature series whose last value was from 2020–2023 (e.g. Chestatee near Dahlonega, Etowah at Canton). Always check each value's `dateTime` and hide stale readings. Georgia had 123 "active" temperature series, of which a number are stale.
- **Retirement:** search summaries of USGS posts give **22 February 2027** as the date all `waterservices.usgs.gov` requests start redirecting to a blog post, with deliberate degradation from November 2026 and planned outages in January 2027 ("NWISWeb Decommission Campaign 3"). Sources: `https://waterdata.usgs.gov/blog/api-waterservices-decom`, `https://waterdata.usgs.gov/blog/wdfn-waterservices-degradation/`, `https://waterdata.usgs.gov/blog/api-updates-2026/` (SEARCH; I could not open them). One bulletin mentions 16 February 2027, which appears to refer to `/uv` web pages, not the API.
- **Do not build on this endpoint.** It has about two months left.

### 5b. Current: USGS Water Data APIs (OGC API – Features)

- **Base:** `https://api.waterdata.usgs.gov/ogcapi/v0/` — a `v1` exists; one USGS post says most clients only need to change `v0` to `v1` in the path. Which version is current, and whether `v0` has a sunset date, is unverified. Read `https://api.waterdata.usgs.gov/docs/ogcapi/migration` first.
- **Latest value per series:** `https://api.waterdata.usgs.gov/ogcapi/v0/collections/latest-continuous/items`
  - Example shape from USGS's own client docs: `…/latest-continuous/items?f=json&monitoring_location_id=USGS-02330450&parameter_code=00060&limit=50000` (site id swapped in by me; the pattern is from the docs).
  - Queryables: `monitoring_location_id` (form `USGS-02330450`), `parameter_code`, `time`, `value`, `unit_of_measure`, `approval_status`, `qualifier`, `time_series_id`, `statistic_id`. Multiple ids/codes can be comma-separated.
- **History:** `…/collections/continuous/items` (max three years per request; `time=P7D` style periods work).
- **Site metadata:** a `monitoring-locations` collection exists (name seen in search summaries; its filter parameters, e.g. for state, are unverified).
- **Format:** GeoJSON/JSON. SEARCH (host blocked from sandbox). **CORS: unverified.**
- **API key:** issued through api.data.gov; sign up at `https://api.waterdata.usgs.gov/signup`; send as `X-Api-Key` header or `api_key` query parameter (docs: `https://api.waterdata.usgs.gov/docs/ogcapi/keys/`). Works without a key at a lower limit. A key reportedly lifts the limit to about 1,000 requests/hour; the exact keyless limit is unverified.
- **Design consequence:** a key shipped in a browser PWA is visible to anyone who opens the app. For a personal app that is tolerable, but keep request counts low: one `latest-continuous` call for a comma-separated list of the Georgia trout gauges, cached for 15 minutes.

### 5c. Related

- GA DNR has `Temperature_Stations` and `Cubic_Feet_per_Second` services in its org (CATALOG, not inspected, 2019 and 2023).

---

## 6. Stream geometry

| Feed | Endpoint | Status |
|---|---|---|
| GA DNR trout stream lines (simplified NHDPlus V2) | `…/Trout_Fishing/FeatureServer/1` (see 1a) | CATALOG. Use this as the primary trout line layer. |
| USGS 3DHP | `https://hydro.nationalmap.gov/arcgis/rest/services/3DHP_all/MapServer` — Flowline is layer `50` | SEARCH. CORS unverified. 3DHP is the successor to NHD. |
| USGS NHDPlus HR | `https://hydro.nationalmap.gov/arcgis/rest/services/NHDPlus_HR/MapServer` — `NetworkNHDFlowline` is layer `3`; JSON/GeoJSON/PBF | SEARCH. CORS unverified. |
| USGS NHD | `https://hydro.nationalmap.gov/arcgis/rest/services/nhd/MapServer` — layer `6` "Flowline - Large Scale", display field `GNIS_NAME` | SEARCH. CORS unverified. |
| Esri-hosted NHDPlus HR copy | `https://services.arcgis.com/P3ePLMYs2RVChkJx/arcgis/rest/services/NHDPlus_High_Resolution_9March2023_view/FeatureServer/0` (Flowlines) | LIVE. Fields include `gnis_name`, `reachcode`, `ftype`, `fcode`, `streamorde`, `lengthkm`, `slope`, `totdasqkm`, `qema` (mean annual flow). Snapshot dated March 2023; Esri terms apply. |
| USGS hydro tile overlay | `https://basemap.nationalmap.gov/arcgis/rest/services/USGSHydroCached/MapServer/tile/{z}/{y}/{x}` | LIVE. Raster tiles, cheapest way to draw all streams. |

Recommendation: draw the DNR trout lines as vectors, put `USGSHydroCached` under them for context, and only query NHDPlus HR per stream when attributes like stream order or gradient are wanted.

---

## 7. Basemaps with no API key

### 7a. USGS National Map (recommended)

- Tile template (ArcGIS cache; note **`{z}/{y}/{x}`** order): `https://basemap.nationalmap.gov/arcgis/rest/services/<Service>/MapServer/tile/{z}/{y}/{x}`
- Services present (LIVE): `USGSTopo`, `USGSImageryOnly`, `USGSHydroCached`, `USGSShadedReliefOnly`. `USGSImageryTopo` returned **404** from this host today, although USGS FAQ text still lists it; do not depend on it without re-checking.
- Web Mercator (3857). Tile responses carry `access-control-allow-origin: *` and `cache-control: max-age=86400` (LIVE). The cache schema lists levels to 23, but real detail usually stops near zoom 16; set `maxNativeZoom: 16` and confirm by eye.
- `exportTilesAllowed: true` on each service (LIVE).
- **Terms:** USGS states National Map services and data are free and in the public domain with no use restrictions, and asks for a credit such as "Map services and data available from U.S. Geological Survey, National Geospatial Program" (`https://www.usgs.gov/faqs/what-are-terms-uselicensing-map-services-and-data-national-map`, SEARCH).
- **Offline caching:** permitted by the licence (public domain). No published rate limit was found; throttle bulk downloads to be polite.
- Coverage is US only; imagery was last refreshed June 2024 per the service text.

### 7b. OpenStreetMap standard tiles

- `https://tile.openstreetmap.org/{z}/{x}/{y}.png`; attribution to OpenStreetMap contributors required.
- Policy: `https://operations.osmfoundation.org/policies/tiles/` (SEARCH). It says bulk downloading is any prefetching of tiles the user is not actively viewing, and "Offline use is not permitted on tile.openstreetmap.org"; "Download … for offline use" features are prohibited. Apps must send a valid Referer/User-Agent.
- **Usable online for a small personal app; must not be used for offline download.** Ordinary browser caching of viewed tiles is fine.

### 7c. OpenTopoMap

- `https://{a|b|c}.tile.opentopomap.org/{z}/{x}/{y}.png`; tiles are CC-BY-SA 3.0; credit OpenStreetMap contributors, SRTM and opentopomap.org (from the OSM wiki page `https://wiki.openstreetmap.org/wiki/OpenTopoMap`, SEARCH).
- The operators ask to be contacted for bigger projects. Their own usage page could not be opened; **offline/bulk terms are unverified, so assume not allowed.** It is a volunteer server with no uptime promise.

### 7d. Summary

| Basemap | Key | Offline caching |
|---|---|---|
| USGS Topo / Imagery / Shaded Relief / Hydro | none | Yes (public domain) |
| OSM standard tiles | none | **No** (policy forbids) |
| OpenTopoMap | none | Unverified; assume no |
| Esri World Topo (used by the DNR map) | Esri terms / key for apps | Not researched |

---

## 8. Private parcel ownership

**No free statewide public parcel service was found for Georgia.**

- Parcels are maintained by each of the 159 county tax assessors. Many counties publish a viewer (often through the qPublic/Schneider platform) or their own ArcGIS service, each with its own schema and terms. qPublic terms and whether its data can be called from an app were not researched; do not assume it can be scraped.
- The Georgia Department of Revenue requires counties to submit GIS parcel data with the annual tax digest, but I found no evidence that the state republishes it. The Georgia Geospatial Information Office page seen in search results does not mention a parcel layer.
- Statewide coverage exists only from commercial aggregators (Regrid, ReportAll, LandRecords.us and similar), which are paid and licensed. That is what onX licenses or builds.
- An ArcGIS Online search turned up only scattered city/county and private-project parcel layers, nothing statewide or authoritative.

Practical options for this app:

1. Skip private parcels and show public land only (PAD-US + DNR + USFS). Anything not shaded is "assume private".
2. Add a handful of north Georgia trout counties one at a time, where a county publishes an open ArcGIS REST parcel service. This needs county-by-county research (not done) and each county's terms.
3. Pay for a commercial parcel API. That conflicts with "public data only".

---

## 9. What we are approximating

From the vendors' own pages as returned by search (their sites were blocked, so details are from search summaries; prices vary between pages and are omitted).

**onX Hunt** (`https://www.onxmaps.com/hunt/app/features`)

- Colour-coded public/private land ownership with landowner names and tax addresses (the headline feature; nationwide private data sits in the top tier).
- Offline maps; satellite, topo and hybrid basemaps, 3D.
- Waypoints, lines, shapes, GPS tracks, sharing.
- Several hundred overlay layers (hunting units, wildfire history, "possible access" lands, recreation sites and trails).

**onX Backcountry**

- Trail discovery and navigation: about 650,000 miles of trails, slope-angle shading, offline maps.

**onX Fish**

- Lake-focused: lake finder filtered by species, size and abundance; 3D lake maps. Covers Minnesota, Wisconsin and Michigan only, so it is not a Georgia product.

**TroutRoutes** (acquired by onX, March 2024; `https://www.onxmaps.com/blog/onx-acquires-troutroutes`)

- 50,000+ trout streams in 48 states, colour-coded by a proprietary quality class (Gold, Class 1–3).
- 280,000+ hand-curated access points: parking, bridges, trailheads, boat ramps.
- Public land boundaries, fishing easements, national forests; private parcel data via onX.
- Live USGS gauges with current and historical flow.
- Regulations and special-regulation sections; offline maps.

What the public feeds can and cannot reproduce for Georgia:

| Feature | Public-data equivalent | Gap |
|---|---|---|
| Trout stream lines with regulation flags | DNR `Trout_Fishing` layers | No quality ranking; primary/secondary only as a PDF |
| Recent stocking | DNR `Recently_Stocked_Streams` | Freshness unverified |
| Public land | PAD-US 4.1, DNR lands, NPS, USFS | Boundaries approximate |
| Private parcels and owner names | none statewide | **Main gap versus onX** |
| Access points | USFS trailheads/rec sites, DNR water access and ADA points, NBI bridges | Not curated; no parking data; small culverts missing |
| Flow and temperature | USGS Water Data API | Needs key for comfortable limits; temperature at few sites |
| Offline basemap | USGS National Map tiles | US topo styling only |

---

## Gaps and open questions

1. **Parcels:** no statewide public feed.
2. **Primary/secondary trout class:** PDF only (EPD, 2014 compilation).
3. **Delayed-harvest stream list and special-regulation sections:** not confirmed from a page I could read; four of five DH streams unnamed here.
4. **Weekly stocking report:** PDF and email only; the feature service is the only machine-readable source and its update status needs checking.
5. **Schemas and CORS unverified** for every `services6.arcgis.com`, `apps.fs.usda.gov` and `hydro.nationalmap.gov` endpoint, and for `api.waterdata.usgs.gov`.
6. **USGS API version** (`v0` vs `v1`), keyless rate limit, and the `monitoring-locations` filter syntax.
7. **USFS surface ownership** service name (to exclude private inholdings inside the forest boundary).
8. **Licences:** GA DNR items state no licence. Fine for personal use; ask DNR before any redistribution.
9. **Georgia stream-access law** (wading through private land, access at bridges) was not researched and matters for how "access points" are labelled.
