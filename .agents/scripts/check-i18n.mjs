import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const LOCALES_ROOT = path.join(REPO_ROOT, "src", "i18n", "locales");
const PRIMARY_LOCALE = "pt-BR";
const SECONDARY_LOCALES = ["en-US"];

const UI_TEXT_ATTRIBUTES = new Set([
  "title",
  "placeholder",
  "aria-label",
  "alt",
  "label",
]);

/** Canonical Tiberian Sun / technical tokens allowed untranslated across locales. */
const CANONICAL_TOKENS = new Set([
  "MIX",
  "SHP",
  "PAL",
  "VXL",
  "HVA",
  "TMP",
  "INI",
  "LMD",
  "VFS",
  "Auto-PAL",
  "Cameo",
  "Remap",
  "Buildup",
  "RGBA",
  "RGB",
  "FPS",
  "OK",
  "ON",
  "OFF",
  "ID",
  "X",
  "Y",
  "Z",
  "px",
  "ms",
  "KB",
  "MB",
  "SHA-1",
  "SHA1",
  "ENC",
  "DIR",
  "Del",
  "JSON",
  "CSV",
  "PNG",
  "MCP",
  "TS",
  "GDI",
  "Nod",
  "Tiberian Sun",
  "Firestorm",
  "Westwood",
  "tibsun.mod.toml",
  "pt-BR",
  "en-US",
]);

