import { createContext, useContext } from "react";
import type * as React from "react";
import { GripVertical } from "lucide-react";
import {
  Group,
  Panel,
  Separator,
  type GroupProps,
  type PanelProps,
  type SeparatorProps,
} from "react-resizable-panels";
import { cn } from "@/lib/utils";

/** Propagates the direct parent panel group's orientation so nested groups do not leak CSS selectors. */
const ResizableOrientationContext = createContext<"horizontal" | "vertical">("horizontal");

/** Container managing a horizontal or vertical group of resizable panels. */
function ResizablePanelGroup({
  className,
  orientation = "horizontal",
  ...props
}: GroupProps): React.JSX.Element {
  return (
    <ResizableOrientationContext.Provider value={orientation}>
      <Group
        data-slot="resizable-panel-group"
        data-orientation={orientation}
        orientation={orientation}
        className={cn(
          "flex h-full w-full",
          orientation === "vertical" && "flex-col",
          className,
        )}
        {...props}
      />
    </ResizableOrientationContext.Provider>
  );
}

/** Single resizable region inside a `ResizablePanelGroup`. */
function ResizablePanel({
  className,
  ...props
}: PanelProps): React.JSX.Element {
  return (
    <Panel
      data-slot="resizable-panel"
      className={cn("min-h-0 min-w-0", className)}
      {...props}
    />
  );
}

interface ResizableHandleProps extends SeparatorProps {
  withHandle?: boolean;
}

/** Draggable splitter between two resizable panels with dark zinc/amber hover feedback. */
function ResizableHandle({
  withHandle,
  className,
  ...props
}: ResizableHandleProps): React.JSX.Element {
  const orientation = useContext(ResizableOrientationContext);
  const isVertical = orientation === "vertical";

  return (
    <Separator
      data-slot="resizable-handle"
      data-orientation={orientation}
      className={cn(
        "relative flex shrink-0 items-center justify-center bg-zinc-800 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-amber-500/70",
        "hover:bg-amber-500/70 data-[separator=active]:bg-amber-400",
        "after:absolute",
        isVertical
          ? "h-px w-full after:inset-x-0 after:top-1/2 after:h-2 after:w-full after:-translate-y-1/2"
          : "w-px after:inset-y-0 after:left-1/2 after:w-2 after:-translate-x-1/2",
        "[&[data-separator=active]>div]:border-amber-500/70 [&[data-separator=active]>div]:text-amber-300",
        className,
      )}
      {...props}
    >
      {withHandle && (
        <div
          className={cn(
            "z-10 flex items-center justify-center rounded-xs border border-zinc-700 bg-zinc-900 text-zinc-400 transition-colors",
            isVertical ? "h-3 w-6" : "h-4 w-3",
          )}
        >
          <GripVertical className={cn("size-2.5", isVertical && "rotate-90")} />
        </div>
      )}
    </Separator>
  );
}

export { ResizablePanelGroup, ResizablePanel, ResizableHandle };
