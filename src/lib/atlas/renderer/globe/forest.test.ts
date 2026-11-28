import { describe, expect, it } from "vitest"
import { forestClass, hexCover, type LandCover } from "./forest"

const GRASSLAND = 2
const PLAINS = 3
const FOREST = 4
const DESERT = 5
const SNOW = 7
const [FLAT, HILLS, MOUNTAINS] = [0, 1, 2]

/** A mean linear colour from sRGB, as the board averages its samples. */
const linear = (r: number, g: number, b: number) =>
  [r ** 2.2, g ** 2.2, b ** 2.2] as [number, number, number]

/** The imagery's forest: light green the old rule (lightness below 0.45) called grassland. */
const LIGHT_FOREST = linear(0.38, 0.56, 0.3)
/** Open grassland: green, but not green enough over red. */
const MEADOW = linear(0.5, 0.6, 0.35)

describe("forestClass, by colour", () => {
  it("finds the imagery's light-green forest that the old rule called grassland", () => {
    expect(forestClass(GRASSLAND, FLAT, LIGHT_FOREST, null)).toBe(FOREST)
    expect(forestClass(GRASSLAND, HILLS, LIGHT_FOREST, null)).toBe(FOREST)
  })

  it("leaves open grassland and plains as they are", () => {
    expect(forestClass(GRASSLAND, FLAT, MEADOW, null)).toBe(GRASSLAND)
    expect(forestClass(PLAINS, FLAT, linear(0.6, 0.58, 0.4), null)).toBe(PLAINS)
  })

  it("needs green at least 1.32 times red, and lightness below 0.60", () => {
    expect(forestClass(GRASSLAND, FLAT, linear(0.4, 0.53, 0.3), null)).toBe(FOREST)
    expect(forestClass(GRASSLAND, FLAT, linear(0.4, 0.525, 0.3), null)).toBe(GRASSLAND)
    // Green enough over red, but too light: lightness 0.62.
    expect(forestClass(GRASSLAND, FLAT, linear(0.47, 0.7, 0.6), null)).toBe(GRASSLAND)
  })

  it("keeps forest the old rule already found", () => {
    expect(forestClass(FOREST, FLAT, MEADOW, null)).toBe(FOREST)
  })

  it("adds no forest on mountains, and leaves other classes alone", () => {
    expect(forestClass(GRASSLAND, MOUNTAINS, LIGHT_FOREST, null)).toBe(GRASSLAND)
    expect(forestClass(DESERT, FLAT, LIGHT_FOREST, null)).toBe(DESERT)
    expect(forestClass(SNOW, FLAT, LIGHT_FOREST, null)).toBe(SNOW)
  })
})

describe("forestClass, by land cover", () => {
  const wooded = { land: 0.9, trees: 0.7 }
  const open = { land: 0.9, trees: 0.2 }

  it("decides forest where the land cover knows the ground, whatever the colour", () => {
    expect(forestClass(GRASSLAND, FLAT, MEADOW, wooded)).toBe(FOREST)
    expect(forestClass(PLAINS, HILLS, MEADOW, wooded)).toBe(FOREST)
    expect(forestClass(GRASSLAND, FLAT, LIGHT_FOREST, open)).toBe(GRASSLAND)
    expect(forestClass(GRASSLAND, FLAT, MEADOW, { land: 0.9, trees: 0.5 })).toBe(FOREST)
    expect(forestClass(GRASSLAND, FLAT, LIGHT_FOREST, { land: 0.9, trees: 0.49 })).toBe(GRASSLAND)
  })

  it("undoes a forest call but never turns plains into grassland", () => {
    expect(forestClass(FOREST, FLAT, LIGHT_FOREST, open)).toBe(GRASSLAND)
    expect(forestClass(PLAINS, FLAT, MEADOW, open)).toBe(PLAINS)
  })

  it("changes neither mountains nor other classes", () => {
    expect(forestClass(GRASSLAND, MOUNTAINS, MEADOW, wooded)).toBe(GRASSLAND)
    expect(forestClass(FOREST, MOUNTAINS, MEADOW, open)).toBe(FOREST)
    expect(forestClass(DESERT, FLAT, MEADOW, wooded)).toBe(DESERT)
  })
})

