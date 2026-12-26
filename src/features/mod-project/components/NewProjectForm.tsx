import { useEffect, useState } from "react";
import { FolderOpen, Loader2, PlusCircle } from "lucide-react";
import { openDirectoryDialog } from "../../../services/tauri/commands";
import { useGameStore } from "../../../stores/useGameStore";
import { useModProjectStore } from "../../../stores/useModProjectStore";
import type { ModIniMode } from "../../../types/ipc";

/**
 * Interactive form for scaffolding a new Tiberian Sun mod project (`tibsun.mod.toml`),
 * pre-filling the active game directory from `useGameStore` when available.
 */
export function NewProjectForm() {
  const configuredGameDir = useGameStore((state) => state.gameDir);
  const initProject = useModProjectStore((state) => state.initProject);
  const isLoading = useModProjectStore((state) => state.isLoading);

  const [name, setName] = useState("Meu Mod TS");
  const [projectDir, setProjectDir] = useState("");
  const [gameDir, setGameDir] = useState(configuredGameDir ?? "");
  const [targetMix, setTargetMix] = useState("expand02.mix");
  const [iniMode, setIniMode] = useState<ModIniMode>("merge");
  const [validationError, setValidationError] = useState<string | null>(null);

  /** Keeps `gameDir` pre-filled when the user configures the game folder while the form is empty. */
  useEffect(() => {
    if (!gameDir && configuredGameDir) setGameDir(configuredGameDir);
  }, [configuredGameDir, gameDir]);

  const handleBrowseProjectDir = async (): Promise<void> => {
    const selected = await openDirectoryDialog({
      title: "Escolher diretório de destino do Projeto de Mod",
      defaultPath: projectDir || undefined,
    });
    if (selected) {
      setProjectDir(selected);
      setValidationError(null);
    }
  };

  const handleBrowseGameDir = async (): Promise<void> => {
    const selected = await openDirectoryDialog({
      title: "Escolher pasta de instalação do Tiberian Sun / Firestorm",
      defaultPath: gameDir || configuredGameDir || undefined,
    });
    if (selected) setGameDir(selected);
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const trimmedName = name.trim();
    const trimmedDir = projectDir.trim();

    if (!trimmedName) {
      setValidationError("Informe um nome para o projeto de mod.");
      return;
    }
    if (!trimmedDir) {
      setValidationError("Selecione o diretório de destino para criar o projeto.");
      return;
    }

    setValidationError(null);
    await initProject({
      projectDir: trimmedDir,
      name: trimmedName,
      gameDir: gameDir.trim() ? gameDir.trim() : null,
      targetMix: targetMix.trim() ? targetMix.trim() : null,
      iniMode,
    });
  };

  return (
    <form onSubmit={(event) => void handleSubmit(event)} className="space-y-3 text-xs">
      {/* mod name - field */}
      <label className="block">
        <span className="mb-1 block font-medium text-zinc-300">Nome do Mod</span>
        <input
          type="text"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Ex.: Tiberian Sun Enhanced"
          className="w-full rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-zinc-100 outline-none focus:border-amber-500"
        />
      </label>

      {/* project destination directory - field */}
      <div>
        <span className="mb-1 block font-medium text-zinc-300">Diretório do Projeto</span>
        <div className="flex gap-1.5">
          <input
            type="text"
            value={projectDir}
            onChange={(event) => setProjectDir(event.target.value)}
            placeholder="C:\Mods\meu-mod-ts"
            className="min-w-0 flex-1 rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 font-mono text-[11px] text-zinc-100 outline-none focus:border-amber-500"
          />
          <button
            type="button"
            onClick={() => void handleBrowseProjectDir()}
            className="inline-flex shrink-0 items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-zinc-200 transition-colors hover:bg-zinc-700"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            <span>Pasta...</span>
          </button>
        </div>
      </div>

      {/* target game directory - field */}
      <div>
        <span className="mb-1 block font-medium text-zinc-300">
          Pasta do Jogo (`game_dir`)
          <span className="ml-1.5 font-normal text-zinc-500">(opcional)</span>
        </span>
        <div className="flex gap-1.5">
          <input
            type="text"
            value={gameDir}
            onChange={(event) => setGameDir(event.target.value)}
            placeholder="Pré-preenchido da pasta do TS configurada"
            className="min-w-0 flex-1 rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 font-mono text-[11px] text-zinc-100 outline-none focus:border-amber-500"
          />
          <button
            type="button"
            onClick={() => void handleBrowseGameDir()}
            className="inline-flex shrink-0 items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-zinc-200 transition-colors hover:bg-zinc-700"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            <span>Pasta...</span>
          </button>
        </div>
      </div>

      {/* target mix - field */}
      <label className="block">
        <span className="mb-1 block font-medium text-zinc-300">MIX Alvo (`target_mix`)</span>
        <input
          type="text"
          value={targetMix}
          onChange={(event) => setTargetMix(event.target.value)}
          placeholder="expand02.mix"
          className="w-full rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 font-mono text-[11px] text-zinc-100 outline-none focus:border-amber-500"
        />
      </label>

      {/* ini mode selector - section */}
      <div>
        <span className="mb-1.5 block font-medium text-zinc-300">Modo INI</span>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setIniMode("merge")}
            className={`rounded border px-2.5 py-2 text-left transition-colors ${
              iniMode === "merge"
                ? "border-amber-500/60 bg-amber-500/15 text-amber-200"
                : "border-zinc-800 bg-zinc-950/70 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
            }`}
          >
            <div className="font-semibold">Merge (Delta)</div>
            <div className="mt-0.5 text-[10px] opacity-80">
              Aplica apenas alterações sobre o INI base do jogo.
            </div>
          </button>

          <button
            type="button"
            onClick={() => setIniMode("override")}
            className={`rounded border px-2.5 py-2 text-left transition-colors ${
              iniMode === "override"
                ? "border-amber-500/60 bg-amber-500/15 text-amber-200"
                : "border-zinc-800 bg-zinc-950/70 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
            }`}
          >
            <div className="font-semibold">Override (Completo)</div>
            <div className="mt-0.5 text-[10px] opacity-80">
              Substitui o arquivo INI inteiro pelo do projeto.
            </div>
          </button>
        </div>
      </div>

      {validationError && (
        <div className="rounded border border-red-500/40 bg-red-500/10 px-2.5 py-1.5 text-[11px] text-red-300">
          {validationError}
        </div>
      )}

      {/* submit - action */}
      <button
        type="submit"
        disabled={isLoading}
        className="flex w-full items-center justify-center gap-1.5 rounded bg-amber-500 px-3 py-2 text-xs font-semibold text-zinc-950 transition-colors hover:bg-amber-400 disabled:opacity-50"
      >
        {isLoading ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <PlusCircle className="h-3.5 w-3.5" />
        )}
        <span>Criar Projeto de Mod</span>
      </button>
    </form>
  );
}
