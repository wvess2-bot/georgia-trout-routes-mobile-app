# Spec: Georgia Trout Map (v1)

Status: agreed through two grilling rounds on 2026-12-24. Feeds verified live the same day
(see `docs/research/data-sources.md` and "Feeds" below).

## Problem Statement

I trout fish in north Georgia. To plan a trip I have to cross-check several places: the DNR trout
stream map, a public land map, USGS gauge pages and a topo map. On the stream there is usually no
cell signal, so none of them work when I need them. Paid apps (onX, TroutRoutes) solve this but I
want my own, for personal use, built only on public information, and only for Georgia.

## Solution

An installable web app for iPhone (Add to Home Screen) that shows, on one map: Georgia's designated
trout streams with their special regulations, public land, live USGS stream gauges, access points,
my GPS position and my own pins. An area can be saved to the phone before leaving so the map,
streams and land still work without signal.

## User Stories

1. As an angler, I want to open the app from my home screen, so that it feels like an app and not a website.
2. As an angler, I want a topo basemap of Georgia, so that I can read terrain, roads and trails.
3. As an angler, I want to switch to a satellite basemap, so that I can look at canopy and pull-offs.
4. As an angler, I want every designated trout stream drawn on the map, so that I can see where trout water is.
5. As an angler, I want streams with special regulations drawn differently, so that I notice them before I fish.
6. As an angler, I want delayed-harvest water drawn differently again, so that I know catch-and-release dates may apply.
7. As an angler, I want to tap a stream and see its name, basin, trout designation and the regulation text, so that I know the rules for that water.
8. As an angler, I want the stream tap to tell me whether that spot is on public land and which unit, so that I know if I can likely access it.
9. As an angler, I want the stream tap to show the nearest gauge and its current reading, so that I can judge conditions without hunting for a gauge.
10. As an angler, I want public land (National Forest, WMAs and other DNR lands, state parks) shaded, so that I can tell public from private at a glance.
11. As an angler, I want to tap public land and see its name and manager, so that I know whose rules apply.
12. As an angler, I want USGS gauges shown as markers coloured by below / near / above normal, so that I can scan a region quickly.
13. As an angler, I want to tap a gauge and see flow (cfs), gauge height, water temperature where recorded, and when it was measured, so that I trust the reading.
14. As an angler, I want a 7-day trend line for flow, so that I can see whether the river is rising or dropping.
15. As an angler, I want to know whether today's flow is below, near or above normal for this date, so that a raw number means something on water I don't know.
16. As an angler, I want boat ramps, accessible fishing sites and WMA parking shown, so that I can find a way in.
17. As an angler, I want to see my GPS position and follow it, so that I know where I am relative to the stream and the land boundary.
18. As an angler, I want to drop a pin with a type (parking, access point, good water, hazard, other) and a note, so that I remember spots.
19. As an angler, I want my pins dated, so that I know when I recorded them.
20. As an angler, I want to edit and delete pins, so that my map stays accurate.
21. As an angler, I want to back up my pins to a file and restore them, so that I don't lose them if the phone clears storage.
22. As an angler, I want to save the area on my screen under a name, so that it works without signal.
23. As an angler, I want to be told the size before saving and be stopped at a cap, so that a save can't fill my phone.
24. As an angler, I want to list, open and delete saved areas, so that I can manage storage.
25. As an angler, I want streams, land and access points to work offline everywhere in Georgia without saving anything, so that only the basemap depends on a save.
26. As an angler, I want the last gauge reading shown with its age when offline, so that I'm not misled by stale data.
27. As an angler, I want layers I can switch on and off, so that the map isn't cluttered.
28. As an angler, I want a standing note that boundaries and regulations are a guide, with a link to current DNR regulations, so that I don't treat the app as the legal authority.
29. As an angler, I want to see how old the stream and land data is, so that I know when to refresh it.

## Implementation Decisions

- **Shape**: a static site with no server and no build step: plain ES modules, Leaflet vendored into the repo. Hosted on GitHub Pages. A web manifest and service worker make it installable and offline-capable.
- **Snapshot vs live**: statewide layers that change rarely (trout streams, public land, access points, gauge locations) are a **snapshot** committed with the app, produced by a snapshot script that pulls from the feeds. This is what makes them work offline without a save. Gauge readings are **live**, fetched from the phone.
- **Modules** (each a deep module behind a small interface, pure where possible):
  - *Stream details*: turns a DNR trout stream record into what the stream tap shows (name, basin, designation, regulation text, flags), cleaning the feed's blank and "None" values.
  - *Gauges*: turns USGS responses into a gauge reading (flow, height, temperature, time), a trend series, and a flow status (below / near / above normal) from the date's percentiles; finds the nearest gauge to a point.
  - *Public land lookup*: given a point and the land polygons, says which public unit (if any) contains it.
  - *Pins*: create, edit, delete, list, export and import, over an injected key-value store.
  - *Offline areas*: computes the tiles a screen area needs across zoom levels, estimates size, enforces the cap, and tracks saved areas.
  - *Map shell*: the Leaflet wiring and panels; thin, no logic of its own.
- **Flow status rule**: below normal under the 25th percentile for the date, above normal over the 75th, otherwise near normal; "unknown" when USGS has no percentiles for the gauge.
- **Regulation wording**: DNR's Trout_Stream layer only links to the regulations; its Special_Regulations layer repeats the same stretches with DNR's wording. The snapshot merges that wording onto the stream.
- **Gauges near the border**: gauges come from a box around Georgia, so a few sit just inside neighbouring states. They are kept on purpose for border rivers such as the Chattooga and Toccoa.
- **Interrupted saves**: an offline save is only listed once every tile is down; one cut short is removed at next launch.
- **Nearest gauge**: straight-line nearest within 25 km, labelled as nearest by distance, since it may sit on a different stream.
- **Public land sources**: DNR's own DNR Lands and National Forest layers, the ones on its official trout map. DNR Lands already includes the WMAs and state parks in trout country, so the separate statewide State Parks layer is not used.
- **Normals**: USGS cannot return normals for many gauges in one request, so the snapshot packs a full year of normals for gauges north of latitude 33.9 (trout country). Those gauges are coloured on the map straight away; any other gauge gets its normals fetched when tapped.
- **Pins storage**: on the phone only (localStorage). Backup and restore as a JSON file.
- **Offline basemap**: only USGS tiles are saved; they are public domain. OpenStreetMap tiles are not used because their policy forbids offline download.
- **Offline cap**: 60 MB per saved area, estimated before download; zooms from the current level to 16.
- **Feeds** (all verified 2026-12-24, all send CORS `*`, none need a key):
  - Georgia DNR WRD `Trout_Fishing` feature service: Trout_Stream, ADA_Access, DNR_Lands, National_Forest.
  - Georgia DNR `WRD_Water_Access_Points` (boat ramps), `WRD_WMA_Public` (parking).
  - USGS Water Data API (`api.waterdata.usgs.gov`): latest-continuous, continuous, monitoring-locations, statistics observationNormals. The legacy `waterservices.usgs.gov` is not used; USGS is retiring it in February 2027.
  - USGS National Map basemap tiles: USGSTopo, USGSImageryOnly.

## Testing Decisions

- A good test checks behaviour through a module's public interface with expected values from an independent source: a real record captured from the feed, or a worked example. No tests of internals, no mocks of our own modules.
- Tested modules: stream details, gauges, public land lookup, pins, offline areas. Feed fixtures are real responses recorded from the feeds.
- The map shell is checked by running the whole app in a real browser at iPhone size (Playwright) against the live feeds, with screenshots.
- Not covered: real iPhone behaviour (Add to Home Screen, GPS permission, storage eviction). The owner checks that on the phone.

## Out of Scope

- Private parcel ownership. Georgia has no free statewide parcel feed; it is held by 159 county assessors.
- Stocking reports and the recently-stocked layer (a later addition; DNR publishes a live layer for it).
- Hunting features, route planning, turn-by-turn directions, photos on pins, accounts or sync between devices.
- Saving by stream name or watershed.
- Any state other than Georgia.
- Primary vs secondary trout water class: DNR's feed carries no such field.

