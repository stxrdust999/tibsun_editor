import { create } from "zustand";
import type { IniDiagnosticDto } from "../types/ipc";

/** Target location requested when jumping from the Problems panel to an INI line. */
export interface DiagnosticJumpTarget {
  iniId: number;
  line: number;
}

interface DiagnosticsState {
  diagnostics: IniDiagnosticDto[];
  isValidating: boolean;
  pendingJumpTarget: DiagnosticJumpTarget | null;
  setIsValidating: (isValidating: boolean) => void;
  setDiagnostics: (file: string, items: IniDiagnosticDto[]) => void;
  clearForFile: (file: string) => void;
  requestJumpToLine: (iniId: number, line: number) => void;
  clearJumpTarget: () => void;
}

/**
 * Global store holding cross-file INI validation diagnostics and line-jump requests
 * shared between the `BottomPanel` Problems tab and `IniEditor`.
 */
export const useDiagnosticsStore = create<DiagnosticsState>((set) => ({
  diagnostics: [],
  isValidating: false,
  pendingJumpTarget: null,

  setIsValidating: (isValidating) => set({ isValidating }),

  setDiagnostics: (file, items) => {
    const normalizedFile = file.toLowerCase();
    set((state) => ({
      diagnostics: [
        ...state.diagnostics.filter((entry) => entry.file.toLowerCase() !== normalizedFile),
        ...items,
      ],
    }));
  },

  clearForFile: (file) => {
    const normalizedFile = file.toLowerCase();
    set((state) => ({
      diagnostics: state.diagnostics.filter(
        (entry) => entry.file.toLowerCase() !== normalizedFile,
      ),
    }));
  },

  requestJumpToLine: (iniId, line) => {
    set({ pendingJumpTarget: { iniId, line } });
  },

  clearJumpTarget: () => set({ pendingJumpTarget: null }),
}));
