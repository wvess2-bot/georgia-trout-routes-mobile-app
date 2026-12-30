# Georgia Trout Map

A personal-use phone app for trout fishing in Georgia. One map with:

- Georgia DNR designated trout streams, with special-regulation and delayed-harvest water marked
- Public land: Chattahoochee National Forest, WMAs, state parks and other DNR lands
- Live USGS stream gauges: flow, gauge height, water temperature, 7-day trend, and whether flow is below, near or above normal for the date
- Access points: boat ramps, accessible fishing sites, WMA parking, Forest Service trailheads and campgrounds
- Forest roads and trails in the Chattahoochee-Oconee National Forest, from the US Forest Service
- Angler notes for 55 well-known streams, compiled from public web sources with links
- Stocking: streams Georgia DNR stocked recently, highlighted on the map and listed newest first
- Search by name across streams, access points, public land, gauges and your pins
- Your GPS position, your own pins, and areas saved for use without signal

Everything comes from public feeds. Nothing is sent anywhere; pins and saved areas stay on the phone.
Boundaries and regulations are a guide only. Private land ownership is not shown.

## Put it on an iPhone

The app is a static site. Host this folder on any https address (GitHub Pages works), open the
address in Safari, then Share → Add to Home Screen. GPS and offline saving need https.

## Work on it

```
npm install
npm test            # logic tests
npm run typecheck
npm run serve       # preview at http://localhost:8080/
npm run e2e         # whole app in a browser at iPhone size (needs the preview server running)
npm run snapshot    # refresh data/ from Georgia DNR and USGS
```

There is no build step. `data/` is a snapshot of the statewide layers so they work offline;
rerun the snapshot a few times a year, or when DNR changes regulations. When you change any file
the app ships, bump `APP_CACHE` in `sw.js` so phones pick up the new version.

- `docs/spec.md`: what the app does and why
- `docs/research/data-sources.md`: the public feeds and what was verified
- `GLOSSARY.md`: the words the code uses
