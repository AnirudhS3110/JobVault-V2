import * as cheerio from 'cheerio';
import type { CheerioAPI } from 'cheerio';

/** Turns markup into the plain text a reader sees. Nothing here knows about jobs. */

// Cheerio does not export its node types.
type PageNode = Parameters<CheerioAPI['contains']>[0];
type PageElement = Extract<PageNode, { attribs: unknown }>;

export interface Heading {
  /** 1 for `h1`, 2 for `h2`, 3 for `h3`. */
  level: number;
  text: string;
}

/** Plain text only: control characters removed, whitespace collapsed, empty becomes null. */
export function clean(value: unknown, maxLength: number): string | null {
  if (typeof value !== 'string' && typeof value !== 'number') {
    return null;
  }
  // eslint-disable-next-line no-control-regex -- stripping control characters is the point
  const text = String(value).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
  return text === '' ? null : text.slice(0, maxLength);
}

function normalizeText(text: string): string {
  return text
    // eslint-disable-next-line no-control-regex -- stripping control characters is the point
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/[ \t\u00A0]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// --- reading text out of elements ----------------------------------------------------------------

const BLOCK_TAGS = new Set([
  'address', 'article', 'aside', 'blockquote', 'dd', 'details', 'div', 'dl', 'dt', 'fieldset', 'figcaption', 'figure',
  'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'li', 'main', 'ol', 'p', 'pre', 'section',
  'summary', 'table', 'tr', 'ul',
]);
/** Never readable text, wherever they are. */
const SILENT_TAGS = new Set([
  'audio', 'canvas', 'iframe', 'noscript', 'object', 'script', 'select', 'style', 'svg', 'template', 'textarea', 'video',
]);
/** ", India" and ")" belong to the word before them, whatever tag they are in. */
const CLOSING_PUNCTUATION = /^[,;:!?)\]]/;

const TEXT_NODE = 3;
const isElement = (node: PageNode): node is PageElement => 'attribs' in node;

/**
 * The text of some elements. Blocks start on their own line. Neighbouring tags are kept apart, so
 * `<span>Internship</span><span>Pune</span>` is two words, while a word that is only partly inside a
 * tag, such as `<b>J</b>ava`, stays whole.
 */
function readText(roots: readonly PageElement[], isDropped: (element: PageElement) => boolean): string {
  const parts: string[] = [];
  let last = '\n';
  let apart = false;

  function write(text: string): void {
    if (text === '') {
      return;
    }
    if (apart && !/\s/.test(last + text.charAt(0)) && !CLOSING_PUNCTUATION.test(text)) {
      parts.push(' ');
    }
    apart = false;
    parts.push(text);
    last = text.charAt(text.length - 1);
  }
  function startLine(): void {
    if (last !== '\n') {
      write('\n');
    }
  }
  function visit(element: PageElement): void {
    const isBlock = BLOCK_TAGS.has(element.tagName);
    if (isBlock) {
      startLine();
    }
    let afterElement = false;
    for (const node of element.children) {
      if (isElement(node)) {
        if (node.tagName === 'br') {
          write('\n');
        } else if (node.tagName !== 'wbr') {
          const dropped = SILENT_TAGS.has(node.tagName) || isDropped(node);
          apart ||= afterElement || dropped;
          if (!dropped) {
            visit(node);
          }
          afterElement = true;
        }
      } else if (node.nodeType === TEXT_NODE && node.data !== '') {
        write(node.data);
        afterElement = false;
      }
    }
    if (isBlock) {
      write('\n');
    }
  }

  for (const root of roots) {
    startLine();
    visit(root);
  }
  return normalizeText(parts.join(''));
}

const HIDDEN_STYLE = /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*hidden)/i;

function isHidden(element: PageElement): boolean {
  const { attribs, tagName } = element;
  return (
    attribs['hidden'] !== undefined ||
    HIDDEN_STYLE.test(attribs['style'] ?? '') ||
    (tagName === 'dialog' && attribs['open'] === undefined)
  );
}

