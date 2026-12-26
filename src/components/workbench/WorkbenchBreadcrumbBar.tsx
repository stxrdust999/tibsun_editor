import { Fragment } from "react";
import { ArrowLeft, FolderOpen } from "lucide-react";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { useTranslation } from "../../i18n";
import { useGameStore } from "../../stores/useGameStore";
import { useMixStore } from "../../stores/useMixStore";
import { useModProjectStore } from "../../stores/useModProjectStore";
import { useWorkbenchStore } from "../../stores/useWorkbenchStore";

/** Checks whether a file path resides inside the configured Tiberian Sun game directory. */
function isPathInsideDirectory(
  filePath: string | null | undefined,
  directoryPath: string | null,
): boolean {
  if (!filePath || !directoryPath) return false;
  const normalizedFile = filePath.replace(/\//g, "\\").toLowerCase();
  const normalizedDirectory = directoryPath.replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();
  return normalizedFile.startsWith(`${normalizedDirectory}\\`);
}

/**
 * Slim (`h-5`) breadcrumb strip pinned directly beneath the TabBar.
 * Shows clickable nested MIX navigation when an archive is active, or the active workbench tab trail.
 */
export function WorkbenchBreadcrumbBar() {
  const { t } = useTranslation();

  const navigationStack = useMixStore((state) => state.navigationStack);
  const archives = useMixStore((state) => state.archives);
  const navigateToStackIndex = useMixStore((state) => state.navigateToStackIndex);

  const gameDir = useGameStore((state) => state.gameDir);
  const modProject = useModProjectStore((state) => state.project);

  const tabs = useWorkbenchStore((state) => state.tabs);
  const activeTabId = useWorkbenchStore((state) => state.activeTabId);

  const activeTab = tabs.find((tab) => tab.id === activeTabId) ?? tabs[0];
  const isModProjectTab = activeTab?.kind === "mod-project";
  const resolvedActiveTabTitle =
    activeTab?.kind === "welcome"
      ? t("workbench.tabs.welcome")
      : activeTab?.kind === "mod-project"
        ? t("workbench.tabs.modProject")
        : (activeTab?.title ?? t("workbench.tabs.welcome"));
  const hasActiveMix = navigationStack.length > 0 && !isModProjectTab;
  const isNestedMix = navigationStack.length > 1;
  const parentSegment = isNestedMix ? navigationStack[navigationStack.length - 2] : null;
  const rootArchive = hasActiveMix ? archives[navigationStack[0].mixId] : undefined;
  const isInsideGameDir = isPathInsideDirectory(rootArchive?.path, gameDir);

  return (
    <div className="flex h-5 shrink-0 items-center gap-1.5 border-b border-zinc-800/80 bg-zinc-950/90 px-2.5 select-none">
      {/* nested mix back action - action */}
      {isNestedMix && parentSegment && (
        <button
          type="button"
          onClick={() => navigateToStackIndex(navigationStack.length - 2)}
          title={t("workbench.breadcrumb.backTo", { name: parentSegment.name })}
          aria-label={t("workbench.breadcrumb.backTo", { name: parentSegment.name })}
          className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-amber-300"
        >
          <ArrowLeft className="h-3 w-3" />
        </button>
      )}

      {/* breadcrumb trail - section */}
      <Breadcrumb className="flex-1">
        <BreadcrumbList className="h-4 flex-nowrap gap-1 text-[10px]">
          {hasActiveMix ? (
            <>
              {isInsideGameDir && (
                <>
                  <BreadcrumbItem>
                    <span className="inline-flex items-center gap-1 truncate text-zinc-500">
                      <FolderOpen className="h-2.5 w-2.5 shrink-0 text-emerald-400/80" />
                      {t("workbench.breadcrumb.gameFolder")}
                    </span>
                  </BreadcrumbItem>
                  <BreadcrumbSeparator />
                </>
              )}

              {navigationStack.map((segment, stackIndex) => {
                const isCurrent = stackIndex === navigationStack.length - 1;
                return (
                  <Fragment key={`${segment.mixId}-${stackIndex}`}>
                    {stackIndex > 0 && <BreadcrumbSeparator />}
                    <BreadcrumbItem>
                      {isCurrent ? (
                        <BreadcrumbPage className="text-amber-300">{segment.name}</BreadcrumbPage>
                      ) : (
                        <BreadcrumbLink
                          href="#"
                          onClick={(event) => {
                            event.preventDefault();
                            navigateToStackIndex(stackIndex);
                          }}
                        >
                          {segment.name}
                        </BreadcrumbLink>
                      )}
                    </BreadcrumbItem>
                  </Fragment>
                );
              })}
            </>
          ) : (
            <>
              <BreadcrumbItem>
                <span className="text-zinc-500">{t("workbench.breadcrumb.workbench")}</span>
              </BreadcrumbItem>
              <BreadcrumbSeparator />
              {isModProjectTab && modProject ? (
                <>
                  <BreadcrumbItem>
                    <span className="text-zinc-500">{t("workbench.breadcrumb.modProject")}</span>
                  </BreadcrumbItem>
                  <BreadcrumbSeparator />
                  <BreadcrumbItem>
                    <BreadcrumbPage className="text-amber-300">
                      {modProject.manifest.name}
                    </BreadcrumbPage>
                  </BreadcrumbItem>
                </>
              ) : (
                <BreadcrumbItem>
                  <BreadcrumbPage>{resolvedActiveTabTitle}</BreadcrumbPage>
                </BreadcrumbItem>
              )}
            </>
          )}
        </BreadcrumbList>
      </Breadcrumb>
    </div>
  );
}
