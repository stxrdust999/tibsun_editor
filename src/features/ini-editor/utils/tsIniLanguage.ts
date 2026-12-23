import { HighlightStyle, StreamLanguage } from "@codemirror/language";
import type { StringStream } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import { tags } from "@lezer/highlight";
import type { IniSectionDto } from "../../../types/ipc";

/** Line-scoped parser state for the Tiberian Sun INI CodeMirror stream grammar. */
interface TsIniParserState {
  afterEquals: boolean;
}

/** INI keys whose values reference SHP sprites that can be opened directly via `Ctrl+Click`. */
const SHP_ASSET_KEYS: ReadonlySet<string> = new Set([
  "image",
  "cameo",
  "buildup",
  "activeanim",
  "activeanimtwo",
  "activeanimthree",
]);

/** Resolved navigation target produced by `Ctrl+Click` inside an INI line. */
export type IniCtrlClickTarget =
  | { kind: "asset"; assetName: string }
  | { kind: "section"; section: IniSectionDto };

/**
 * Custom CodeMirror 6 `StreamLanguage` for Tiberian Sun INI files (`rules.ini`, `art.ini`, `ai.ini`).
 * Recognizes `[Section]` headers, key names, `=`/`+=` operators, booleans, numbers, strings, and `;` comments.
 */
export const tsIniLanguage = StreamLanguage.define<TsIniParserState>({
  name: "ts-ini",

  startState: (): TsIniParserState => ({
    afterEquals: false,
  }),

  token(stream: StringStream, state: TsIniParserState): string | null {
    if (stream.sol()) state.afterEquals = false;

    if (stream.eatSpace()) return null;

    if (stream.peek() === ";") {
      stream.skipToEnd();
      return "comment";
    }

    if (!state.afterEquals && stream.peek() === "[") {
      stream.next();
      while (!stream.eol()) {
        const currentChar = stream.next();
        if (currentChar === "]") break;
      }
      return "heading";
    }

    if (!state.afterEquals) {
      if (stream.match("+=") || stream.match("=")) {
        state.afterEquals = true;
        return "operator";
      }

      if (stream.match(/^[^=+;\r\n]+/) || stream.match(/^\+(?!=)/)) return "propertyName";
      stream.next();
      return null;
    }

    if (stream.peek() === ",") {
      stream.next();
      return "punctuation";
    }

    if (stream.match(/^(?:yes|no|true|false)(?=$|[\s,;])/i)) return "bool";

    if (stream.match(/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)%?(?=$|[\s,;])/)) return "number";

    stream.match(/^[^,;\r\n]+/);
    return "string";
  },
});

/** Industrial dark syntax highlight palette tailored to Tiberian Sun INI tokens. */
export const tsIniHighlightStyle = HighlightStyle.define([
  { tag: tags.heading, color: "#fbbf24", fontWeight: "700" },
  { tag: tags.propertyName, color: "#7dd3fc" },
  { tag: tags.operator, color: "#f59e0b", fontWeight: "600" },
  { tag: tags.number, color: "#a7f3d0" },
  { tag: tags.bool, color: "#c4b5fd", fontWeight: "600" },
  { tag: tags.string, color: "#e4e4e7" },
  { tag: tags.punctuation, color: "#71717a" },
  { tag: tags.comment, color: "#71717a", fontStyle: "italic" },
]);

