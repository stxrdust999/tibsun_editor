import { FolderOpen, Layers, Mountain, Palette, Radar, ShieldAlert } from "lucide-react";
import { useTranslation } from "../../../i18n";
import type { TranslationKey } from "../../../i18n";
import type { PaletteDto, PaletteSummaryDto, TmpInfoDto, TmpTileMetaDto } from "../../../types/ipc";
import { rgbToCss, rgbToHex } from "../utils/tmpGeometry";

/** Props for the 4th-zone right-side TMP Contextual Inspector. */
export interface TmpInspectorProps {
  tmpInfo: TmpInfoDto;
  selectedTile: TmpTileMetaDto | null;
  palettes: readonly PaletteSummaryDto[];
  activePalette: PaletteDto | null;
  onSelectTile: (tileIndex: number) => void;
  onSelectPalette: (palId: number) => void;
  onLoadPaletteFromDisk: () => void;
}

/** Maps Tiberian Sun TMP terrain type codes to localized translation keys. */
const TERRAIN_TYPE_KEYS: Readonly<Record<number, TranslationKey>> = {
  0: "tmpViewer.terrainTypes.clear",
  1: "tmpViewer.terrainTypes.ice",
  2: "tmpViewer.terrainTypes.tunnel",
  3: "tmpViewer.terrainTypes.railroad",
  4: "tmpViewer.terrainTypes.road",
  5: "tmpViewer.terrainTypes.water",
  6: "tmpViewer.terrainTypes.rock",
  7: "tmpViewer.terrainTypes.wall",
  8: "tmpViewer.terrainTypes.tiberium",
  9: "tmpViewer.terrainTypes.weeds",
  10: "tmpViewer.terrainTypes.shallowWater",
  11: "tmpViewer.terrainTypes.mudSand",
  12: "tmpViewer.terrainTypes.pavement",
  13: "tmpViewer.terrainTypes.cliff",
  14: "tmpViewer.terrainTypes.deepWater",
  15: "tmpViewer.terrainTypes.bridge",
};

/** Maps Tiberian Sun TMP isometric ramp codes to localized translation keys. */
const RAMP_TYPE_KEYS: Readonly<Record<number, TranslationKey>> = {
  0: "tmpViewer.rampTypes.flat",
  1: "tmpViewer.rampTypes.rampNw",
  2: "tmpViewer.rampTypes.rampNe",
  3: "tmpViewer.rampTypes.rampSe",
  4: "tmpViewer.rampTypes.rampSw",
  5: "tmpViewer.rampTypes.cornerN",
  6: "tmpViewer.rampTypes.cornerE",
  7: "tmpViewer.rampTypes.cornerS",
  8: "tmpViewer.rampTypes.cornerW",
  9: "tmpViewer.rampTypes.innerNw",
  10: "tmpViewer.rampTypes.innerNe",
  11: "tmpViewer.rampTypes.innerSe",
  12: "tmpViewer.rampTypes.innerSw",
  13: "tmpViewer.rampTypes.saddleNwSe",
  14: "tmpViewer.rampTypes.saddleNeSw",
  15: "tmpViewer.rampTypes.elevated",
  16: "tmpViewer.rampTypes.transitionN",
  17: "tmpViewer.rampTypes.transitionE",
  18: "tmpViewer.rampTypes.transitionS",
  19: "tmpViewer.rampTypes.transitionW",
};

/** Checks whether a palette name belongs to a Tiberian Sun isometric terrain theater (`iso*.pal`). */
function isIsometricPalette(paletteName: string): boolean {
  const normalized = paletteName.toLowerCase();
  return normalized.startsWith("iso") || normalized.includes("isotem") || normalized.includes("isosno");
}

/**
 * Right-side Contextual Inspector (4th Workbench zone) for the TMP Viewer.
 * - Displays TMP block summary, active isometric palette selector with quick shortcuts,
 *   detailed metadata + radar color swatches for the selected sub-tile, and a clickable sub-tile list.
 */
