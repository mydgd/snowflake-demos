/** Stylised Turkey outline and an equirectangular projection for the hospital constellation map. */
export const MAP_W = 760;
export const MAP_H = 330;
const LON0 = 25.5, LON1 = 45.2, LAT0 = 35.6, LAT1 = 42.3;

export function project(lon: number, lat: number): [number, number] {
  return [((lon - LON0) / (LON1 - LON0)) * MAP_W, ((LAT1 - lat) / (LAT1 - LAT0)) * MAP_H];
}

const OUTLINE: [number, number][] = [
  [26.0, 40.6], [26.6, 41.3], [28.0, 42.0], [29.1, 41.2], [31.4, 41.2], [33.3, 42.0], [35.2, 42.0], [36.9, 41.3], [38.3, 40.9],
  [40.1, 40.9], [41.6, 41.5], [43.5, 41.1], [43.6, 40.1], [44.8, 39.7], [44.2, 37.2], [42.3, 37.2], [40.7, 37.1], [38.8, 36.7],
  [36.7, 36.8], [36.2, 36.0], [35.6, 36.6], [34.0, 36.3], [32.5, 36.1], [30.6, 36.6], [29.2, 36.3], [27.6, 36.7], [27.4, 37.4],
  [26.3, 38.2], [26.7, 39.0], [26.1, 39.5], [26.0, 40.6],
];

export const TURKEY_PATH = OUTLINE.map(([lon, lat], i) => {
  const [x, y] = project(lon, lat);
  return `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`;
}).join(' ') + ' Z';
