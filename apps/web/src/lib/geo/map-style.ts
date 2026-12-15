import type { StyleSpecification } from "maplibre-gl";
import {
  buildWorldGraticuleGeoJson,
  WORLD_ATLAS_GAZETTEER,
} from "./world-atlas-data";

export const atlasMajorCities = new Set([
  "gz-sanfrancisco",
  "gz-newyork",
  "gz-saopaulo",
  "gz-london",
  "gz-cairo",
  "gz-dubai",
  "gz-bengaluru",
  "gz-beijing",
  "gz-tokyo",
  "gz-singapore",
  "gz-sydney",
]);

export const streetZoom = 5;
export const mapMaxZoom = 19;
export const mapMinZoom = -1.2;
export const mapWorldBounds: [[number, number], [number, number]] = [
  [-179, -65],
  [179, 79],
];

export function buildEmbeddedMapStyle(dark: boolean): StyleSpecification {
  const waterColor = dark ? "#0c2943" : "#c8e2f6";
  const landFill = dark ? "#213e52" : "#f5f8f6";
  const landStroke = dark ? "#456683" : "#9eb6c5";
  const gridColor = dark ? "rgba(138,174,210,0.13)" : "rgba(78,133,188,0.2)";

  return {
    version: 8,
    sources: {
      landmass: {
        type: "geojson",
        data: "/atlas/countries.geojson",
        tolerance: 0.35,
        promoteId: "code",
      },
      paths: {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      },
      lakes: { type: "geojson", data: "/atlas/lakes.geojson" },
      streets: {
        type: "raster",
        tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
        tileSize: 256,
        maxzoom: 19,
        attribution:
          '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      },
      graticule: { type: "geojson", data: buildWorldGraticuleGeoJson() },
      hubs: {
        type: "geojson",
        data: {
          type: "FeatureCollection",
          features: WORLD_ATLAS_GAZETTEER.map((place) => ({
            type: "Feature",
            properties: { major: atlasMajorCities.has(place.id) },
            geometry: {
              type: "Point",
              coordinates: [place.longitude, place.latitude],
            },
          })),
        },
      },
    },
    layers: [
      {
        id: "ocean-bg",
        type: "background",
        paint: { "background-color": waterColor },
      },
      {
        id: "landmass-fill",
        type: "fill",
        source: "landmass",
        paint: {
          "fill-color": [
            "case",
            ["boolean", ["feature-state", "hovered"], false],
            dark ? "#2f5776" : "#dcecff",
            landFill,
          ],
          "fill-color-transition": { duration: 110 },
        },
      },
      {
        id: "landmass-outline",
        type: "line",
        source: "landmass",
        paint: {
          "line-color": landStroke,
          "line-width": ["interpolate", ["linear"], ["zoom"], 0, 0.6, 5, 1.1],
        },
      },
      {
        id: "region-fill",
        source: "landmass",
        type: "fill",
        filter: ["==", ["get", "code"], "__"],
        paint: {
          "fill-color": dark ? "#1b94f8" : "#3693f7",
          "fill-opacity": [
            "case",
            ["boolean", ["feature-state", "hovered"], false],
            0.64,
            0.46,
          ],
        },
      },
      {
        id: "region-line",
        source: "landmass",
        type: "line",
        filter: ["==", ["get", "code"], "__"],
        paint: {
          "line-width": 1.7,
          "line-color": dark ? "#85d2ff" : "#0765cc",
        },
      },
      {
        id: "lakes-fill",
        type: "fill",
        source: "lakes",
        minzoom: 1.2,
        paint: { "fill-color": waterColor },
      },
      {
        id: "graticule-lines",
        type: "line",
        source: "graticule",
        maxzoom: streetZoom,
        paint: {
          "line-color": [
            "match",
            ["get", "kind"],
            "equator",
            dark ? "#507d88" : "#83aeba",
            gridColor,
          ],
          "line-width": ["match", ["get", "kind"], "equator", 0.9, 0.55],
        },
      },
      {
        id: "osm-streets",
        type: "raster",
        source: "streets",
        minzoom: streetZoom,
        paint: {
          "raster-brightness-max": dark ? 0.57 : 1,
          "raster-saturation": dark ? -0.65 : -0.12,
          "raster-fade-duration": 130,
        },
      },
      {
        id: "distance-paths",
        type: "line",
        source: "paths",
        paint: {
          "line-color": dark ? "#6fc7ff" : "#0666d8",
          "line-width": 2.2,
          "line-dasharray": [3, 2],
          "line-opacity": 0.92,
        },
      },
      {
        id: "hub-points",
        type: "circle",
        source: "hubs",
        maxzoom: streetZoom,
        paint: {
          "circle-radius": ["case", ["get", "major"], 3.3, 1.8],
          "circle-color": dark ? "#91d0ff" : "#155eac",
          "circle-stroke-width": 0.8,
          "circle-stroke-color": dark ? "#132b36" : "#f3fbfd",
        },
      },
    ],
  };
}
