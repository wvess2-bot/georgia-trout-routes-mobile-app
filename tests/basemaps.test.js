import { describe, it, expect } from 'vitest';
import { BASEMAPS, TILE_HOSTS } from '../src/basemaps.js';

describe('basemaps', () => {
  it('offers topo, satellite and lidar, in that order', () => {
    expect(Object.keys(BASEMAPS)).toEqual(['topo', 'satellite', 'lidar']);
    expect(Object.values(BASEMAPS).map((b) => b.label)).toEqual(['Topo', 'Satellite', 'Lidar']);
  });

  it('builds ordinary tile addresses for topo and satellite', () => {
    expect(BASEMAPS.topo.url({ z: 15, x: 8762, y: 13012 })).toBe('https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/15/13012/8762');
    expect(BASEMAPS.satellite.url({ z: 6, x: 17, y: 25 })).toBe('https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/6/25/17');
  });

  it('asks the USGS elevation service for a lidar hillshade of exactly one tile', () => {
    // This address was fetched on 2027-01-01 and returned a 256-pixel hillshade of Helen.
    expect(BASEMAPS.lidar.url({ z: 15, x: 8762, y: 13012 })).toBe('https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage?bbox=-9321648.47,4122707.56,-9320425.48,4123930.55&bboxSR=3857&imageSR=3857&size=256,256&format=jpg&renderingRule=%7B%22rasterFunction%22%3A%22Hillshade%20Gray%22%7D&f=image');
  });

  it('lists the hosts whose tiles can be saved for offline use', () => {
    expect(TILE_HOSTS).toEqual(['basemap.nationalmap.gov']);
  });
});
