import type { MixEntryDto, MixEntryKind } from "../../../types/ipc";

/** Filter chip categories supported by the MIX Explorer toolbar. */
export type MixFilterKind = "all" | "shp" | "pal" | "ini" | "mix" | "vxl-hva" | "tmp";

/** Sortable column keys for Explorer file and entry lists. */
export type ExplorerSortField = "name" | "size" | "kind";

/** Sort order direction for Explorer file and entry lists. */
export type ExplorerSortDirection = "asc" | "desc";

/** Active sort column and direction for an Explorer pane. */
export interface ExplorerSortState {
  field: ExplorerSortField;
  direction: ExplorerSortDirection;
}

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

/** Toggles a filter chip in a multi-select list; clicking `"all"` resets to an empty array. */
export function toggleFilterSelection(
  current: readonly MixFilterKind[],
  clicked: MixFilterKind,
): MixFilterKind[] {
  if (clicked === "all") return [];

  const specificFilters = current.filter((filterKind) => filterKind !== "all");
  if (specificFilters.includes(clicked))
    return specificFilters.filter((filterKind) => filterKind !== clicked);

  return [...specificFilters, clicked];
}

/** Reports whether a quick-filter chip is active (empty array means `"all"` is active). */
export function isFilterChipActive(
  activeFilters: readonly MixFilterKind[],
  chipId: MixFilterKind,
): boolean {
  if (chipId === "all") return activeFilters.length === 0;
  return activeFilters.includes(chipId);
}

/** Evaluates whether an entry kind satisfies the active category filter chips. */
export function matchesKindFilters(
  entryKind: MixEntryKind,
  activeFilters: readonly MixFilterKind[],
): boolean {
  if (activeFilters.length === 0 || activeFilters.includes("all")) return true;
  return activeFilters.some((filterKind) =>
    filterKind === "vxl-hva" ? entryKind === "vxl" || entryKind === "hva" : entryKind === filterKind,
  );
}

/** Checks whether a MIX entry matches the selected type chip(s) and lowercase search query. */
export function matchesEntryFilter(
  entry: MixEntryDto,
  filterKinds: MixFilterKind | readonly MixFilterKind[],
  normalizedQuery: string,
): boolean {
  const activeFilters: readonly MixFilterKind[] =
    typeof filterKinds === "string" ? [filterKinds] : filterKinds;
  if (!matchesKindFilters(entry.kind, activeFilters)) return false;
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
