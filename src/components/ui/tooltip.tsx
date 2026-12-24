import type * as React from "react";
import { Tooltip as TooltipPrimitive } from "@base-ui/react/tooltip";
import { cn } from "@/lib/utils";

/** Shared timing context for grouped tooltips in a toolbar or sidebar. */
function TooltipProvider({
  delay = 200,
  ...props
}: TooltipPrimitive.Provider.Props): React.JSX.Element {
  return <TooltipPrimitive.Provider delay={delay} {...props} />;
}

/** Root tooltip state container backed by Base UI. */
function Tooltip(props: TooltipPrimitive.Root.Props): React.JSX.Element {
  return <TooltipPrimitive.Root {...props} />;
}

/** Interactive element that opens the tooltip on hover or keyboard focus. */
function TooltipTrigger(
  props: TooltipPrimitive.Trigger.Props,
): React.JSX.Element {
  return <TooltipPrimitive.Trigger data-slot="tooltip-trigger" {...props} />;
}

interface TooltipContentProps
  extends Omit<TooltipPrimitive.Popup.Props, "className">,
    Pick<
      TooltipPrimitive.Positioner.Props,
      "align" | "alignOffset" | "side" | "sideOffset"
    > {
  className?: string;
}

/** Floating tooltip popup styled for the dark zinc/amber workbench palette. */
function TooltipContent({
  className,
  side = "top",
  sideOffset = 6,
  align = "center",
  alignOffset = 0,
  children,
  ...props
}: TooltipContentProps): React.JSX.Element {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Positioner
        align={align}
        alignOffset={alignOffset}
        side={side}
        sideOffset={sideOffset}
        className="isolate z-50"
      >
        <TooltipPrimitive.Popup
          data-slot="tooltip-content"
          className={cn(
            "z-50 inline-flex w-fit max-w-xs items-center gap-1.5 rounded-md border border-zinc-700/90 bg-zinc-900 px-2.5 py-1 text-xs font-medium text-zinc-100 shadow-lg shadow-black/50",
            "origin-[var(--transform-origin)] transition-[transform,opacity] duration-100",
            "data-[starting-style]:scale-95 data-[starting-style]:opacity-0 data-[ending-style]:scale-95 data-[ending-style]:opacity-0",
            className,
          )}
          {...props}
        >
          {children}
        </TooltipPrimitive.Popup>
      </TooltipPrimitive.Positioner>
    </TooltipPrimitive.Portal>
  );
}

export { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider };
