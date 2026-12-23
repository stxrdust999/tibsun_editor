import type { MixEntryDto, MixEntryKind } from "../../../types/ipc";

/** Filter chip categories supported by the MIX Explorer toolbar. */
export type MixFilterKind = "all" | "shp" | "pal" | "ini" | "mix" | "vxl-hva" | "tmp";

/** Definition of a quick-filter chip displayed below the search input. */
export interface MixFilterChip {
  id: MixFilterKind;
  label: string;
}

/** Ordered list of quick-filter chips for MIX archive entries. */
export const MIX_FILTER_CHIPS: readonly MixFilterChip[] = [
  { id: "all", label: "Todos" },
  { id: "shp", label: "SHP" },
  { id: "pal", label: "PAL" },
  { id: "ini", label: "INI" },
  { id: "mix", label: "MIX" },
  { id: "vxl-hva", label: "VXL/HVA" },
  { id: "tmp", label: "TMP" },
] as const;

/** Formats a raw byte count into a compact human-readable size label. */
export function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/** Normalizes a raw hex ID string to a single uppercase `0x`-prefixed representation. */
export function formatEntryHexId(idHex: string): string {
  const cleanHex = idHex.replace(/^0x/i, "");
  return `0x${cleanHex.toUpperCase()}`;
}

/** Returns the resolved filename of a MIX entry or its `0x`-prefixed hex hash ID when unresolved. */
export function getEntryDisplayName(entry: MixEntryDto): string {
  if (entry.name && entry.name.trim().length > 0) return entry.name;
  return formatEntryHexId(entry.idHex);
}

/** Suggests a safe default filename when extracting a single MIX entry to disk. */
export function getSuggestedExtractFilename(entry: MixEntryDto): string {
  if (entry.name && entry.name.trim().length > 0) return entry.name;
  const cleanHex = entry.idHex.replace(/^0x/i, "").toLowerCase();
  return `${cleanHex}.bin`;
}

/** Checks whether a MIX entry matches the selected type chip and lowercase search query. */
export function matchesEntryFilter(
  entry: MixEntryDto,
  filterKind: MixFilterKind,
  normalizedQuery: string,
): boolean {
  if (!matchesKindFilter(entry.kind, filterKind)) return false;
  if (normalizedQuery.length === 0) return true;

  const entryName = entry.name?.toLowerCase() ?? "";
  const cleanHex = entry.idHex.replace(/^0x/i, "").toLowerCase();
  const prefixedHex = `0x${cleanHex}`;

  return (
    entryName.includes(normalizedQuery) ||
    cleanHex.includes(normalizedQuery) ||
    prefixedHex.includes(normalizedQuery)
  );
}

/** Evaluates whether an entry kind satisfies the active category chip. */
function matchesKindFilter(entryKind: MixEntryKind, filterKind: MixFilterKind): boolean {
  if (filterKind === "all") return true;
  if (filterKind === "vxl-hva") return entryKind === "vxl" || entryKind === "hva";
  return entryKind === filterKind;
}