export function TmpInspector({
  tmpInfo,
  selectedTile,
  palettes,
  activePalette,
  onSelectTile,
  onSelectPalette,
  onLoadPaletteFromDisk,
}: TmpInspectorProps) {
  const { t } = useTranslation();
  const totalSlots = tmpInfo.blocksX * tmpInfo.blocksY;
  const isoShortcutPalettes = palettes.filter((palette) => isIsometricPalette(palette.name));
  const activeIsIso = activePalette ? isIsometricPalette(activePalette.name) : false;

  const formatTerrainType = (terrainType: number): string => {
    const key = TERRAIN_TYPE_KEYS[terrainType];
    return key ? t(key) : t("tmpViewer.terrainTypes.unknown", { code: terrainType });
  };

  const formatRampType = (rampType: number): string => {
    const key = RAMP_TYPE_KEYS[rampType];
    return key ? t(key) : t("tmpViewer.rampTypes.unknown", { code: rampType });
  };

  return (
    <aside className="flex h-full w-72 shrink-0 flex-col overflow-hidden border-l border-zinc-800/90 bg-zinc-950">
      {/* tmp summary - section */}
      <div className="shrink-0 border-b border-zinc-800/90 px-3 py-2.5">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-[11px] font-semibold tracking-wide text-zinc-300 uppercase">
            {t("tmpViewer.inspector.terrainSummary")}
          </span>
          <span className="font-mono text-[10px] text-emerald-400">
            {tmpInfo.tileWidth}×{tmpInfo.tileHeight}px
          </span>
        </div>

        <div className="grid grid-cols-2 gap-1.5 text-[11px]">
          <div className="rounded border border-zinc-800/80 bg-zinc-900/70 px-2 py-1.5">
            <div className="text-[10px] text-zinc-500">{t("tmpViewer.inspector.blocks")}</div>
            <div className="font-mono font-semibold text-zinc-100">
              {tmpInfo.blocksX} × {tmpInfo.blocksY}
            </div>
          </div>
          <div className="rounded border border-zinc-800/80 bg-zinc-900/70 px-2 py-1.5">
            <div className="text-[10px] text-zinc-500">
              {t("tmpViewer.inspector.validSubtiles")}
            </div>
            <div className="font-mono font-semibold text-zinc-100">
              {tmpInfo.tileCount}
              <span className="text-zinc-500">/{totalSlots}</span>
            </div>
          </div>
        </div>
      </div>

      {/* active palette - section */}
      <div className="shrink-0 border-b border-zinc-800/90 px-3 py-2.5">
        <div className="mb-1.5 flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-zinc-300 uppercase">
            <Palette className="h-3.5 w-3.5 text-amber-400" />
            {t("tmpViewer.inspector.activePalette")}
          </span>
          <button
            type="button"
            onClick={onLoadPaletteFromDisk}
            className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 text-[10px] text-zinc-300 transition-colors hover:border-zinc-700 hover:bg-zinc-800"
            title={t("tmpViewer.inspector.openPaletteTitle")}
          >
            <FolderOpen className="h-3 w-3" />
            {t("tmpViewer.inspector.openPaletteLabel")}
          </button>
        </div>

        {/* palette select - field */}
        <select
          value={activePalette?.palId ?? ""}
          onChange={(event) => {
            const parsed = Number(event.target.value);
            if (!Number.isNaN(parsed)) onSelectPalette(parsed);
          }}
          className="h-7 w-full rounded border border-zinc-800 bg-zinc-900 px-2 font-mono text-xs text-zinc-100 focus:border-amber-500/60 focus:outline-none"
        >
          {palettes.length === 0 ? (
            <option value="">{t("tmpViewer.inspector.noPaletteLoaded")}</option>
          ) : (
            palettes.map((palette) => (
              <option key={palette.palId} value={palette.palId}>
                {palette.name}
              </option>
            ))
          )}
        </select>

        {isoShortcutPalettes.length > 0 && (
          <div className="mt-1.5 flex flex-wrap gap-1">
            {isoShortcutPalettes.slice(0, 4).map((palette) => {
              const isCurrent = activePalette?.palId === palette.palId;
              return (
                <button
                  key={palette.palId}
                  type="button"
                  onClick={() => onSelectPalette(palette.palId)}
                  className={`rounded border px-1.5 py-0.5 font-mono text-[10px] transition-colors ${
                    isCurrent
                      ? "border-emerald-500/60 bg-emerald-500/20 text-emerald-300"
                      : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                  }`}
                >
                  {palette.name}
                </button>
              );
            })}
          </div>
        )}

        {activePalette && !activeIsIso && (
          <p className="mt-1.5 text-[10px] leading-snug text-amber-400/90">
            {t("tmpViewer.inspector.isoPaletteTip")}
          </p>
        )}
      </div>

      {/* selected sub-tile details - section */}
      <div className="shrink-0 border-b border-zinc-800/90 px-3 py-2.5">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-[11px] font-semibold tracking-wide text-zinc-300 uppercase">
            {t("tmpViewer.inspector.selectedSubtile")}
          </span>
          {selectedTile && (
            <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-300">
              #{selectedTile.index}
            </span>
          )}
        </div>

        {selectedTile ? (
          <div className="space-y-2 text-[11px]">
            {/* coordinates & elevation - section */}
            <div className="grid grid-cols-2 gap-1.5">
              <div className="rounded border border-zinc-800/80 bg-zinc-900/60 px-2 py-1">
                <div className="text-[10px] text-zinc-500">
                  {t("tmpViewer.inspector.coordinates")}
                </div>
                <div className="font-mono text-zinc-100">
                  ({selectedTile.x}, {selectedTile.y})
                </div>
              </div>
              <div className="rounded border border-zinc-800/80 bg-zinc-900/60 px-2 py-1">
                <div className="text-[10px] text-zinc-500">{t("tmpViewer.inspector.height")}</div>
                <div className="font-mono text-zinc-100">{selectedTile.height}</div>
              </div>
            </div>

            {/* terrain & ramp metadata - section */}
            <div className="space-y-1 rounded border border-zinc-800/80 bg-zinc-900/60 px-2 py-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-500">TerrainType</span>
                <span className="truncate font-mono text-zinc-200">
                  {selectedTile.terrainType} · {formatTerrainType(selectedTile.terrainType)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-500">RampType</span>
                <span className="truncate font-mono text-zinc-200">
                  {selectedTile.rampType} · {formatRampType(selectedTile.rampType)}
                </span>
              </div>
            </div>

            {/* flags - section */}
            <div className="flex flex-wrap gap-1.5">
              <span
                className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium ${
                  selectedTile.hasExtra
                    ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
                    : "border-zinc-800 bg-zinc-900 text-zinc-500"
                }`}
              >
                <Layers className="h-3 w-3" />
                ExtraData
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium ${
                  selectedTile.hasZ
                    ? "border-sky-500/50 bg-sky-500/15 text-sky-300"
                    : "border-zinc-800 bg-zinc-900 text-zinc-500"
                }`}
              >
                <Mountain className="h-3 w-3" />
                Z-Data
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium ${
                  selectedTile.hasDamaged
                    ? "border-red-500/50 bg-red-500/15 text-red-300"
                    : "border-zinc-800 bg-zinc-900 text-zinc-500"
                }`}
              >
                <ShieldAlert className="h-3 w-3" />
                Damaged
              </span>
            </div>

            {/* radar color swatches - section */}
            <div className="rounded border border-zinc-800/80 bg-zinc-900/60 p-2">
              <div className="mb-1.5 inline-flex items-center gap-1 text-[10px] font-semibold tracking-wide text-zinc-400 uppercase">
                <Radar className="h-3 w-3 text-emerald-400" />
                {t("tmpViewer.inspector.radarColors")}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {/* radar left swatch - component */}
                <div className="flex items-center gap-2">
                  <span
                    className="h-6 w-6 shrink-0 rounded border border-zinc-700 shadow-inner"
                    style={{ backgroundColor: rgbToCss(selectedTile.radarLeft) }}
                    title={t("tmpViewer.inspector.radarLeftTitle", {
                      color: rgbToCss(selectedTile.radarLeft),
                    })}
                  />
                  <div className="min-w-0 leading-tight">
                    <div className="text-[10px] text-zinc-500">
                      {t("tmpViewer.inspector.left")}
                    </div>
                    <div className="font-mono text-[10px] font-semibold text-zinc-200">
                      {rgbToHex(selectedTile.radarLeft)}
                    </div>
                    <div className="font-mono text-[9px] text-zinc-500">
                      {selectedTile.radarLeft.join(", ")}
                    </div>
                  </div>
                </div>

                {/* radar right swatch - component */}
                <div className="flex items-center gap-2">
                  <span
                    className="h-6 w-6 shrink-0 rounded border border-zinc-700 shadow-inner"
                    style={{ backgroundColor: rgbToCss(selectedTile.radarRight) }}
                    title={t("tmpViewer.inspector.radarRightTitle", {
                      color: rgbToCss(selectedTile.radarRight),
                    })}
                  />
                  <div className="min-w-0 leading-tight">
                    <div className="text-[10px] text-zinc-500">
                      {t("tmpViewer.inspector.right")}
                    </div>
                    <div className="font-mono text-[10px] font-semibold text-zinc-200">
                      {rgbToHex(selectedTile.radarRight)}
                    </div>
                    <div className="font-mono text-[9px] text-zinc-500">
                      {selectedTile.radarRight.join(", ")}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <p className="text-xs text-zinc-500">{t("tmpViewer.inspector.selectSubtileHint")}</p>
        )}
      </div>

      {/* clickable sub-tiles list - section */}
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex h-8 shrink-0 items-center justify-between border-b border-zinc-800/80 bg-zinc-900/60 px-3">
          <span className="text-[11px] font-semibold tracking-wide text-zinc-300 uppercase">
            {t("tmpViewer.inspector.subtilesTitle")}
          </span>
          <span className="font-mono text-[11px] text-zinc-500">{tmpInfo.tiles.length}</span>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto py-1">
          {tmpInfo.tiles.length === 0 ? (
            <div className="px-3 py-6 text-center text-xs text-zinc-500">
              {t("tmpViewer.inspector.noValidSubtiles")}
            </div>
          ) : (
            <ul className="space-y-0.5 px-1.5">
              {tmpInfo.tiles.map((tile) => {
                const isSelected = selectedTile?.index === tile.index;
                return (
                  <li key={tile.index}>
                    <button
                      type="button"
                      onClick={() => onSelectTile(tile.index)}
                      className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-xs transition-colors ${
                        isSelected
                          ? "bg-amber-500/20 text-amber-200"
                          : "text-zinc-300 hover:bg-zinc-900"
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="font-mono text-[11px] font-semibold text-amber-400">
                          #{tile.index}
                        </span>
                        <span className="truncate font-mono text-[10px] text-zinc-400">
                          ({tile.x},{tile.y}) H{tile.height}
                        </span>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        {tile.hasExtra && (
                          <span className="rounded bg-emerald-500/20 px-1 font-mono text-[9px] text-emerald-300">
                            E
                          </span>
                        )}
                        {tile.hasZ && (
                          <span className="rounded bg-sky-500/20 px-1 font-mono text-[9px] text-sky-300">
                            Z
                          </span>
                        )}
                        {tile.hasDamaged && (
                          <span className="rounded bg-red-500/20 px-1 font-mono text-[9px] text-red-300">
                            D
                          </span>
                        )}
                        <span
                          className="h-3 w-3 rounded-sm border border-zinc-700"
                          style={{ backgroundColor: rgbToCss(tile.radarLeft) }}
                          title={t("tmpViewer.inspector.radarLeftShort", {
                            hex: rgbToHex(tile.radarLeft),
                          })}
                        />
                        <span
                          className="h-3 w-3 rounded-sm border border-zinc-700"
                          style={{ backgroundColor: rgbToCss(tile.radarRight) }}
                          title={t("tmpViewer.inspector.radarRightShort", {
                            hex: rgbToHex(tile.radarRight),
                          })}
                        />
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </aside>
  );
}