## Further Notes

- DNR states no licence on its layers and publishes boundaries with accuracy disclaimers; this app is for personal use and says so.
- Regulation text is shown exactly as DNR's feed gives it; the app adds no regulation facts of its own.

## Addition: search and stocking (agreed 2026-12-30)

### User stories

30. As an angler, I want to search by name for a river or creek, so that I can jump to it without hunting on the map.
31. As an angler, I want search to also find access points, public land, gauges and my pins, so that one box finds anything on the map.
32. As an angler, I want results nearest me first, and the main stream ahead of its unnamed tributaries, so that the likely one is on top.
33. As an angler, I want streams DNR stocked in the last 7 and 8 to 14 days highlighted, so that I can see fresh stockings at a glance.
34. As an angler, I want a stocking list, newest first, that jumps to a stream, so that I can plan around stockings.
35. As an angler, I want a stream's details to say when it was last stocked, so that I see it where I am already looking.
36. As an angler, I want the last stocking list kept on the phone, so that it still shows without signal.

### Decisions

- **Stocking source**: DNR's live `Recently_Stocked_Streams` layer (each stocked stretch with its last stocking date), read from the phone and kept in local storage. DNR's weekly report is a PDF a phone app cannot read; the app links to it. The layer is refreshed when older than three hours.
- **Recency**: last 7 days and 8 to 14 days, the same split DNR's own map uses. Older stockings appear in the list only.
- **Stocked stretch vs trout stream**: DNR's stocked stretches have their own names and shapes ("Smith Creek DH"). A tapped stream shows the stocking of a stretch within 150 m of the tap.
- **Search**: names only, every word typed must appear, offline. Same-named stream segments that sit together are one result; a name shared by separate streams gives one result each. At most 12 results per kind.
- **Modules**: *Stocking* (dated stocked stretches, stretch at a point) and *Search* (results by name), both tested through their interfaces with real DNR records.
- **Tool buttons** run across the top so an open panel never covers one.

## Addition: forest roads and trails (2026-12-30)

37. As an angler, I want Forest Service roads on the map, marked passenger-car or high-clearance, so that I know whether I can drive to the water.
38. As an angler, I want Forest Service trails on the map with who they are managed for, so that I can plan the walk in.
39. As an angler, I want to search for a forest road by number or name and a trail by name.

- **Source**: US Forest Service road (`EDW_RoadBasic_01`) and trail (`EDW_TrailNFSPublish_01`) layers, limited to the Chattahoochee-Oconee National Forest, copied into the snapshot and thinned to about 5 m.
- **Shown** from zoom 11 in, under the stream lines, with separate switches for roads and trails.
- **Closed roads** (added 2026-12-30): the Forest Service's "roads closed to motorized uses" layer, drawn grey with their own switch, as walk-in routes. The data does not say which have a physical gate.
- **Not included**: county and state roads, and trails on state land. Seasonal closures are not in the data.
- **Module**: *Routes* (plain-word details of a road or trail record), tested with real Forest Service records.

## Addition: Forest Service sites and marker tap areas (2026-12-30)

- **Forest Service sites**: trailheads, campgrounds, picnic, day-use, boating and fishing sites from the Forest Service recreation-sites layer (`EDW_InfraRecreationSites_01`), shown with the access points (letter F) and searchable. Shooting ranges and trail shelters are left out. There is no published statewide layer of roadside pull-offs for trout streams.
- **Marker tap areas**: gauge and access markers take taps within 20 px of their centre, so a near miss opens the marker and not the stream line under it.

## Addition: gauge basins, coordinates and angler notes (2026-12-30)

- **Gauge for a stream**: the stream card prefers a gauge named for the stream, then the nearest gauge in the same river basin, then the nearest of all, and says which it is. A gauge's basin comes from its USGS hydrologic unit.
- **Coordinates and directions**: every gauge, access point, stocked stretch, road, trail and pin panel shows coordinates with directions links for Google Maps and Apple Maps.
- **Angler notes**: short bullets for 55 well-known trout streams, written for this app from public web pages and fishing reports found by web search, with their sources listed. They are kept in `data/stream-notes.json` (merged by `scripts/merge-notes.mjs`), matched to streams by name and basin. A second pass (same day) opened the pages on allowed sites and corrected the first; each source is marked as read in full or seen as a search summary only. No guidebook text was used.

