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

/** Container managing a horizontal or vertical group of resizable panels. */
function ResizablePanelGroup({
  className,
  orientation = "horizontal",
  ...props
}: GroupProps): React.JSX.Element {
  return (
    <Group
      data-slot="resizable-panel-group"
      data-orientation={orientation}
      orientation={orientation}
      className={cn(
        "group/resizable flex h-full w-full",
        orientation === "vertical" && "flex-col",
        className,
      )}
      {...props}
    />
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
  return (
    <Separator
      data-slot="resizable-handle"
      className={cn(
        "relative flex shrink-0 items-center justify-center bg-zinc-800 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-amber-500/70",
        "hover:bg-amber-500/70 data-[separator=active]:bg-amber-400",
        "w-px after:absolute after:inset-y-0 after:left-1/2 after:w-2 after:-translate-x-1/2",
        "group-data-[orientation=vertical]/resizable:h-px group-data-[orientation=vertical]/resizable:w-full",
        "group-data-[orientation=vertical]/resizable:after:inset-x-0 group-data-[orientation=vertical]/resizable:after:inset-y-auto group-data-[orientation=vertical]/resizable:after:top-1/2 group-data-[orientation=vertical]/resizable:after:h-2 group-data-[orientation=vertical]/resizable:after:w-full group-data-[orientation=vertical]/resizable:after:translate-x-0 group-data-[orientation=vertical]/resizable:after:-translate-y-1/2",
        "[&[data-separator=active]>div]:border-amber-500/70 [&[data-separator=active]>div]:text-amber-300",
        className,
      )}
      {...props}
    >
      {withHandle && (
        <div className="z-10 flex h-4 w-3 items-center justify-center rounded-xs border border-zinc-700 bg-zinc-900 text-zinc-400 transition-colors group-data-[orientation=vertical]/resizable:h-3 group-data-[orientation=vertical]/resizable:w-6">
          <GripVertical className="size-2.5 group-data-[orientation=vertical]/resizable:rotate-90" />
        </div>
      )}
    </Separator>
  );
}

export { ResizablePanelGroup, ResizablePanel, ResizableHandle };
