import type { RgbTuple, TmpInfoDto, TmpTileMetaDto } from "../../../types/ipc";

/** 2D integer or floating-point coordinate in TMP canvas space. */
export interface TmpPoint2D {
  x: number;
  y: number;
}

/** Sub-tile projected into rendered composite pixel coordinates for overlay drawing and hit-testing. */
export interface TmpProjectedTile {
  tile: TmpTileMetaDto;
  /** Left edge of the isometric diamond bounding box in rendered image pixels. */
  left: number;
  /** Top edge of the isometric diamond bounding box in rendered image pixels. */
  top: number;
  /** Horizontal center of the isometric diamond in rendered image pixels. */
  centerX: number;
  /** Vertical center of the isometric diamond in rendered image pixels. */
  centerY: number;
  width: number;
  height: number;
}

/** Tiberian Sun terrain type labels indexed by the signed byte stored in `TmpTileMetaDto.terrainType`. */
const TERRAIN_TYPE_LABELS: Readonly<Record<number, string>> = {
  0: "Limpo (Clear)",
  1: "Gelo (Ice)",
  2: "Túnel (Tunnel)",
  3: "Ferrovia (Railroad)",
  4: "Estrada (Road)",
  5: "Água (Water)",
  6: "Rocha (Rock)",
  7: "Muro (Wall)",
  8: "Tiberium",
  9: "Ervas (Weeds)",
  10: "Água Rasa",
  11: "Lama / Areia",
  12: "Pavimento",
  13: "Penhasco (Cliff)",
  14: "Água Profunda",
  15: "Ponte",
};

/** Tiberian Sun isometric ramp orientation labels indexed by `TmpTileMetaDto.rampType`. */
const RAMP_TYPE_LABELS: Readonly<Record<number, string>> = {
  0: "Plana (0)",
  1: "Rampa NW",
  2: "Rampa NE",
  3: "Rampa SE",
  4: "Rampa SW",
  5: "Canto N",
  6: "Canto E",
  7: "Canto S",
  8: "Canto W",
  9: "Interna NW",
  10: "Interna NE",
  11: "Interna SE",
  12: "Interna SW",
  13: "Sela NW-SE",
  14: "Sela NE-SW",
  15: "Elevada",
  16: "Transição N",
  17: "Transição E",
  18: "Transição S",
  19: "Transição W",
};

/** Formats an 8-bit RGB triplet into an uppercase `#RRGGBB` hexadecimal color string. */
export function rgbToHex([red, green, blue]: RgbTuple): string {
  const toChannelHex = (value: number): string =>
    Math.max(0, Math.min(255, Math.round(value)))
      .toString(16)
      .padStart(2, "0")
      .toUpperCase();
  return `#${toChannelHex(red)}${toChannelHex(green)}${toChannelHex(blue)}`;
}

/** Formats an 8-bit RGB triplet into a CSS `rgb(r, g, b)` string. */
export function rgbToCss([red, green, blue]: RgbTuple): string {
  return `rgb(${red}, ${green}, ${blue})`;
}

/** Returns a human-readable pt-BR label for a Tiberian Sun TMP terrain type code. */
export function getTerrainTypeLabel(terrainType: number): string {
  return TERRAIN_TYPE_LABELS[terrainType] ?? `Tipo ${terrainType}`;
}

/** Returns a human-readable pt-BR label for a Tiberian Sun TMP isometric ramp code. */
export function getRampTypeLabel(rampType: number): string {
  return RAMP_TYPE_LABELS[rampType] ?? `Rampa ${rampType}`;
}

/**
 * Projects each valid TMP sub-tile into the rendered composite image coordinate space.
 * Accounts for isometric elevation (`-height * tileHeight / 2`) and upward vertical expansion
 * introduced when `ExtraData` graphics extend above the base isometric diamonds.
 */
export function projectTmpTiles(
  tmpInfo: TmpInfoDto,
  renderWidth: number,
  renderHeight: number,
): TmpProjectedTile[] {
  if (tmpInfo.tiles.length === 0) return [];

  const tileWidth = tmpInfo.tileWidth > 0 ? tmpInfo.tileWidth : 48;
  const tileHeight = tmpInfo.tileHeight > 0 ? tmpInfo.tileHeight : 24;
  const elevationStep = tileHeight / 2;

  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (const tile of tmpInfo.tiles) {
    const elevatedY = tile.y - tile.height * elevationStep;
    if (tile.x < minX) minX = tile.x;
    if (tile.x + tileWidth > maxX) maxX = tile.x + tileWidth;
    if (elevatedY < minY) minY = elevatedY;
    if (elevatedY + tileHeight > maxY) maxY = elevatedY + tileHeight;
  }

  const isoSpanX = maxX - minX;
  const isoSpanY = maxY - minY;
  const extraOffsetX = renderWidth > isoSpanX ? Math.floor((renderWidth - isoSpanX) / 2) : 0;
  const extraOffsetY = renderHeight > isoSpanY ? renderHeight - isoSpanY : 0;

  return tmpInfo.tiles.map((tile) => {
    const elevatedY = tile.y - tile.height * elevationStep;
    const left = tile.x - minX + extraOffsetX;
    const top = elevatedY - minY + extraOffsetY;

    return {
      tile,
      left,
      top,
      centerX: left + tileWidth / 2,
      centerY: top + tileHeight / 2,
      width: tileWidth,
      height: tileHeight,
    };
  });
}

/**
 * Resolves the topmost isometric sub-tile containing the given rendered pixel coordinates.
 * Tests exact diamond containment (`|dx|/(w/2) + |dy|/(h/2) <= 1`) from front to back.
 */
export function hitTestTmpTile(
  projectedTiles: readonly TmpProjectedTile[],
  pixelX: number,
  pixelY: number,
): TmpTileMetaDto | null {
  for (let index = projectedTiles.length - 1; index >= 0; index -= 1) {
    const projected = projectedTiles[index];
    const halfWidth = projected.width / 2;
    const halfHeight = projected.height / 2;
    if (halfWidth <= 0 || halfHeight <= 0) continue;

    const normalizedDistance =
      Math.abs(pixelX - projected.centerX) / halfWidth +
      Math.abs(pixelY - projected.centerY) / halfHeight;
    if (normalizedDistance <= 1) return projected.tile;
  }

  return null;
}
