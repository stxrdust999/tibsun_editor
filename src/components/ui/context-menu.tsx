import type * as React from "react";
import { ContextMenu as ContextMenuPrimitive } from "@base-ui/react/context-menu";
import { cn } from "@/lib/utils";

/** Root context menu state container backed by Base UI. */
function ContextMenu(props: ContextMenuPrimitive.Root.Props): React.JSX.Element {
  return <ContextMenuPrimitive.Root {...props} />;
}

interface ContextMenuTriggerProps
  extends Omit<ContextMenuPrimitive.Trigger.Props, "className"> {
  className?: string;
}

/** Region that opens the context menu on secondary click or keyboard menu key. */
function ContextMenuTrigger({
  className,
  ...props
}: ContextMenuTriggerProps): React.JSX.Element {
  return (
    <ContextMenuPrimitive.Trigger
      data-slot="context-menu-trigger"
      className={cn("select-none", className)}
      {...props}
    />
  );
}

/** Logical group of related context menu items. */
function ContextMenuGroup(
  props: ContextMenuPrimitive.Group.Props,
): React.JSX.Element {
  return (
    <ContextMenuPrimitive.Group data-slot="context-menu-group" {...props} />
  );
}

interface ContextMenuContentProps
  extends Omit<ContextMenuPrimitive.Popup.Props, "className">,
    Pick<
      ContextMenuPrimitive.Positioner.Props,
      "align" | "alignOffset" | "side" | "sideOffset"
    > {
  className?: string;
}

/** Floating context menu surface positioned at the pointer and themed for dark zinc/amber UI. */
function ContextMenuContent({
  className,
  align = "start",
  alignOffset = 4,
  side = "right",
  sideOffset = 0,
  ...props
}: ContextMenuContentProps): React.JSX.Element {
  return (
    <ContextMenuPrimitive.Portal>
      <ContextMenuPrimitive.Positioner
        className="isolate z-50 outline-none"
        align={align}
        alignOffset={alignOffset}
        side={side}
        sideOffset={sideOffset}
      >
        <ContextMenuPrimitive.Popup
          data-slot="context-menu-content"
          className={cn(
            "z-50 min-w-44 overflow-x-hidden overflow-y-auto rounded-md border border-zinc-800 bg-zinc-900 p-1 text-zinc-100 shadow-xl shadow-black/60 outline-none",
            "max-h-[var(--available-height)] origin-[var(--transform-origin)] transition-[transform,opacity] duration-100",
            "data-[starting-style]:scale-95 data-[starting-style]:opacity-0 data-[ending-style]:scale-95 data-[ending-style]:opacity-0",
            className,
          )}
          {...props}
        />
      </ContextMenuPrimitive.Positioner>
    </ContextMenuPrimitive.Portal>
  );
}

interface ContextMenuItemProps
  extends Omit<ContextMenuPrimitive.Item.Props, "className"> {
  className?: string;
  inset?: boolean;
  variant?: "default" | "destructive";
}

/** Single actionable option inside a context menu. */
function ContextMenuItem({
  className,
  inset,
  variant = "default",
  ...props
}: ContextMenuItemProps): React.JSX.Element {
  return (
    <ContextMenuPrimitive.Item
      data-slot="context-menu-item"
      data-inset={inset}
      data-variant={variant}
      className={cn(
        "relative flex cursor-default select-none items-center gap-2 rounded-sm px-2 py-1.5 text-xs text-zinc-200 outline-none transition-colors",
        "data-[highlighted]:bg-zinc-800 data-[highlighted]:text-amber-300",
        "data-[disabled]:pointer-events-none data-[disabled]:opacity-40",
        "data-[inset]:pl-7",
        "data-[variant=destructive]:text-red-400 data-[variant=destructive]:data-[highlighted]:bg-red-950/60 data-[variant=destructive]:data-[highlighted]:text-red-300",
        "[&_svg]:pointer-events-none [&_svg]:size-3.5 [&_svg]:shrink-0",
        className,
      )}
      {...props}
    />
  );
}

interface ContextMenuSeparatorProps
  extends Omit<ContextMenuPrimitive.Separator.Props, "className"> {
  className?: string;
}

/** Horizontal divider separating groups of context menu actions. */
function ContextMenuSeparator({
  className,
  ...props
}: ContextMenuSeparatorProps): React.JSX.Element {
  return (
    <ContextMenuPrimitive.Separator
      data-slot="context-menu-separator"
      className={cn("-mx-1 my-1 h-px bg-zinc-800", className)}
      {...props}
    />
  );
}

interface ContextMenuLabelProps extends React.ComponentProps<"div"> {
  inset?: boolean;
}

/** Non-interactive section heading rendered inside a context menu. */
function ContextMenuLabel({
  className,
  inset,
  ...props
}: ContextMenuLabelProps): React.JSX.Element {
  return (
    <div
      data-slot="context-menu-label"
      data-inset={inset}
      className={cn(
        "px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-400 data-[inset]:pl-7",
        className,
      )}
      {...props}
    />
  );
}

/** Right-aligned keyboard shortcut hint displayed inside a context menu item. */
function ContextMenuShortcut({
  className,
  ...props
}: React.ComponentProps<"span">): React.JSX.Element {
  return (
    <span
      data-slot="context-menu-shortcut"
      className={cn(
        "ml-auto pl-3 text-[10px] tracking-widest text-zinc-500",
        className,
      )}
      {...props}
    />
  );
}

export {
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuLabel,
  ContextMenuShortcut,
  ContextMenuGroup,
};
