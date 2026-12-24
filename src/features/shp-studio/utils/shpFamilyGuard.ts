import { fsListDirectory } from "../../../services/tauri/commands";
import { useMixStore } from "../../../stores/useMixStore";

/** Parameters used to locate unmodified `.shp` animation family siblings for an active sprite. */
export interface FindUnmodifiedShpFamilySiblingsParams {
  name: string;
  path: string | null;
  mixId?: number;
  modifiedShpNames: string[];
}

/** Trailing underscore animation suffixes commonly used by Tiberian Sun building sprites. */
const UNDERSCORE_ANIMATION_SUFFIX_PATTERN = /_[a-z0-9]{1,4}$/i;

/** Trailing `mk` buildup animation suffix used by Tiberian Sun structures (e.g. `gapowrmk.shp`). */
const BUILDUP_SUFFIX_PATTERN = /mk$/i;

/** Extracts the file basename from a Windows or POSIX path. */
function extractFileBasename(filePathOrName: string): string {
  const lastSeparatorIndex = Math.max(
    filePathOrName.lastIndexOf("\\"),
    filePathOrName.lastIndexOf("/"),
  );
  if (lastSeparatorIndex < 0) return filePathOrName.trim();
  return filePathOrName.slice(lastSeparatorIndex + 1).trim();
}

/** Extracts the parent directory path from a full Windows or POSIX file path. */
function extractParentDirectory(filePath: string): string | null {
  const normalized = filePath.trim();
  const lastSeparatorIndex = Math.max(normalized.lastIndexOf("\\"), normalized.lastIndexOf("/"));
  if (lastSeparatorIndex <= 0) return null;

  const parent = normalized.slice(0, lastSeparatorIndex);
  if (/^[a-zA-Z]:$/.test(parent)) return `${parent}${normalized[lastSeparatorIndex]}`;
  return parent;
}

/** Extracts the lowercase filename stem without its trailing `.shp` extension. */
function extractShpStem(filename: string): string {
  const basename = extractFileBasename(filename).toLowerCase();
  if (basename.endsWith(".shp")) return basename.slice(0, -4);
  return basename;
}

/**
 * Extracts the base family name of a Tiberian Sun `.shp` sprite without the `.shp` extension
 * or common animation/buildup suffixes (e.g. `building_a.shp`, `building_x.shp`, `gapowrmk.shp`).
 */
export function extractShpFamilyBaseName(filename: string): string {
  const stem = extractShpStem(filename);
  if (stem.length === 0) return "";

  const underscoreMatch = UNDERSCORE_ANIMATION_SUFFIX_PATTERN.exec(stem);
  if (underscoreMatch !== null) {
    const prefix = stem.slice(0, underscoreMatch.index);
    if (prefix.length >= 2) return prefix;
  }

  if (BUILDUP_SUFFIX_PATTERN.test(stem) && stem.length >= 5) return stem.slice(0, -2);

  return stem;
}

/**
 * Checks whether two `.shp` filenames belong to the same Tiberian Sun animation family
 * (e.g. `building.shp` <-> `building_a.shp`, `building_b.shp`, `building_x.shp`, `buildingmk.shp`).
 */
function isShpFamilySibling(
  currentStem: string,
  currentBase: string,
  candidateFilename: string,
): boolean {
  const candidateStem = extractShpStem(candidateFilename);
  if (candidateStem.length === 0) return false;

  const candidateBase = extractShpFamilyBaseName(candidateFilename);
  if (candidateBase === currentBase) return true;
  if (candidateStem === currentBase) return true;
  if (candidateStem.startsWith(`${currentBase}_`)) return true;
  if (currentStem.startsWith(`${candidateStem}_`)) return true;
  if (candidateBase.length >= 3 && currentBase.startsWith(`${candidateBase}_`)) return true;
  if (currentBase.length >= 3 && candidateBase.startsWith(`${currentBase}_`)) return true;

  return false;
}

/** Collects candidate `.shp` filenames from the same MIX archive or parent filesystem directory. */
async function collectContextShpNames(
  mixId: number | undefined,
  path: string | null,
): Promise<string[]> {
  if (mixId !== undefined) {
    const archive = useMixStore.getState().archives[mixId];
    if (!archive) return [];

    const names: string[] = [];
    for (const entry of archive.entries) {
      if (entry.kind === "shp" && entry.name !== null) names.push(entry.name);
    }
    return names;
  }

  if (path !== null && path.trim().length > 0) {
    const parentDirectory = extractParentDirectory(path);
    if (parentDirectory === null) return [];

    try {
      const listing = await fsListDirectory(parentDirectory);
      return listing.entries
        .filter((entry) => !entry.isDir && entry.kind === "shp")
        .map((entry) => entry.name);
    } catch {
      return [];
    }
  }

  return [];
}

/**
 * Finds unmodified `.shp` animation family siblings in the same MIX archive or disk directory.
 * Returns the sorted list of sibling filenames only when siblings exist and none of them appear
 * in `modifiedShpNames` (meaning only a single file from the animation set was edited).
 */
export async function findUnmodifiedShpFamilySiblings(
  params: FindUnmodifiedShpFamilySiblingsParams,
): Promise<string[]> {
  const currentBasename = extractFileBasename(params.name);
  const currentNormalized = currentBasename.toLowerCase();
  const currentStem = extractShpStem(currentBasename);
  const familyBase = extractShpFamilyBaseName(currentBasename);

  if (familyBase.length === 0) return [];

  const candidateNames = await collectContextShpNames(params.mixId, params.path);
  if (candidateNames.length === 0) return [];

  const seenNormalized = new Set<string>();
  const familySiblings: string[] = [];

  for (const candidateName of candidateNames) {
    const candidateBasename = extractFileBasename(candidateName);
    const candidateNormalized = candidateBasename.toLowerCase();

    if (candidateNormalized === currentNormalized || seenNormalized.has(candidateNormalized)) {
      continue;
    }

    if (isShpFamilySibling(currentStem, familyBase, candidateBasename)) {
      seenNormalized.add(candidateNormalized);
      familySiblings.push(candidateBasename);
    }
  }

  if (familySiblings.length === 0) return [];

  const modifiedNameSet = new Set(
    params.modifiedShpNames.map((modifiedName) => extractFileBasename(modifiedName).toLowerCase()),
  );

  const hasAnyModifiedSibling = familySiblings.some((siblingName) =>
    modifiedNameSet.has(siblingName.toLowerCase()),
  );
  if (hasAnyModifiedSibling) return [];

  return familySiblings.sort((first, second) =>
    first.localeCompare(second, undefined, { sensitivity: "base" }),
  );
}