## Addition: stream filters (2026-12-30)

- A Filter button picks out streams that pass every ticked filter and fades the rest: stocked in the last 7 or 14 days, good conditions now, has angler notes, special regulations, delayed harvest. The panel lists the matching streams nearest first.
- **Good conditions** means the stream's gauge (on it, or nearest in the same basin) reads inside its normal range for the date, and under 68°F where it reports water temperature. Streams without such a gauge never match. Stream cards show the same verdict as a badge.
- **Weekends since stocking**: each stocked stretch shows days and weekends since it was stocked, and a filter picks streams stocked in the last 14 days with no weekend since. It is a rough stand-in for fishing pressure.
- **Little-known creeks**: a filter for 15 small creeks the notes research found little written about, flagged in `scripts/merge-notes.mjs`.
- **Not built**: crowding from Google Maps "popular times". Google offers no way for an app to read it, and collecting it over time would need a server.

## Addition: where to fish today, and weather (2026-12-30)

- **Where to fish today** (Menu, and the top of the Filter panel) ranks streams within 25, 50 or 100 straight-line miles, or anywhere. It favours stocking in the last 14 days with few weekends since, delayed-harvest water in season (1 Nov to 14 May) and flow near normal; it marks down ungauged streams after an inch or more of rain in three days and leaves out water of 68°F or warmer. Streams with nothing going for them are left out. Rules live in `src/today.js`.
- **Weather** on stream cards: rain over the last three full days at the nearest USGS rain gauge within 30 km (one request for all of north Georgia, kept for an hour), and the National Weather Service forecast for the spot (next four periods, kept for an hour per area). Rules live in `src/weather.js`.

## Addition: three map views (2027-01-01)

- A Rules / Conditions / Access switch sits under the tools and opens on Conditions; the choice is remembered.
- **Rules** colours streams by regulation (the original map). **Conditions** colours them by how the stream's gauge reads now (green near normal, amber high or low, red too warm, grey no gauge) over a muted basemap. **Access** draws streams thin, fills public land strongly, always shows forest roads, trails and access points, and hides gauges and stocking.
- Rules live in `src/views.js`.

## Addition: double tap and chart taps (2027-01-01)

- A double tap on the map zooms in one level on the spot tapped and puts away any card the first tap opened. The app handles this itself; the map library's double-click zoom stays for a mouse.
- On a gauge card, tapping a day on the 7-day chart shows that day's average flow (or the latest reading for "now").

## Addition: lidar background and distance filter (2027-01-01)

- **Map background** in Layers offers Topo, Satellite and Lidar. Lidar is a grey hillshade drawn tile by tile by the USGS 3DEP elevation service (`src/basemaps.js`); it needs a connection and is not saved for offline use.
- **Distance** in the Filter panel keeps streams within 25, 50 or 100 straight-line miles of the angler (or the middle of the map), measured when chosen. It is not road distance: that would need a routing service.

## Addition: finding filtered streams (2027-01-01)

- While a filter is on, streams that do not match leave the map and matching streams are drawn heavier.
- The nearest 20 matching streams (one per stream name and basin, `listMatches` in `src/filters.js`) get a numbered pin at their nearest piece; tapping a pin opens the stream.
- The map zooms to fit the pinned streams whenever a filter changes and when the list is closed.
- A bar at the bottom of the map gives the count, opens the numbered list (up to 60 rows, nearest first) and clears the filter.
- Gauge dots are hidden below zoom 11 while a filter is on, so they do not bury the pins.

## Addition: silent gauges (2027-01-01)

- A gauge whose newest reading is more than 14 days older than the last fetch (or that returned no reading) is left off the map; it returns when it posts again. Before any readings have been fetched, every gauge shows. Silent gauges are also left out of search, and a stream's card and conditions use the nearest gauge that is reporting.
