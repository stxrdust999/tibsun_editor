import fs from 'node:fs';
import path from 'node:path';

const FRONTMATTER_PATTERN = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;
const INVALID_PATH_CHARS_PATTERN = /[<>:"/\\|?*]/g;
const FOOTER_FILENAME = '_Footer.md';
const SIDEBAR_FILENAME = '_Sidebar.md';

/**
 * Strips matching single or double quotes around a scalar YAML value.
 */
function unquoteYamlValue(rawValue) {
  const trimmedValue = rawValue.trim();

  if (
    (trimmedValue.startsWith('"') && trimmedValue.endsWith('"')) ||
    (trimmedValue.startsWith("'") && trimmedValue.endsWith("'"))
  )
    return trimmedValue.slice(1, -1);

  return trimmedValue;
}

/**
 * Parses the leading YAML frontmatter block and returns metadata plus stripped body content.
 */
function parseFrontmatter(rawContent, sourceFileName) {
  const frontmatterMatch = rawContent.match(FRONTMATTER_PATTERN);

  if (!frontmatterMatch)
    throw new Error(`Missing YAML frontmatter block in "${sourceFileName}".`);

  const metadata = {};

  for (const rawLine of frontmatterMatch[1].split(/\r?\n/)) {
    const trimmedLine = rawLine.trim();

    if (!trimmedLine || trimmedLine.startsWith('#'))
      continue;

    const separatorIndex = trimmedLine.indexOf(':');

    if (separatorIndex === -1)
      continue;

    const key = trimmedLine.slice(0, separatorIndex).trim();
    const value = unquoteYamlValue(trimmedLine.slice(separatorIndex + 1));
    metadata[key] = value;
  }

  if (!metadata.wiki_title)
    throw new Error(`Missing required "wiki_title" in frontmatter of "${sourceFileName}".`);

  const parsedOrder = Number.parseInt(metadata.sidebar_order ?? '', 10);
  const sidebarOrder = Number.isNaN(parsedOrder) ? Number.MAX_SAFE_INTEGER : parsedOrder;
  const sidebarGroup = metadata.sidebar_group ? metadata.sidebar_group.trim() : '';
  const body = rawContent.slice(frontmatterMatch[0].length).trimStart();

  return {
    wikiTitle: metadata.wiki_title,
    sidebarOrder,
    sidebarGroup,
    body,
  };
}

/**
 * Converts a wiki page title into a GitHub Wiki (Gollum) compatible filename slug.
 */
function buildWikiSlug(wikiTitle, sourceFileName) {
  if (wikiTitle === 'Home')
    return 'Home';

  const normalizedSlug = wikiTitle
    .trim()
    .replace(INVALID_PATH_CHARS_PATTERN, '')
    .replace(/\s+/g, '-');

  if (!normalizedSlug)
    throw new Error(`Unable to derive a valid wiki slug from "${wikiTitle}" in "${sourceFileName}".`);

  return normalizedSlug;
}

/**
 * Builds the `_Sidebar.md` navigation tree sorted by `sidebar_order` and grouped by `sidebar_group`.
 */
function buildSidebarContent(pages) {
  const sortedPages = [...pages].sort((firstPage, secondPage) => {
    if (firstPage.sidebarOrder !== secondPage.sidebarOrder)
      return firstPage.sidebarOrder - secondPage.sidebarOrder;

    return firstPage.wikiTitle.localeCompare(secondPage.wikiTitle);
  });

  const topLevelLines = [];
  const groupedPages = new Map();

  for (const page of sortedPages) {
    const isTopLevelHome =
      page.wikiTitle === 'Home' ||
      page.sidebarGroup === '' ||
      page.sidebarGroup === 'Home';

    if (isTopLevelHome) {
      topLevelLines.push(`- [[${page.wikiTitle}|${page.slug}]]`);
      continue;
    }

    if (!groupedPages.has(page.sidebarGroup))
      groupedPages.set(page.sidebarGroup, []);

    groupedPages.get(page.sidebarGroup).push(`- [[${page.wikiTitle}|${page.slug}]]`);
  }

  const sections = [];

  if (topLevelLines.length > 0)
    sections.push(topLevelLines.join('\n'));

  for (const [groupName, groupLines] of groupedPages.entries())
    sections.push(`### ${groupName}\n\n${groupLines.join('\n')}`);

  return `${sections.join('\n\n')}\n`;
}

/**
 * Synchronizes markdown sources from `docs/wiki/` into a flat GitHub Wiki output directory.
 */
function syncWiki(outputDirectory) {
  const repositoryRoot = path.resolve(import.meta.dirname ?? process.cwd(), '..');
  const sourceDirectory = path.join(repositoryRoot, 'docs', 'wiki');

  if (!fs.existsSync(sourceDirectory))
    throw new Error(`Wiki source directory not found: "${sourceDirectory}".`);

  fs.mkdirSync(outputDirectory, { recursive: true });

  const markdownFiles = fs
    .readdirSync(sourceDirectory, { withFileTypes: true })
    .filter((directoryEntry) => directoryEntry.isFile() && directoryEntry.name.endsWith('.md'))
    .map((directoryEntry) => directoryEntry.name)
    .sort((firstFileName, secondFileName) => firstFileName.localeCompare(secondFileName));

  const processedPages = [];
  const slugOrigins = new Map();
  const summaryLines = [];

  for (const sourceFileName of markdownFiles) {
    const sourceFilePath = path.join(sourceDirectory, sourceFileName);

    /** Copies `_Footer.md` verbatim and excludes it from `_Sidebar.md` navigation. */
    if (sourceFileName === FOOTER_FILENAME) {
      const footerOutputPath = path.join(outputDirectory, FOOTER_FILENAME);
      fs.copyFileSync(sourceFilePath, footerOutputPath);
      summaryLines.push(`${sourceFileName} -> ${FOOTER_FILENAME}`);
      continue;
    }

    const rawContent = fs.readFileSync(sourceFilePath, 'utf8');
    const parsedPage = parseFrontmatter(rawContent, sourceFileName);
    const slug = buildWikiSlug(parsedPage.wikiTitle, sourceFileName);

    if (slugOrigins.has(slug)) {
      const existingSource = slugOrigins.get(slug);
      throw new Error(
        `Duplicate wiki slug "${slug}.md" produced by "${existingSource}" and "${sourceFileName}".`,
      );
    }

    slugOrigins.set(slug, sourceFileName);

    const targetFileName = `${slug}.md`;
    const targetFilePath = path.join(outputDirectory, targetFileName);
    fs.writeFileSync(targetFilePath, parsedPage.body, 'utf8');

    processedPages.push({
      wikiTitle: parsedPage.wikiTitle,
      sidebarOrder: parsedPage.sidebarOrder,
      sidebarGroup: parsedPage.sidebarGroup,
      slug,
    });

    summaryLines.push(`${sourceFileName} -> ${targetFileName}`);
  }

  const sidebarContent = buildSidebarContent(processedPages);
  const sidebarOutputPath = path.join(outputDirectory, SIDEBAR_FILENAME);
  fs.writeFileSync(sidebarOutputPath, sidebarContent, 'utf8');
  summaryLines.push(`(generated) -> ${SIDEBAR_FILENAME}`);

  console.log(`Synced ${processedPages.length} wiki page(s) to ${outputDirectory}:`);
  for (const summaryLine of summaryLines)
    console.log(`  ${summaryLine}`);
}

const outputDirectoryArg = process.argv[2];

if (!outputDirectoryArg) {
  console.error('Usage: node scripts/sync-wiki.mjs <output-directory>');
  process.exit(1);
}

syncWiki(path.resolve(outputDirectoryArg));
