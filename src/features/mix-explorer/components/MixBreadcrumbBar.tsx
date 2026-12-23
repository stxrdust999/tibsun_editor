import {
  Archive,
  ArrowLeft,
  ChevronRight,
  FolderDown,
  Lock,
  ShieldCheck,
} from "lucide-react";
import type { MixBreadcrumbItem } from "../../../stores/useMixStore";

interface MixBreadcrumbBarProps {
  navigationStack: MixBreadcrumbItem[];
  isEncrypted: boolean;
  hasChecksum: boolean;
  nestedMixCount: number;
  isBusy: boolean;
  onNavigateToIndex: (stackIndex: number) => void;
  onExtractAll: () => void;
}

/**
 * Dedicated two-row navigation header for the active MIX archive.
 * - Top row provides an explicit Back button and full clickable breadcrumb trail with nesting depth badge.
 * - Bottom row surfaces archive flags (`ENC`, `SHA1`), nested sub-MIX count, and the Extract All action.
 */
export function MixBreadcrumbBar({
  navigationStack,
  isEncrypted,
  hasChecksum,
  nestedMixCount,
  isBusy,
  onNavigateToIndex,
  onExtractAll,
}: MixBreadcrumbBarProps) {
  const isNested = navigationStack.length > 1;
  const parentSegment = isNested ? navigationStack[navigationStack.length - 2] : null;

  return (
    <div className="border-b border-zinc-800 bg-zinc-900/80">
      {/* breadcrumb trail - section */}
      <div className="flex items-center gap-1.5 border-b border-zinc-800/70 px-2 py-1.5">
        {/* back navigation - action */}
        <button
          type="button"
          onClick={() => {
            if (isNested) onNavigateToIndex(navigationStack.length - 2);
          }}
          disabled={!isNested || isBusy}
          title={parentSegment ? `Voltar para ${parentSegment.name}` : "No arquivo raiz"}
          aria-label={parentSegment ? `Voltar para ${parentSegment.name}` : "No arquivo raiz"}
          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded border border-zinc-700/80 bg-zinc-800 text-zinc-200 transition-colors hover:border-amber-500/60 hover:bg-zinc-700 hover:text-amber-300 disabled:cursor-not-allowed disabled:border-zinc-800 disabled:bg-zinc-900 disabled:text-zinc-600"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
        </button>

        <nav
          aria-label="Navegação de arquivos MIX"
          className="flex min-w-0 flex-1 flex-wrap items-center gap-1 text-[11px]"
        >
          {navigationStack.map((segment, stackIndex) => {
            const isRoot = stackIndex === 0;
            const isCurrent = stackIndex === navigationStack.length - 1;

            return (
              <span
                key={`${segment.mixId}-${stackIndex}`}
                className="flex min-w-0 items-center gap-1"
              >
                {!isRoot && <ChevronRight className="h-3 w-3 shrink-0 text-zinc-600" />}

                <button
                  type="button"
                  onClick={() => onNavigateToIndex(stackIndex)}
                  disabled={isCurrent}
                  title={isCurrent ? segment.name : `Ir para ${segment.name}`}
                  className={`inline-flex max-w-[140px] items-center gap-1 rounded px-1.5 py-0.5 transition-colors ${
                    isCurrent
                      ? "border border-amber-500/40 bg-amber-500/15 font-semibold text-amber-300"
                      : "border border-zinc-700/70 bg-zinc-800/80 text-zinc-300 hover:border-amber-500/50 hover:bg-zinc-700 hover:text-zinc-100"
                  }`}
                >
                  {isRoot && (
                    <Archive
                      className={`h-3 w-3 shrink-0 ${
                        isCurrent ? "text-amber-400" : "text-sky-400"
                      }`}
                    />
                  )}
                  <span className="truncate">{segment.name}</span>
                </button>
              </span>
            );
          })}

          {isNested && (
            <span
              title={`Profundidade atual: nível ${navigationStack.length}`}
              className="ml-auto shrink-0 rounded bg-sky-500/15 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-sky-300"
            >
              Nível {navigationStack.length}
            </span>
          )}
        </nav>
      </div>

      {/* active archive status & actions - section */}
      <div className="flex items-center justify-between gap-2 px-2.5 py-1">
        <div className="flex min-w-0 items-center gap-1.5">
          {isEncrypted && (
            <span
              title="Cabeçalho criptografado com Blowfish"
              className="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1 py-0.5 font-mono text-[9px] font-semibold text-amber-300"
            >
              <Lock className="h-2.5 w-2.5" />
              ENC
            </span>
          )}
          {hasChecksum && (
            <span
              title="Checksum SHA-1 presente"
              className="inline-flex items-center gap-0.5 rounded bg-emerald-500/15 px-1 py-0.5 font-mono text-[9px] font-semibold text-emerald-300"
            >
              <ShieldCheck className="h-2.5 w-2.5" />
              SHA1
            </span>
          )}
          <span className="truncate text-[10px] text-zinc-400">
            {nestedMixCount > 0
              ? `${nestedMixCount} sub-MIX`
              : isNested
                ? "MIX aninhado"
                : "Arquivo raiz"}
          </span>
        </div>

        <button
          type="button"
          onClick={onExtractAll}
          disabled={isBusy}
          title="Extrair todos os arquivos deste MIX"
          className="inline-flex shrink-0 items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-1.5 py-0.5 text-[10px] font-medium text-zinc-200 hover:bg-zinc-700 disabled:opacity-50"
        >
          <FolderDown className="h-3 w-3 text-sky-400" />
          <span>Extrair tudo</span>
        </button>
      </div>
    </div>
  );
}
