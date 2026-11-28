/**
 * Where the board draws forest (`rfd/0003/BOARD_PIECES.adoc`, decision).
 *
 * The board classes a hex from the mean colour of the imagery under it, but
 * the tile build paints vegetated land light green: measured forest sits near
 * lightness 0.56, above the 0.45 the board's dark-green rule wants, so that
 * rule found forest nowhere. Inside the land cover's extent the tile build
 * writes the land cover itself (`forest.png`, beside the tiles) and it
 * decides; elsewhere a recalibrated colour rule does.
 *
 * Both rules change only the terrain class, never the relief, and only
 * between grassland, plains and forest on flat ground and hills: water,
 * desert, tundra, snow and every mountain-relief hex keep the class the colour
 * gave them. Like every terrain class, forest describes today's land, never
 * the land in a turn's year.
 */

/** The terrain classes the rules move between (2 grassland, 3 plains, 4 forest), and mountain relief (`board.ts`). */
const GRASSLAND = 2
const FOREST = 4
const MOUNTAINS = 2

/** A hex the raster covers by less known land than this falls back to colour: a coast, the extent's edge. */
export const MIN_KNOWN_LAND = 0.3
/** A hex whose known land is at least this share trees is forest. */
export const MIN_TREE_COVER = 0.5

/** The tile build's forest raster as `tileset.json` describes it, with its decoded RGBA pixels. */
export type LandCover = {
  readonly west: number
  readonly north: number
  /** Degrees a pixel, in both directions. */
  readonly degrees: number
  readonly width: number
  readonly height: number
  /** Row 0 north. Red: tree cover as a share of known land. Green: known land as a share of the pixel. */
  readonly pixels: Uint8ClampedArray
}

/** A hex's land cover: its known land, and the share of that land under trees. */
export type HexCover = { readonly land: number; readonly trees: number }

/**
 * The land cover inside a hex's inscribed circle, or null where the raster
 * does not know the hex well enough to decide: outside its extent, or less
 * than `MIN_KNOWN_LAND` known land, counting any of the hex beyond the raster
 * as unknown. Tree cover is weighted by each pixel's known land, so a
 * half-sea pixel counts half.
 *
 * `radius` is the circle's radius in degrees of latitude and `k` the grid's
 * longitude scale (`HEX_K`): the hex is `radius / k` degrees wide in longitude.
 */
export function hexCover(
  cover: LandCover,
  lon: number,
  lat: number,
  radius: number,
  k: number,
): HexCover | null {
  const { west, north, degrees, width, height, pixels } = cover
  if (lon < west || lon >= west + width * degrees || lat > north || lat <= north - height * degrees)
    return null
  // The whole circle, beyond the raster too: a hex at the extent's edge is
  // judged on all of its area, and the part outside counts as unknown land.
  const j0 = Math.floor((north - lat - radius) / degrees)
  const j1 = Math.floor((north - lat + radius) / degrees)
  const i0 = Math.floor((lon - radius / k - west) / degrees)
  const i1 = Math.floor((lon + radius / k - west) / degrees)
  let n = 0
  let land = 0
  let trees = 0
  for (let j = j0; j <= j1; j++) {
    const y = north - (j + 0.5) * degrees
    for (let i = i0; i <= i1; i++) {
      const x = west + (i + 0.5) * degrees
      if (Math.hypot((x - lon) * k, y - lat) > radius) continue
      n++
      if (i < 0 || i >= width || j < 0 || j >= height) continue
      const p = (j * width + i) * 4
      const known = pixels[p + 1] / 255
      land += known
      trees += (known * pixels[p]) / 255
    }
  }
  if (land === 0 || land / n < MIN_KNOWN_LAND) return null
  return { land: land / n, trees: trees / land }
}

/**
 * A hex's terrain class with forest decided: `biome` and `relief` are the
 * colour's classes, `colour` the hex's mean linear colour, and `cover` its
 * land cover where the raster knows it.
 */
export function forestClass(
  biome: number,
  relief: number,
  colour: readonly [number, number, number],
  cover: HexCover | null,
): number {
  if (biome < GRASSLAND || biome > FOREST || relief === MOUNTAINS) return biome
  // Where the land cover knows the hex it decides both ways, and colour is not
  // read; it only undoes a forest call, never turns plains into grassland.
  if (cover !== null) {
    if (cover.trees >= MIN_TREE_COVER) return FOREST
    return biome === FOREST ? GRASSLAND : biome
  }
  const [r, g, b] = colour.map((v) => Math.max(0, v) ** (1 / 2.2))
  const lightness = 0.3 * r + 0.59 * g + 0.11 * b
  return g >= r * 1.32 && lightness < 0.6 ? FOREST : biome
}