/** Reads hook stdin payload synchronously as parsed JSON. */
function readHookInput() {
  try {
    const raw = fs.readFileSync(0, "utf8").trim();
    if (!raw) return {};
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

/** Writes the Stop hook JSON response to stdout and exits cleanly. */
function writeHookOutput(payload) {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
}

/** Loads the workspace TypeScript compiler module for AST parsing and type-checking. */
function loadTypeScript() {
  const requireFromRepo = createRequire(path.join(REPO_ROOT, "package.json"));
  return requireFromRepo("typescript");
}

/** Returns relative workspace paths of modified or untracked files under `src/`. */
function getChangedSourceFiles() {
  try {
    const output = execFileSync(
      "git",
      ["status", "--porcelain", "--", "src/"],
      { cwd: REPO_ROOT, encoding: "utf8" },
    );

    const changedFiles = [];
    for (const rawLine of output.split(/\r?\n/)) {
      if (rawLine.length < 4) continue;
      const statusCode = rawLine.slice(0, 2);
      if (statusCode.includes("D")) continue;

      let relativePath = rawLine.slice(3).trim();
      const renameArrowIndex = relativePath.indexOf(" -> ");
      if (renameArrowIndex !== -1) relativePath = relativePath.slice(renameArrowIndex + 4).trim();
      relativePath = relativePath.replace(/^"|"$/g, "");

      if (relativePath) changedFiles.push(relativePath);
    }

    return changedFiles;
  } catch {
    return [];
  }
}

/** Extracts flat dot-path string entries from a locale TypeScript module via AST. */
function extractLocaleEntries(ts, filePath) {
  const sourceText = fs.readFileSync(filePath, "utf8");
  const sourceFile = ts.createSourceFile(filePath, sourceText, ts.ScriptTarget.Latest, true);
  const entries = new Map();

  function unwrapExpression(expression) {
    if (ts.isAsExpression(expression) || ts.isSatisfiesExpression(expression) || ts.isParenthesizedExpression(expression)) {
      return unwrapExpression(expression.expression);
    }
    return expression;
  }

  function visitObjectLiteral(objectNode, prefix) {
    for (const property of objectNode.properties) {
      if (!ts.isPropertyAssignment(property)) continue;
      const propertyName = ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)
        ? property.name.text
        : null;
      if (!propertyName) continue;

      const fullKey = prefix ? `${prefix}.${propertyName}` : propertyName;
      const valueNode = unwrapExpression(property.initializer);

      if (ts.isObjectLiteralExpression(valueNode)) {
        visitObjectLiteral(valueNode, fullKey);
      } else if (ts.isStringLiteral(valueNode) || ts.isNoSubstitutionTemplateLiteral(valueNode)) {
        entries.set(fullKey, valueNode.text);
      }
    }
  }

  function visitNode(node) {
    if (ts.isVariableDeclaration(node) && node.initializer) {
      const unwrapped = unwrapExpression(node.initializer);
      if (ts.isObjectLiteralExpression(unwrapped)) visitObjectLiteral(unwrapped, "");
    }
    ts.forEachChild(node, visitNode);
  }

  visitNode(sourceFile);
  return entries;
}

/** Extracts sorted `{param}` interpolation placeholder names from a message template. */
function extractPlaceholders(template) {
  const matches = template.matchAll(/\{(\w+)\}/g);
  const names = new Set();
  for (const match of matches) names.add(match[1]);
  return Array.from(names).sort();
}

/** Validates file parity, key parity, empty values and `{param}` placeholder parity across locales. */
function validateLocaleParity(ts) {
  const issues = [];
  const primaryDir = path.join(LOCALES_ROOT, PRIMARY_LOCALE);
  if (!fs.existsSync(primaryDir)) return issues;

  const primaryFiles = fs
    .readdirSync(primaryDir)
    .filter((fileName) => fileName.endsWith(".ts") && fileName !== "index.ts")
    .sort();

  for (const secondaryLocale of SECONDARY_LOCALES) {
    const secondaryDir = path.join(LOCALES_ROOT, secondaryLocale);
    if (!fs.existsSync(secondaryDir)) {
      issues.push(`Diretório de locale ausente: src/i18n/locales/${secondaryLocale}`);
      continue;
    }

    const secondaryFiles = fs
      .readdirSync(secondaryDir)
      .filter((fileName) => fileName.endsWith(".ts") && fileName !== "index.ts")
      .sort();

    for (const fileName of primaryFiles) {
      if (!secondaryFiles.includes(fileName)) {
        issues.push(`Arquivo ausente em ${secondaryLocale}: src/i18n/locales/${secondaryLocale}/${fileName}`);
      }
    }

    for (const fileName of secondaryFiles) {
      if (!primaryFiles.includes(fileName)) {
        issues.push(`Arquivo ausente em ${PRIMARY_LOCALE}: src/i18n/locales/${PRIMARY_LOCALE}/${fileName}`);
      }
    }

    for (const fileName of primaryFiles) {
      if (!secondaryFiles.includes(fileName)) continue;

      const primaryEntries = extractLocaleEntries(ts, path.join(primaryDir, fileName));
      const secondaryEntries = extractLocaleEntries(ts, path.join(secondaryDir, fileName));

      for (const [key, primaryValue] of primaryEntries.entries()) {
        if (!secondaryEntries.has(key)) {
          issues.push(`Chave ausente em ${secondaryLocale}/${fileName}: "${key}"`);
          continue;
        }

        const secondaryValue = secondaryEntries.get(key);
        if (primaryValue.trim().length === 0) {
          issues.push(`Valor vazio em ${PRIMARY_LOCALE}/${fileName}: "${key}"`);
        }
        if (secondaryValue.trim().length === 0) {
          issues.push(`Valor vazio em ${secondaryLocale}/${fileName}: "${key}"`);
        }

        const primaryPlaceholders = extractPlaceholders(primaryValue);
        const secondaryPlaceholders = extractPlaceholders(secondaryValue);
        if (primaryPlaceholders.join(",") !== secondaryPlaceholders.join(",")) {
          issues.push(
            `Placeholders divergentes em ${fileName} -> "${key}": ${PRIMARY_LOCALE}=[${primaryPlaceholders.join(", ")}] vs ${secondaryLocale}=[${secondaryPlaceholders.join(", ")}]`,
          );
        }
      }

      for (const key of secondaryEntries.keys()) {
        if (!primaryEntries.has(key)) {
          issues.push(`Chave extra em ${secondaryLocale}/${fileName} sem correspondente em ${PRIMARY_LOCALE}: "${key}"`);
        }
      }
    }
  }

  return issues;
}

/** Determines whether a raw JSX/attribute string looks like human-readable UI text. */
function isSuspiciousUiText(rawText) {
  const normalized = rawText.replace(/\s+/g, " ").trim();
  if (normalized.length < 2) return false;
  if (CANONICAL_TOKENS.has(normalized)) return false;

  // Ignore pure numbers, dimensions, shortcuts, extensions, paths and symbols.
  if (/^[\d\s.,:;!?+\-*/×xX%#()[\]{}<>|/\\=_~°&@"'`]+$/.test(normalized)) return false;
  if (/^(Ctrl|Alt|Shift|Cmd)(\+[A-Za-z0-9,./+-]+)+$/i.test(normalized)) return false;
  if (/^\.[a-z0-9]{2,5}$/i.test(normalized)) return false;
  if (/^https?:\/\//i.test(normalized)) return false;

  const words = normalized.match(/[A-Za-zÀ-ÖØ-öø-ÿ]{2,}/g);
  if (!words || words.length === 0) return false;

  const hasNonCanonicalWord = words.some((word) => !CANONICAL_TOKENS.has(word));
  return hasNonCanonicalWord;
}

/** Checks modified TypeScript/TSX files for explicit `any` and hardcoded JSX UI strings. */
function lintChangedSourceFiles(ts, changedFiles) {
  const explicitAnyIssues = [];
  const hardcodedTextWarnings = [];

  for (const relativePath of changedFiles) {
    if (!relativePath.endsWith(".ts") && !relativePath.endsWith(".tsx")) continue;
    const normalizedPath = relativePath.replace(/\\/g, "/");
    if (normalizedPath.startsWith("src/i18n/")) continue;

    const absolutePath = path.join(REPO_ROOT, relativePath);
    if (!fs.existsSync(absolutePath)) continue;

    const sourceText = fs.readFileSync(absolutePath, "utf8");
    const scriptKind = normalizedPath.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
    const sourceFile = ts.createSourceFile(absolutePath, sourceText, ts.ScriptTarget.Latest, true, scriptKind);

    const getLineNumber = (position) =>
      sourceFile.getLineAndCharacterOfPosition(position).line + 1;

    function visitNode(node) {
      if (node.kind === ts.SyntaxKind.AnyKeyword) {
        explicitAnyIssues.push(`${normalizedPath}:${getLineNumber(node.getStart(sourceFile))} — uso explícito de \`any\``);
      }

      if (normalizedPath.endsWith(".tsx")) {
        if (ts.isJsxText(node) && !node.containsOnlyTriviaWhiteSpaces) {
          const textValue = node.getText(sourceFile);
          if (isSuspiciousUiText(textValue)) {
            const snippet = textValue.replace(/\s+/g, " ").trim().slice(0, 60);
            hardcodedTextWarnings.push(
              `${normalizedPath}:${getLineNumber(node.getStart(sourceFile))} — texto JSX possivelmente sem i18n: "${snippet}"`,
            );
          }
        }

        if (ts.isJsxAttribute(node) && ts.isIdentifier(node.name)) {
          const attributeName = node.name.text;
          if (UI_TEXT_ATTRIBUTES.has(attributeName) && node.initializer) {
            let literalValue = null;
            if (ts.isStringLiteral(node.initializer)) {
              literalValue = node.initializer.text;
            } else if (
              ts.isJsxExpression(node.initializer)
              && node.initializer.expression
              && (ts.isStringLiteral(node.initializer.expression) || ts.isNoSubstitutionTemplateLiteral(node.initializer.expression))
            ) {
              literalValue = node.initializer.expression.text;
            }

            if (literalValue && isSuspiciousUiText(literalValue)) {
              const snippet = literalValue.replace(/\s+/g, " ").trim().slice(0, 60);
              hardcodedTextWarnings.push(
                `${normalizedPath}:${getLineNumber(node.getStart(sourceFile))} — atributo \`${attributeName}\` possivelmente sem i18n: "${snippet}"`,
              );
            }
          }
        }
      }

      ts.forEachChild(node, visitNode);
    }

    visitNode(sourceFile);
  }

  return { explicitAnyIssues, hardcodedTextWarnings };
}

/** Runs TypeScript type-checking (`tsc --noEmit`) without invoking Vite build. */
function runTypeCheck() {
  const tscBinPath = path.join(REPO_ROOT, "node_modules", "typescript", "bin", "tsc");
  if (!fs.existsSync(tscBinPath)) return null;

  try {
    execFileSync(process.execPath, [tscBinPath, "--noEmit"], {
      cwd: REPO_ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    return null;
  } catch (error) {
    const stdout = typeof error.stdout === "string" ? error.stdout.trim() : "";
    const stderr = typeof error.stderr === "string" ? error.stderr.trim() : "";
    const combined = [stdout, stderr].filter(Boolean).join("\n");
    const lines = combined.split(/\r?\n/).slice(0, 25);
    return lines.join("\n") || "Falha ao executar tsc --noEmit.";
  }
}

/** Main entry point for the repository Stop hook. */
function main() {
  const hookInput = readHookInput();

  // Only validate on normal turn completion; never block cancellations, errors or loop caps.
  if (hookInput.terminationReason && hookInput.terminationReason !== "NO_TOOL_CALL") {
    writeHookOutput({});
    return;
  }

  // Hard cap to prevent infinite continuation loops.
  if (typeof hookInput.executionNum === "number" && hookInput.executionNum >= 2) {
    writeHookOutput({});
    return;
  }

  const changedFiles = getChangedSourceFiles();
  if (changedFiles.length === 0) {
    writeHookOutput({});
    return;
  }

  const ts = loadTypeScript();
  const localeIssues = validateLocaleParity(ts);
  const { explicitAnyIssues, hardcodedTextWarnings } = lintChangedSourceFiles(ts, changedFiles);
  const typeCheckOutput = runTypeCheck();

  const reportSections = [];

  if (localeIssues.length > 0) {
    reportSections.push(
      `### Paridade de traduções (src/i18n/locales)\n- ${localeIssues.slice(0, 20).join("\n- ")}`,
    );
  }

  if (explicitAnyIssues.length > 0) {
    reportSections.push(
      `### Regra de tipagem (zero \`any\`)\n- ${explicitAnyIssues.slice(0, 15).join("\n- ")}`,
    );
  }

  // Only surface heuristic hardcoded-text warnings on the first stop pass to avoid false-positive loops.
  const isFirstStopPass = !hookInput.continuationActive
    && (typeof hookInput.executionNum !== "number" || hookInput.executionNum <= 0);
  if (isFirstStopPass && hardcodedTextWarnings.length > 0) {
    reportSections.push(
      `### Possíveis textos hardcoded sem \`useTranslation()\` / \`tStatic()\`\n- ${hardcodedTextWarnings.slice(0, 20).join("\n- ")}`,
    );
  }

  if (typeCheckOutput) {
    reportSections.push(`### TypeScript (\`tsc --noEmit\`)\n\`\`\`\n${typeCheckOutput}\n\`\`\``);
  }

  if (reportSections.length === 0) {
    writeHookOutput({});
    return;
  }

  const reason = [
    "[HOOK i18n-and-typecheck-guard] Foram encontradas pendências nas alterações de `src/` antes de finalizar:",
    "",
    ...reportSections,
    "",
    "Corrija as pendências reais (ou confirme se algum texto detectado é termo canônico/intencional) antes de concluir a resposta.",
  ].join("\n");

  writeHookOutput({
    decision: "continue",
    reason,
  });
}

main();
