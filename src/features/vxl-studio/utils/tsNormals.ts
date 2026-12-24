import type { HvaMatrix3x4, RgbTuple } from '../../../types/ipc';

/** Interactive 3D voxel editing tools available in the Voxel Studio viewport. */
export type VoxelTool = 'add' | 'remove' | 'paint' | 'eyedropper';

/** Single voxel cell decoded from the 5-byte binary IPC buffer `[x, y, z, color, normal]`. */
export interface VoxelCellData {
  x: number;
  y: number;
  z: number;
  color: number;
  normal: number;
}

export type { HvaMatrix3x4 };

/**
 * Official 36-normal lookup table for Tiberian Sun voxels (`normal_type = 2`).
 * Each entry is a unit normal vector `[nx, ny, nz]` in Westwood VXL Z-up coordinates.
 */
export const TS_NORMALS: readonly (readonly [number, number, number])[] = [
  [-0.296198, -0.17101, 0.939693],
  [0.296198, -0.17101, 0.939693],
  [0.0, 0.34202, 0.939693],
  [-0.5, -0.5, 0.707107],
  [0.0, -0.707107, 0.707107],
  [0.5, -0.5, 0.707107],
  [0.707107, 0.0, 0.707107],
  [0.5, 0.5, 0.707107],
  [0.0, 0.707107, 0.707107],
  [-0.5, 0.5, 0.707107],
  [-0.707107, 0.0, 0.707107],
  [-0.789149, -0.455615, 0.413176],
  [-0.312594, -0.858845, 0.413176],
  [0.312594, -0.858845, 0.413176],
  [0.789149, -0.455615, 0.413176],
  [0.910684, 0.0, 0.413176],
  [0.789149, 0.455615, 0.413176],
  [0.312594, 0.858845, 0.413176],
  [-0.312594, 0.858845, 0.413176],
  [-0.789149, 0.455615, 0.413176],
  [-0.910684, 0.0, 0.413176],
  [-0.866025, -0.5, 0.0],
  [-0.5, -0.866025, 0.0],
  [0.0, -1.0, 0.0],
  [0.5, -0.866025, 0.0],
  [0.866025, -0.5, 0.0],
  [1.0, 0.0, 0.0],
  [0.866025, 0.5, 0.0],
  [0.5, 0.866025, 0.0],
  [0.0, 1.0, 0.0],
  [-0.5, 0.866025, 0.0],
  [-0.866025, 0.5, 0.0],
  [-1.0, 0.0, 0.0],
  [0.0, 0.0, 1.0],
  [0.0, 0.0, -1.0],
  [0.0, 0.0, 0.0],
] as const;

/** Normalized Tiberian Sun isometric sun light direction in VXL Z-up space. */
const TS_SUN_DIRECTION: readonly [number, number, number] = [-0.45, -0.55, 0.703562];

/**
 * Computes the directional lighting multiplier for a Tiberian Sun normal index (`0..35`).
 * Blends ambient base light with directional diffuse shading so voxels keep crisp readability.
 */
export function computeTsNormalLighting(normalIndex: number): number {
  const vector = TS_NORMALS[normalIndex % TS_NORMALS.length] ?? TS_NORMALS[33];
  const dot =
    vector[0] * TS_SUN_DIRECTION[0] +
    vector[1] * TS_SUN_DIRECTION[1] +
    vector[2] * TS_SUN_DIRECTION[2];

  /** Keeps shaded faces visible while accentuating sunlit top/left bevels like the TS renderer. */
  const ambient = 0.62;
  const diffuse = Math.max(0, dot) * 0.48 + Math.min(0, dot) * 0.14;
  return Math.max(0.45, Math.min(1.18, ambient + diffuse));
}

/**
 * Decodes the binary IPC payload from `vxl_get_section_voxels` into structured voxel cells.
 * Each voxel is encoded as 5 consecutive bytes `[x, y, z, color, normal]`.
 */
export function decodeVoxelBuffer(bytes: Uint8Array): VoxelCellData[] {
  const count = Math.floor(bytes.byteLength / 5);
  const cells = new Array<VoxelCellData>(count);

  for (let index = 0; index < count; index += 1) {
    const offset = index * 5;
    cells[index] = {
      x: bytes[offset],
      y: bytes[offset + 1],
      z: bytes[offset + 2],
      color: bytes[offset + 3],
      normal: bytes[offset + 4],
    };
  }

  return cells;
}

/** Packs integer voxel coordinates `(x, y, z)` into a deterministic 24-bit lookup key. */
export function voxelKey(x: number, y: number, z: number): number {
  return (x & 0xff) | ((y & 0xff) << 8) | ((z & 0xff) << 16);
}

/**
 * Computes the effective 8-bit RGB color for a palette index, applying Tiberian Sun
 * house remap luminance ramping across indices `16..31` when `remapRgb` is active.
 */
export function resolveVoxelRgb(
  colorIndex: number,
  paletteColors: readonly RgbTuple[],
  remapRgb: readonly [number, number, number] | null,
): RgbTuple {
  if (remapRgb !== null && colorIndex >= 16 && colorIndex <= 31) {
    const rampFactor = (31 - colorIndex + 1) / 16;
    return [
      Math.min(255, Math.round(remapRgb[0] * rampFactor)),
      Math.min(255, Math.round(remapRgb[1] * rampFactor)),
      Math.min(255, Math.round(remapRgb[2] * rampFactor)),
    ];
  }

  return paletteColors[colorIndex] ?? [160, 160, 160];
}

/** Converts an 8-bit RGB triplet into an uppercase `#RRGGBB` hex string. */
export function rgbToHex(rgb: readonly [number, number, number]): string {
  const redHex = rgb[0].toString(16).padStart(2, '0');
  const greenHex = rgb[1].toString(16).padStart(2, '0');
  const blueHex = rgb[2].toString(16).padStart(2, '0');
  return `#${redHex}${greenHex}${blueHex}`.toUpperCase();
}

/**
 * Expands a target voxel coordinate `(x, y, z)` with optional X and/or Y symmetry mirrors
 * inside section bounds `[0..cx-1] x [0..cy-1] x [0..cz-1]`, deduplicating overlapping cells.
 */
export function expandSymmetryCoordinates(
  x: number,
  y: number,
  z: number,
  cx: number,
  cy: number,
  cz: number,
  symmetryX: boolean,
  symmetryY: boolean,
): Array<[number, number, number]> {
  if (x < 0 || y < 0 || z < 0 || x >= cx || y >= cy || z >= cz) return [];

  const candidates: Array<[number, number, number]> = [[x, y, z]];
  const mirroredX = cx - 1 - x;
  const mirroredY = cy - 1 - y;

  if (symmetryX && mirroredX >= 0 && mirroredX < cx) candidates.push([mirroredX, y, z]);
  if (symmetryY && mirroredY >= 0 && mirroredY < cy) candidates.push([x, mirroredY, z]);
  if (symmetryX && symmetryY && mirroredX >= 0 && mirroredX < cx && mirroredY >= 0 && mirroredY < cy)
    candidates.push([mirroredX, mirroredY, z]);

  const seen = new Set<number>();
  const unique: Array<[number, number, number]> = [];
  for (const [coordX, coordY, coordZ] of candidates) {
    const key = voxelKey(coordX, coordY, coordZ);
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push([coordX, coordY, coordZ]);
  }

  return unique;
}