describe("hexCover", () => {
  const K = Math.cos((35 * Math.PI) / 180)
  const RADIUS = 0.5 * 0.8660254

  /** A 2° by 2° raster at 0.05°, west 100° E, north 40° N, from tree share and known land per pixel centre. */
  function raster(at: (lon: number, lat: number) => [trees: number, land: number]): LandCover {
    const [width, height, degrees] = [40, 40, 0.05]
    const pixels = new Uint8ClampedArray(width * height * 4)
    for (let j = 0; j < height; j++) {
      for (let i = 0; i < width; i++) {
        const [trees, land] = at(100 + (i + 0.5) * degrees, 40 - (j + 0.5) * degrees)
        pixels.set([trees * 255, land * 255, 0, 255], (j * width + i) * 4)
      }
    }
    return { west: 100, north: 40, degrees, width, height, pixels }
  }

  it("averages the tree share inside the hex", () => {
    const cover = raster((lon) => [lon < 101 ? 1 : 0, 1])
    expect(hexCover(cover, 100.4, 39, RADIUS, K)?.trees).toBe(1)
    expect(hexCover(cover, 101, 39, RADIUS, K)?.trees).toBeCloseTo(0.5, 1)
    expect(hexCover(cover, 101.6, 39, RADIUS, K)?.trees).toBe(0)
  })

  it("weights the tree share by known land, so sea pixels do not count", () => {
    // North of 39° is sea whose tree share is meaningless; south is open land.
    const cover = raster((_, lat) => (lat > 39 ? [1, 0] : [0, 1]))
    const hex = hexCover(cover, 101, 39, RADIUS, K)
    expect(hex?.trees).toBe(0)
    expect(hex?.land).toBeCloseTo(0.5, 1)
  })

  it("does not decide a hex with less than 30% known land, or outside the raster", () => {
    const coast = raster((_, lat) => (lat < 38.75 ? [1, 1] : [1, 0]))
    expect(hexCover(coast, 101, 39, RADIUS, K)).toBeNull()
    const land = raster(() => [1, 1])
    expect(hexCover(land, 99.5, 39, RADIUS, K)).toBeNull()
    expect(hexCover(land, 101, 40.5, RADIUS, K)).toBeNull()
  })

  it("counts the part of a hex beyond the raster as unknown land", () => {
    // Wooded land at 40% known: decided where the hex lies inside the raster,
    // not where most of it lies beyond the western or northern edge.
    const cover = raster(() => [1, 0.4])
    expect(hexCover(cover, 101, 39, RADIUS, K)?.land).toBeCloseTo(0.4, 2)
    expect(hexCover(cover, 100.025, 39, RADIUS, K)).toBeNull()
    expect(hexCover(cover, 101, 39.95, RADIUS, K)).toBeNull()
    expect(hexCover(cover, 100.2, 39.8, RADIUS, K)).toBeNull()
    // Fully known land keeps enough of an edge hex to decide it.
    const known = raster(() => [1, 1])
    expect(hexCover(known, 100.025, 39, RADIUS, K)?.land).toBeGreaterThan(0.3)
  })

  it("reads the hex as wider in longitude than in latitude", () => {
    // Trees only between 0.45° and 0.52° east and west of the centre: inside
    // the hex once longitude is scaled by K, outside its latitude radius.
    const cover = raster((lon) => [
      Math.abs(lon - 101) > 0.45 && Math.abs(lon - 101) < 0.52 ? 1 : 0,
      1,
    ])
    expect(hexCover(cover, 101, 39, RADIUS, K)?.trees).toBeGreaterThan(0)
  })
})