/** Turns an HTML fragment into readable plain text, keeping paragraph and list breaks. */
export function htmlToText(html: string): string {
  const $ = cheerio.load(html);
  return readText($('body').toArray(), isHidden);
}

// --- the part of a page its visitor came for -----------------------------------------------------

const MAIN_CONTENT = 'main, [role="main"], article';
/** Less text than this around a form is no job, so the job must be in the form. */
const MIN_JOB_CHARS = 500;
const COOKIE_NOTICE = /cookie|consent|onetrust/i;
const ICON_FONT = /material-(?:icons|symbols)/i;

/** Icon fonts draw a picture from a word, such as "location_on", that nobody sees as a word. */
function isIcon(element: PageElement): boolean {
  return (
    ICON_FONT.test(element.attribs['class'] ?? '') ||
    (element.tagName === 'i' && element.attribs['aria-hidden'] === 'true')
  );
}

/**
 * The visible text of a page, its headings and its links, without menus, footers and cookie notices. The main
 * content comes first. What stands around it follows, because some sites put the place or the title
 * there. Headings around a main content that has its own title are left out: they name other things.
 */
export function readVisiblePage($: CheerioAPI): { text: string; headings: Heading[]; links: PageElement[] } {
  const body = $('body').toArray();
  const isMenu = ({ tagName }: PageElement): boolean => tagName === 'nav' || tagName === 'footer';
  const lengthOf = (element: PageElement): number => readText([element], (child) => isHidden(child) || isMenu(child)).length;
  const pageLength = body.reduce((sum, element) => sum + lengthOf(element), 0);
  const holdsMostOfThePage = (element: PageElement): boolean => lengthOf(element) > pageLength / 2;

  const titles = $('h1').toArray().filter((title) => $(title).text().trim() !== '');
  const holdsTitle = (element: PageElement): boolean => titles.some((title) => $.contains(element, title));

  /** Some sites put the whole page in one form. An apply or search form is not part of the job. */
  function wrapsThePage(form: PageElement): boolean {
    const length = lengthOf(form);
    const rest = pageLength - length;
    return (titles[0] !== undefined && $.contains(form, titles[0])) || (rest < length && rest < MIN_JOB_CHARS);
  }
  function isCookieNotice(element: PageElement): boolean {
    const { id = '', class: classes = '', role = '' } = element.attribs;
    const isNamedSo = COOKIE_NOTICE.test(`${id} ${classes}`);
    return (isNamedSo || (/dialog$/.test(role) && /cookie/i.test($(element).text()))) && !holdsMostOfThePage(element);
  }
  function decide(element: PageElement): boolean {
    if (isHidden(element) || isIcon(element) || isMenu(element)) {
      return true;
    }
    if (element.tagName === 'header') {
      return !holdsTitle(element) && $(element).closest(MAIN_CONTENT).length === 0;
    }
    return element.tagName === 'form' ? !wrapsThePage(element) : isCookieNotice(element);
  }
  const verdicts = new Map<PageElement, boolean>();
  function isDropped(element: PageElement): boolean {
    const verdict = verdicts.get(element) ?? decide(element);
    verdicts.set(element, verdict);
    return verdict;
  }

  const main = $('main, [role="main"]').toArray()[0] ?? $('article').toArray().find(holdsTitle);
  const mainText = main ? readText([main], isDropped) : '';
  const around = readText(body, (element) => element === main || isDropped(element));

  const isShown = (element: PageElement): boolean => ![element, ...$(element).parents().toArray()].some(isDropped);
  const onlyMain = main !== undefined && holdsTitle(main);
  const headings = $(onlyMain ? main : body)
    .find('h1, h2, h3')
    .toArray()
    .filter(isShown)
    .map((element) => ({ level: Number(element.tagName.charAt(1)), text: clean(readText([element], isDropped), 200) ?? '' }))
    .filter((heading) => heading.text !== '')
    .sort((a, b) => a.level - b.level);
  const links = $('a[href]').toArray().filter(isShown);
  return { text: [mainText, around].filter((text) => text !== '').join('\n\n'), headings, links };
}
