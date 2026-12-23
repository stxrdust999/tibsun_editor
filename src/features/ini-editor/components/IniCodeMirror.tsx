import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { syntaxHighlighting } from "@codemirror/language";
import { lintGutter, setDiagnostics } from "@codemirror/lint";
import type { Diagnostic } from "@codemirror/lint";
import { highlightSelectionMatches, searchKeymap } from "@codemirror/search";
import { EditorState } from "@codemirror/state";
import {
  EditorView,
  crosshairCursor,
  drawSelection,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  rectangularSelection,
} from "@codemirror/view";
import { useEffect, useRef } from "react";
import type { IniDiagnosticDto, IniSectionDto } from "../../../types/ipc";
import {
  resolveCtrlClickTarget,
  tsIniEditorTheme,
  tsIniHighlightStyle,
  tsIniLanguage,
} from "../utils/tsIniLanguage";

/** Request payload used to scroll and focus a specific 1-based line in the editor. */
export interface IniJumpRequest {
  line: number;
  /** Monotonic counter ensuring repeated jumps to the same line still trigger scrolling. */
  token: number;
}

/** Props for the CodeMirror 6 Tiberian Sun INI editor surface. */
export interface IniCodeMirrorProps {
  content: string;
  diagnostics: readonly IniDiagnosticDto[];
  sections: readonly IniSectionDto[];
  jumpRequest: IniJumpRequest | null;
  onChange: (nextContent: string) => void;
  onSave: () => void;
  onOpenAsset: (assetName: string) => void;
  onJumpToSection: (section: IniSectionDto) => void;
}

/**
 * Converts backend `IniDiagnosticDto` entries into CodeMirror 6 lint diagnostics
 * anchored to the non-whitespace span of each reported 1-based line.
 */
function buildCodeMirrorDiagnostics(
  view: EditorView,
  diagnostics: readonly IniDiagnosticDto[],
): Diagnostic[] {
  const { doc } = view.state;
  if (doc.lines === 0) return [];

  const result: Diagnostic[] = [];

  for (const item of diagnostics) {
    const clampedLine = Math.max(1, Math.min(doc.lines, item.line));
    const lineInfo = doc.line(clampedLine);
    const trimmedStartOffset = lineInfo.text.search(/\S/);
    const from = trimmedStartOffset === -1 ? lineInfo.from : lineInfo.from + trimmedStartOffset;
    const to = Math.max(from, lineInfo.to);

    const contextPrefix = item.section
      ? `[${item.section}]${item.key ? ` ${item.key}` : ""}`
      : item.key;
    const formattedMessage = contextPrefix
      ? `${contextPrefix} — ${item.message}`
      : item.message;

    result.push({
      from,
      to,
      severity: item.severity,
      source: item.code,
      message: formattedMessage,
    });
  }

  return result;
}

/**
 * CodeMirror 6 editor tailored for Tiberian Sun INI files.
 * - Provides custom INI syntax highlighting, industrial dark theme, and `Ctrl+F`/`Ctrl+S` bindings.
 * - Renders live cross-file and Frame Budget diagnostics inline via `@codemirror/lint`.
 * - Supports `Ctrl+Click` Go-to-Asset (`Image`, `Cameo`, `Buildup`, `ActiveAnim*`) and Go-to-Section.
 */
export function IniCodeMirror({
  content,
  diagnostics,
  sections,
  jumpRequest,
  onChange,
  onSave,
  onOpenAsset,
  onJumpToSection,
}: IniCodeMirrorProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const isApplyingExternalRef = useRef(false);

  const onChangeRef = useRef(onChange);
  const onSaveRef = useRef(onSave);
  const onOpenAssetRef = useRef(onOpenAsset);
  const onJumpToSectionRef = useRef(onJumpToSection);
  const sectionsRef = useRef(sections);

  onChangeRef.current = onChange;
  onSaveRef.current = onSave;
  onOpenAssetRef.current = onOpenAsset;
  onJumpToSectionRef.current = onJumpToSection;
  sectionsRef.current = sections;

  /** Mounts the CodeMirror 6 `EditorView` once per component instance and tears it down on unmount. */
  useEffect(() => {
    const hostElement = containerRef.current;
    if (!hostElement) return;

    const saveKeymap = keymap.of([
      {
        key: "Mod-s",
        run: () => {
          onSaveRef.current();
          return true;
        },
      },
    ]);

    const ctrlClickHandler = EditorView.domEventHandlers({
      mousedown: (event, view) => {
        if (!(event.ctrlKey || event.metaKey) || event.button !== 0) return false;

        const position = view.posAtCoords({ x: event.clientX, y: event.clientY });
        if (position === null) return false;

        const lineInfo = view.state.doc.lineAt(position);
        const target = resolveCtrlClickTarget(
          lineInfo.text,
          position - lineInfo.from,
          sectionsRef.current,
        );
        if (!target) return false;

        event.preventDefault();
        if (target.kind === "asset") onOpenAssetRef.current(target.assetName);
        else onJumpToSectionRef.current(target.section);

        return true;
      },
    });

    const updateListener = EditorView.updateListener.of((update) => {
      if (!update.docChanged || isApplyingExternalRef.current) return;
      onChangeRef.current(update.state.doc.toString());
    });

    const state = EditorState.create({
      doc: content,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightSpecialChars(),
        history(),
        drawSelection(),
        rectangularSelection(),
        crosshairCursor(),
        highlightActiveLine(),
        highlightSelectionMatches(),
        lintGutter(),
        tsIniLanguage,
        syntaxHighlighting(tsIniHighlightStyle),
        tsIniEditorTheme,
        saveKeymap,
        keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap]),
        ctrlClickHandler,
        updateListener,
      ],
    });

    const editorView = new EditorView({
      state,
      parent: hostElement,
    });
    viewRef.current = editorView;

    return () => {
      editorView.destroy();
      viewRef.current = null;
    };
  }, []);

  /** Synchronizes external content replacements into CodeMirror without echoing `onChange`. */
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;

    const currentText = view.state.doc.toString();
    if (currentText === content) return;

    isApplyingExternalRef.current = true;
    view.dispatch({
      changes: { from: 0, to: currentText.length, insert: content },
    });
    isApplyingExternalRef.current = false;
  }, [content]);

  /** Pushes updated backend INI diagnostics into the `@codemirror/lint` overlay and gutter. */
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;

    const cmDiagnostics = buildCodeMirrorDiagnostics(view, diagnostics);
    view.dispatch(setDiagnostics(view.state, cmDiagnostics));
  }, [diagnostics, content]);

  /** Scrolls and focuses the editor whenever an outline click or Problems panel jump arrives. */
  useEffect(() => {
    const view = viewRef.current;
    if (!view || !jumpRequest) return;

    const clampedLine = Math.max(1, Math.min(view.state.doc.lines, jumpRequest.line));
    const lineInfo = view.state.doc.line(clampedLine);

    view.dispatch({
      selection: { anchor: lineInfo.from },
      effects: EditorView.scrollIntoView(lineInfo.from, { y: "center" }),
    });
    view.focus();
  }, [jumpRequest]);

  return (
    <div
      ref={containerRef}
      className="min-h-0 flex-1 overflow-hidden bg-zinc-950"
      aria-label="Editor de código INI"
    />
  );
}
