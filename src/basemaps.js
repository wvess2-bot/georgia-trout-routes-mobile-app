// Basemaps: the background maps and how to ask for one tile of each.

/** @typedef {{z: number, x: number, y: number}} Tile */

const HALF_WORLD_M = 20037508.342789244;

/** The edges of a map tile in Web Mercator metres: west, south, east, north. @param {Tile} t */
function tileEdges(t) {
  const size = (2 * HALF_WORLD_M) / 2 ** t.z;
  return [-HALF_WORLD_M + t.x * size, HALF_WORLD_M - (t.y + 1) * size, -HALF_WORLD_M + (t.x + 1) * size, HALF_WORLD_M - t.y * size];
}

const usgsTiles = (/** @type {string} */ service) => (/** @type {Tile} */ t) => `https://basemap.nationalmap.gov/arcgis/rest/services/${service}/MapServer/tile/${t.z}/${t.y}/${t.x}`;

/**
 * Lidar has no ready-made tiles: each one is drawn on request by the USGS 3DEP elevation
 * service as a grey hillshade, so it loads more slowly than the others.
 * @param {Tile} t
 */
const lidarTile = (t) => `https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage?bbox=${tileEdges(t).map((m) => m.toFixed(2)).join(',')}&bboxSR=3857&imageSR=3857&size=256,256&format=jpg&renderingRule=${encodeURIComponent('{"rasterFunction":"Hillshade Gray"}')}&f=image`;

/** @type {Record<'topo'|'satellite'|'lidar', {label: string, url: (t: Tile) => string, maxNativeZoom: number, credit: string}>} */
export const BASEMAPS = {
  topo: { label: 'Topo', url: usgsTiles('USGSTopo'), maxNativeZoom: 16, credit: 'Basemap: USGS The National Map' },
  satellite: { label: 'Satellite', url: usgsTiles('USGSImageryOnly'), maxNativeZoom: 16, credit: 'Imagery: USGS The National Map' },
  lidar: { label: 'Lidar', url: lidarTile, maxNativeZoom: 17, credit: 'Lidar terrain: USGS 3DEP' },
};

/** Hosts whose tiles are kept when an area is saved for offline use; lidar is not saved. */
export const TILE_HOSTS = ['basemap.nationalmap.gov'];
