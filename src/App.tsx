import { Layers } from "lucide-react";
import "./App.css";

/**
 * Componente raiz do TibSun Editor.
 * Renderiza o shell inicial do workbench enquanto os estúdios especializados são implementados.
 */
function App() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-zinc-950 p-8 text-zinc-100">
      {/* header - workbench */}
      <div className="flex flex-col items-center gap-4 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900">
          <Layers className="h-6 w-6 text-amber-400" />
        </div>
        <h1 className="text-2xl font-semibold tracking-tight">TibSun Editor</h1>
        <p className="max-w-md text-sm text-zinc-400">
          Workbench desktop para assets e mods de Command &amp; Conquer: Tiberian Sun / Firestorm.
        </p>
      </div>
    </main>
  );
}

export default App;