/** Dark industrial CodeMirror 6 theme aligned with the `bg-zinc-950` / `bg-zinc-900` workbench shell. */
export const tsIniEditorTheme = EditorView.theme(
  {
    "&": {
      height: "100%",
      backgroundColor: "#09090b",
      color: "#e4e4e7",
      fontSize: "13px",
      fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
    },
    ".cm-scroller": {
      overflow: "auto",
      lineHeight: "1.55",
      fontFamily: "inherit",
    },
    ".cm-content": {
      padding: "10px 0",
      caretColor: "#fbbf24",
    },
    ".cm-cursor, .cm-dropCursor": {
      borderLeftColor: "#fbbf24",
      borderLeftWidth: "2px",
    },
    ".cm-gutters": {
      backgroundColor: "#09090b",
      color: "#52525b",
      borderRight: "1px solid #27272a",
      userSelect: "none",
    },
    ".cm-activeLineGutter": {
      backgroundColor: "#18181b",
      color: "#fbbf24",
    },
    ".cm-activeLine": {
      backgroundColor: "rgba(39, 39, 42, 0.45)",
    },
    "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection": {
      backgroundColor: "rgba(245, 158, 11, 0.24)",
    },
    ".cm-selectionMatch": {
      backgroundColor: "rgba(251, 191, 36, 0.16)",
      outline: "1px solid rgba(251, 191, 36, 0.35)",
    },
    ".cm-panels": {
      backgroundColor: "#18181b",
      color: "#e4e4e7",
      borderColor: "#27272a",
    },
    ".cm-panels.cm-panels-top": {
      borderBottom: "1px solid #27272a",
    },
    ".cm-panels.cm-panels-bottom": {
      borderTop: "1px solid #27272a",
    },
    ".cm-search": {
      fontSize: "12px",
      padding: "6px 10px",
    },
    ".cm-textfield": {
      backgroundColor: "#09090b",
      color: "#f4f4f5",
      border: "1px solid #3f3f46",
      borderRadius: "4px",
      padding: "2px 6px",
    },
    ".cm-button": {
      backgroundImage: "none",
      backgroundColor: "#27272a",
      color: "#e4e4e7",
      border: "1px solid #3f3f46",
      borderRadius: "4px",
      padding: "2px 8px",
      cursor: "pointer",
    },
    ".cm-button:hover": {
      backgroundColor: "#3f3f46",
    },
    ".cm-tooltip": {
      backgroundColor: "#18181b",
      border: "1px solid #3f3f46",
      borderRadius: "6px",
      color: "#f4f4f5",
      boxShadow: "0 10px 25px rgba(0, 0, 0, 0.5)",
    },
    ".cm-tooltip-lint": {
      maxWidth: "460px",
      padding: "4px",
    },
    ".cm-diagnostic": {
      padding: "6px 8px",
      fontSize: "12px",
      lineHeight: "1.45",
      borderLeftWidth: "3px",
      borderLeftStyle: "solid",
    },
    ".cm-diagnostic-error": {
      borderLeftColor: "#ef4444",
      backgroundColor: "rgba(127, 29, 29, 0.25)",
    },
    ".cm-diagnostic-warning": {
      borderLeftColor: "#f59e0b",
      backgroundColor: "rgba(120, 53, 15, 0.25)",
    },
    ".cm-diagnostic-info": {
      borderLeftColor: "#38bdf8",
      backgroundColor: "rgba(12, 74, 110, 0.25)",
    },
    ".cm-lintRange-error": {
      backgroundImage: "none",
      textDecoration: "underline wavy #ef4444",
      textUnderlineOffset: "3px",
    },
    ".cm-lintRange-warning": {
      backgroundImage: "none",
      textDecoration: "underline wavy #f59e0b",
      textUnderlineOffset: "3px",
    },
    ".cm-lintRange-info": {
      backgroundImage: "none",
      textDecoration: "underline wavy #38bdf8",
      textUnderlineOffset: "3px",
    },
    ".cm-lint-marker-error": {
      content: "''",
    },
    ".cm-gutter-lint": {
      width: "16px",
    },
  },
  { dark: true },
);

/**
 * Extracts the comma-delimited token located at `offsetInValue` inside a trimmed INI value string.
 */
function extractValueTokenAtOffset(rawValue: string, offsetInValue: number): string {
  if (rawValue.length === 0) return "";

  const clampedOffset = Math.max(0, Math.min(rawValue.length, offsetInValue));
  let tokenStart = rawValue.lastIndexOf(",", Math.max(0, clampedOffset - 1)) + 1;
  let tokenEnd = rawValue.indexOf(",", clampedOffset);
  if (tokenEnd === -1) tokenEnd = rawValue.length;

  /** Handles clicking directly on a comma by falling back to the segment right after it. */
  if (rawValue[clampedOffset] === "," && clampedOffset + 1 < rawValue.length) {
    tokenStart = clampedOffset + 1;
    const nextComma = rawValue.indexOf(",", tokenStart);
    tokenEnd = nextComma === -1 ? rawValue.length : nextComma;
  }

  return rawValue.slice(tokenStart, tokenEnd).trim();
}

/**
 * Resolves a `Ctrl+Click` position on an INI line into either a VFS SHP asset reference
 * (for `Image`, `Cameo`, `Buildup`, `ActiveAnim*`) or an in-file `[Section]` jump target.
 */
export function resolveCtrlClickTarget(
  lineText: string,
  columnOffset: number,
  sections: readonly IniSectionDto[],
): IniCtrlClickTarget | null {
  const commentIndex = lineText.indexOf(";");
  const codePart = commentIndex === -1 ? lineText : lineText.slice(0, commentIndex);
  if (columnOffset > codePart.length) return null;

  const equalsIndex = codePart.indexOf("=");
  if (equalsIndex === -1 || columnOffset <= equalsIndex) return null;

  const rawKey = codePart.slice(0, equalsIndex).replace(/\+$/, "").trim();
  const rawValue = codePart.slice(equalsIndex + 1);
  if (!rawKey || !rawValue.trim()) return null;

  const valueStartOffset = equalsIndex + 1;
  const clickedToken = extractValueTokenAtOffset(rawValue, columnOffset - valueStartOffset);
  if (!clickedToken) return null;

  const normalizedKey = rawKey.toLowerCase();
  if (SHP_ASSET_KEYS.has(normalizedKey)) return { kind: "asset", assetName: clickedToken };

  const normalizedToken = clickedToken.toLowerCase();
  const matchedSection = sections.find(
    (section) => section.name.toLowerCase() === normalizedToken,
  );
  if (matchedSection) return { kind: "section", section: matchedSection };

  return null;
}
