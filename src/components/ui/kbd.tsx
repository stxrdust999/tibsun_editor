import type * as React from "react";
import { cn } from "@/lib/utils";

/** Keyboard keycap badge styled for the dark zinc/amber workbench palette. */
function Kbd({
  className,
  ...props
}: React.ComponentProps<"kbd">): React.JSX.Element {
  return (
    <kbd
      data-slot="kbd"
      className={cn(
        "pointer-events-none inline-flex h-4.5 min-w-4.5 items-center justify-center gap-0.5 rounded border border-zinc-700/80 bg-zinc-800/90 px-1 font-mono text-[10px] font-medium text-zinc-300 select-none shadow-[inset_0_-1px_0_rgba(0,0,0,0.35)]",
        "[&_svg:not([class*='size-'])]:size-3",
        "[[data-slot=tooltip-content]_&]:border-zinc-600/80 [[data-slot=tooltip-content]_&]:bg-zinc-800 [[data-slot=tooltip-content]_&]:text-zinc-200",
        "[[data-slot=context-menu-item][data-highlighted]_&]:border-amber-500/40 [[data-slot=context-menu-item][data-highlighted]_&]:bg-zinc-900/90 [[data-slot=context-menu-item][data-highlighted]_&]:text-amber-200",
        className,
      )}
      {...props}
    />
  );
}

/** Inline container grouping compound keyboard shortcut badges. */
function KbdGroup({
  className,
  ...props
}: React.ComponentProps<"kbd">): React.JSX.Element {
  return (
    <kbd
      data-slot="kbd-group"
      className={cn("inline-flex items-center gap-0.5", className)}
      {...props}
    />
  );
}

export { Kbd, KbdGroup };
