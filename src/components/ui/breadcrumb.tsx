import type * as React from "react";
import { ChevronRight, MoreHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";

/** Semantic navigation landmark wrapping a breadcrumb trail. */
function Breadcrumb({
  className,
  ...props
}: React.ComponentProps<"nav">): React.JSX.Element {
  return (
    <nav
      aria-label="breadcrumb"
      data-slot="breadcrumb"
      className={cn("min-w-0", className)}
      {...props}
    />
  );
}

/** Ordered list container for breadcrumb segments and separators. */
function BreadcrumbList({
  className,
  ...props
}: React.ComponentProps<"ol">): React.JSX.Element {
  return (
    <ol
      data-slot="breadcrumb-list"
      className={cn(
        "flex flex-nowrap items-center gap-1 overflow-hidden text-xs text-zinc-400",
        className,
      )}
      {...props}
    />
  );
}

/** Single segment item in a breadcrumb trail. */
function BreadcrumbItem({
  className,
  ...props
}: React.ComponentProps<"li">): React.JSX.Element {
  return (
    <li
      data-slot="breadcrumb-item"
      className={cn("inline-flex min-w-0 items-center gap-1", className)}
      {...props}
    />
  );
}

/** Interactive breadcrumb link styled with subtle amber hover emphasis. */
function BreadcrumbLink({
  className,
  ...props
}: React.ComponentProps<"a">): React.JSX.Element {
  return (
    <a
      data-slot="breadcrumb-link"
      className={cn(
        "cursor-pointer truncate text-zinc-400 transition-colors hover:text-amber-400",
        className,
      )}
      {...props}
    />
  );
}

/** Non-interactive current location segment at the end of a breadcrumb trail. */
function BreadcrumbPage({
  className,
  ...props
}: React.ComponentProps<"span">): React.JSX.Element {
  return (
    <span
      data-slot="breadcrumb-page"
      role="link"
      aria-disabled="true"
      aria-current="page"
      className={cn("truncate font-medium text-zinc-100", className)}
      {...props}
    />
  );
}

/** Visual separator rendered between consecutive breadcrumb segments. */
function BreadcrumbSeparator({
  children,
  className,
  ...props
}: React.ComponentProps<"li">): React.JSX.Element {
  return (
    <li
      data-slot="breadcrumb-separator"
      role="presentation"
      aria-hidden="true"
      className={cn(
        "shrink-0 text-zinc-600 [&>svg]:size-3",
        className,
      )}
      {...props}
    >
      {children ?? <ChevronRight />}
    </li>
  );
}

/** Collapsed indicator for omitted intermediate breadcrumb segments. */
function BreadcrumbEllipsis({
  className,
  ...props
}: React.ComponentProps<"span">): React.JSX.Element {
  return (
    <span
      data-slot="breadcrumb-ellipsis"
      role="presentation"
      aria-hidden="true"
      className={cn(
        "flex size-4 items-center justify-center text-zinc-500",
        className,
      )}
      {...props}
    >
      <MoreHorizontal className="size-3" />
      <span className="sr-only">Mais</span>
    </span>
  );
}

export {
  Breadcrumb,
  BreadcrumbList,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbPage,
  BreadcrumbSeparator,
  BreadcrumbEllipsis,
};
