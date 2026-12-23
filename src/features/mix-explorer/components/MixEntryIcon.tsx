import {
  Archive,
  Box,
  File,
  FileCode2,
  Image as ImageIcon,
  Map as MapIcon,
  Palette,
} from "lucide-react";
import type { MixEntryKind } from "../../../types/ipc";

interface MixEntryIconProps {
  kind: MixEntryKind;
  className?: string;
}

/** Renders a color-coded icon representing the asset category of a MIX entry. */
export function MixEntryIcon({ kind, className = "h-3.5 w-3.5 shrink-0" }: MixEntryIconProps) {
  switch (kind) {
    case "shp":
      return <ImageIcon className={`${className} text-amber-400`} />;
    case "pal":
      return <Palette className={`${className} text-fuchsia-400`} />;
    case "mix":
      return <Archive className={`${className} text-sky-400`} />;
    case "ini":
      return <FileCode2 className={`${className} text-emerald-400`} />;
    case "vxl":
    case "hva":
      return <Box className={`${className} text-violet-400`} />;
    case "tmp":
      return <MapIcon className={`${className} text-teal-400`} />;
    default:
      return <File className={`${className} text-zinc-400`} />;
  }
}
