import { computeDependencyLevels, layeredColumns, tokenGroup } from './layout.js';
import type { TokenEdge, TokenGraph, TokenNode } from './types.js';

// ---- Geometry (pixels) ----

const MARGIN = 24;
/** Label size. Labels use a monospace stack, so their width can be known without a DOM. */
const FONT_SIZE = 12;
/** Size of the `$type` chip and member labels. */
const SMALL_FONT_SIZE = 9;
/**
 * Advance width of one monospace character, as a fraction of the font size. 0.6 is what Menlo,
 * SF Mono, DejaVu Sans Mono and Liberation Mono use; Consolas is narrower, so the estimate errs
 * on the side of a little extra room.
 */
const CHAR_ADVANCE = 0.6;
const ROW_HEIGHT = 28;
/** Vertical distance between the arrival points of several edges entering one token. */
const PORT_SPACING = 12;
/** The swatch (color tokens) or dot (everything else) at the start of a node. */
const MARKER_SIZE = 10;
const DOT_RADIUS = 3.5;
/** From a node's left edge to the start of its label. */
const LABEL_X = MARKER_SIZE + 6;
const LABEL_BOX_HEIGHT = 16;
const CHIP_GAP = 6;
const CHIP_PADDING = 4;
const CHIP_HEIGHT = 14;
/** Longest `$type` a chip shows before it is cut with an ellipsis. */
const MAX_TYPE_LENGTH = 24;
/** Least horizontal room between one column's widest node and the next column. */
const COLUMN_GAP = 56;
/** Room between the end of a referenced token's label and the arrowhead pointing at it. */
const HEAD_GAP = 6;
/** Room between an edge's start and the marker of the token it leaves from. */
const TAIL_GAP = 3;
const HEAD_LENGTH = 7;
const HEAD_HALF_WIDTH = 3.5;
const MEMBER_PADDING = 4;

// A width is only ever interpolated into the output as a bare attribute value, so it is kept in
// the range that always stringifies as plain digits: JavaScript switches to exponent notation
// ("1e+21") at 1e21, which is not a valid SVG length, and no real viewport is 100000px wide.
const MIN_WIDTH = 1;
const MAX_WIDTH = 100_000;

const FONT_STACK = "ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace";

// ---- Colors ----

/**
 * Default colors, each overridable from the host page through a `--dtgraph-*` custom property.
 * They are written twice: as presentation attributes with the concrete value, which every SVG
 * renderer understands (ImageMagick's included), and in the embedded stylesheet as
 * `var(--dtgraph-…, <value>)`, which wins wherever CSS custom properties work. A renderer that
 * cannot parse `var()` drops that declaration and keeps the attribute, so a standalone file never
 * comes out blank the way the old `currentColor` one did.
 */
const COLORS = {
  bg: '#ffffff',
  fg: '#18181b',
  muted: '#52525b',
  line: '#d4d4d8',
  alias: '#2563eb',
  composite: '#9333ea',
} as const;

const STYLE =
  '<style>' +
  `.dtgraph-static .dtgraph-bg{fill:var(--dtgraph-bg,${COLORS.bg})}` +
  `.dtgraph-static .dtgraph-label{fill:var(--dtgraph-fg,${COLORS.fg})}` +
  `.dtgraph-static .dtgraph-muted{fill:var(--dtgraph-muted,${COLORS.muted})}` +
  `.dtgraph-static .dtgraph-chip{fill:var(--dtgraph-bg,${COLORS.bg});stroke:var(--dtgraph-line,${COLORS.line})}` +
  `.dtgraph-static .dtgraph-swatch{stroke:var(--dtgraph-line,${COLORS.line})}` +
  `.dtgraph-static .alias .dtgraph-line{stroke:var(--dtgraph-alias,${COLORS.alias})}` +
  `.dtgraph-static .alias .dtgraph-head{fill:var(--dtgraph-alias,${COLORS.alias})}` +
  `.dtgraph-static .composite-member .dtgraph-line{stroke:var(--dtgraph-composite,${COLORS.composite})}` +
  `.dtgraph-static .composite-member .dtgraph-head{fill:var(--dtgraph-composite,${COLORS.composite})}` +
  '</style>';

/**
 * The CSS color shapes a swatch may carry: hex, a bare keyword, or a color function over plain
 * numbers. None of these can contain a quote, an angle bracket or an ampersand, so a token value
 * that passes can sit in an attribute as it is; anything else gets no swatch.
 */
const CSS_COLOR =
  /^(?:#[0-9a-f]{3,8}|[a-z]+|(?:rgb|rgba|hsl|hsla|hwb|lab|lch|oklab|oklch)\([0-9a-z.,%\s/+-]*\))$/i;

/**
 * Escape a string for safe use as SVG/XML text content (or a quoted attribute value). This is
 * the only path token-derived text (paths, descriptions, types, member names) may reach the
 * returned markup through — never raw string concatenation.
 */
function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    switch (char) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&apos;';
    }
  });
}

/**
 * Coerce a caller-supplied minimum width into a number that is safe to place in the output.
 * `width` is typed as a `number`, but a type is not a runtime check: a JavaScript consumer of this
 * package can pass anything, including a value it forwarded from its own untrusted input, and a
 * non-numeric one would otherwise reach an attribute verbatim. Rounding and clamping yields a
 * plain integer whatever comes in. A width is presentational, so an unusable value means "no
 * minimum" rather than throwing and taking the whole render down with it.
 */
function resolveMinWidth(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return MIN_WIDTH;
  return Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(value)));
}

/** Round to a tenth of a pixel: sub-pixel precision nobody can see, at a third of the bytes. */
function round(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * Estimated rendered width of monospace text. East Asian wide characters and emoji take two
 * cells in a monospace font; everything else takes one.
 */
function textWidth(text: string, fontSize: number): number {
  let cells = 0;
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    cells +=
      (code >= 0x1100 && code <= 0x115f) ||
      (code >= 0x2e80 && code <= 0xa4cf) ||
      (code >= 0xac00 && code <= 0xd7a3) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0xfe30 && code <= 0xfe4f) ||
      (code >= 0xff00 && code <= 0xff60) ||
      (code >= 0xffe0 && code <= 0xffe6) ||
      code >= 0x1f000
        ? 2
        : 1;
  }
  return cells * fontSize * CHAR_ADVANCE;
}

function pathKey(path: string[]): string {
  return path.join('.');
}

function isAliasEdge(edge: TokenEdge): boolean {
  return (edge.kind ?? 'alias') === 'alias';
}

// ---- Token facts shown on a node ----

interface Resolved {
  /** Own `$type`, else the first one found along the alias chain (DTCG: an alias takes its target's type). */
  type: string | undefined;
  /** The value the plain alias chain ends on. */
  value: unknown;
}

/**
 * Follow a token's plain alias edges to the token that holds a literal. Composite values are
 * not resolved member by member: that is a resolver's job, not a diagram's.
 */
function resolveChain(
  start: TokenNode,
  nodes: ReadonlyMap<string, TokenNode>,
  aliasTarget: ReadonlyMap<string, string>,
): Resolved {
  const seen = new Set<string>();
  let current: TokenNode = start;
  let type = start.type;
  for (;;) {
    const key = pathKey(current.path);
    seen.add(key);
    const next = aliasTarget.get(key);
    const nextNode = next === undefined || seen.has(next) ? undefined : nodes.get(next);
    if (nextNode === undefined) return { type, value: current.value };
    current = nextNode;
    if (type === undefined) type = current.type;
  }
}

/** A CSS color for a resolved color value, if there is one that is safe to show. */
function swatchColor(resolved: Resolved): string | undefined {
  if (resolved.type !== 'color') return undefined;
  const { value } = resolved;
  let color: unknown;
  if (typeof value === 'string') color = value;
  else if (typeof value === 'object' && value !== null && 'hex' in value) {
    color = (value as { hex?: unknown }).hex;
  }
  if (typeof color !== 'string' || color.length > 64) return undefined;
  const trimmed = color.trim();
  return CSS_COLOR.test(trimmed) ? trimmed : undefined;
}

function chipText(type: string | undefined): string | undefined {
  if (type === undefined || type === '') return undefined;
  const chars = Array.from(type);
  return chars.length > MAX_TYPE_LENGTH ? `${chars.slice(0, MAX_TYPE_LENGTH - 1).join('')}…` : type;
}

// ---- Layout ----

interface PlacedNode {
  key: string;
  token: TokenNode;
  label: string;
  labelWidth: number;
  chip: string | undefined;
  chipWidth: number;
  swatch: string | undefined;
  /** Left edge of the node (where its outgoing edges leave from). */
  x: number;
  /** Vertical center of the node's row. */
  y: number;
  /** Total width: marker, label and chip. */
  width: number;
  column: number;
  row: number;
  rowHeight: number;
}

interface PlacedEdge {
  edge: TokenEdge;
  /** The referenced token (`edge.to`), on the left: the arrowhead sits just past its label. */
  source: PlacedNode;
  /** The token holding the reference (`edge.from`), on the right: the edge leaves from it. */
  consumer: PlacedNode;
  member: string | undefined;
  memberWidth: number;
  /** Vertical position the edge leaves `consumer` at. */
  portY: number;
}

function renderNode(node: PlacedNode): string {
  const top = node.y - MARKER_SIZE / 2;
  const title =
    node.token.description !== undefined
      ? `<title>${escapeXml(node.token.description)}</title>`
      : '';
  const marker =
    node.swatch !== undefined
      ? `<rect class="dtgraph-swatch" x="${round(node.x)}" y="${round(top)}" ` +
        `width="${MARKER_SIZE}" height="${MARKER_SIZE}" rx="2" fill="${escapeXml(node.swatch)}" ` +
        `stroke="${COLORS.line}" />`
      : `<circle class="dtgraph-muted" cx="${round(node.x + MARKER_SIZE / 2)}" cy="${round(node.y)}" ` +
        `r="${DOT_RADIUS}" fill="${COLORS.muted}" />`;
  const labelX = node.x + LABEL_X;
  // An opaque box behind the label keeps it legible where an edge spanning several columns runs
  // behind it. A box rather than a text halo (`paint-order`), which not every renderer supports.
  const labelBox =
    `<rect class="dtgraph-bg" x="${round(labelX - 2)}" y="${round(node.y - LABEL_BOX_HEIGHT / 2)}" ` +
    `width="${round(node.width - LABEL_X + 4)}" height="${LABEL_BOX_HEIGHT}" fill="${COLORS.bg}" />`;
  const label =
    `<text class="dtgraph-label" x="${round(labelX)}" y="${round(node.y + FONT_SIZE * 0.35)}" ` +
    `fill="${COLORS.fg}">${escapeXml(node.label)}</text>`;
  const chip =
    node.chip === undefined
      ? ''
      : (() => {
          const chipX = labelX + node.labelWidth + CHIP_GAP;
          return (
            `<g class="dtgraph-type">` +
            `<rect class="dtgraph-chip" x="${round(chipX)}" y="${round(node.y - CHIP_HEIGHT / 2)}" ` +
            `width="${round(node.chipWidth)}" height="${CHIP_HEIGHT}" rx="3" fill="${COLORS.bg}" ` +
            `stroke="${COLORS.line}" />` +
            `<text class="dtgraph-muted" x="${round(chipX + CHIP_PADDING)}" ` +
            `y="${round(node.y + SMALL_FONT_SIZE * 0.35)}" font-size="${SMALL_FONT_SIZE}" ` +
            `fill="${COLORS.muted}">${escapeXml(node.chip)}</text>` +
            '</g>'
          );
        })();
  return `<g class="dtgraph-node">${title}${labelBox}${marker}${label}${chip}</g>`;
}

/**
 * One edge, leaving the token that holds the reference (on the right) and ending in an arrowhead
 * just past the end of the referenced token's label (on the left): arrows point at what a token
 * references, as in the viewer and the Mermaid export. The head is an explicit triangle rather
 * than a `<marker>`, so the file survives editors and converters that ignore marker color
 * inheritance. A composite-member edge is dashed, and its first stretch is straight and carries
 * the member name, next to the token the member belongs to.
 */
function renderEdge(placed: PlacedEdge): string {
  const { source, consumer, member, memberWidth, portY } = placed;
  const isComposite = placed.edge.kind === 'composite-member';
  const color = isComposite ? COLORS.composite : COLORS.alias;
  const startX = consumer.x - TAIL_GAP;
  const straight = member === undefined ? 0 : memberWidth + MEMBER_PADDING * 2;
  const curveStart = startX - straight;
  const tipX = source.x + source.width + HEAD_GAP;
  const tipY = source.y;
  const baseX = tipX + HEAD_LENGTH;
  // Columns guarantee the room, but a malformed graph (a cycle, an edge within one column) may
  // put the referenced token right of the other: the curve then simply bends back on itself.
  const pull = Math.max(16, Math.abs(curveStart - baseX) / 2);
  const d =
    `M ${round(startX)} ${round(portY)} ` +
    (straight > 0 ? `L ${round(curveStart)} ${round(portY)} ` : '') +
    `C ${round(curveStart - pull)} ${round(portY)}, ${round(baseX + pull)} ${round(tipY)}, ` +
    `${round(baseX)} ${round(tipY)}`;
  const dash = isComposite ? ' stroke-dasharray="4 3"' : '';
  const head =
    `<polygon class="dtgraph-head" points="${round(tipX)},${round(tipY)} ` +
    `${round(baseX)},${round(tipY - HEAD_HALF_WIDTH)} ${round(baseX)},${round(tipY + HEAD_HALF_WIDTH)}" ` +
    `fill="${color}" />`;
  const memberLabel =
    member === undefined
      ? ''
      : `<rect class="dtgraph-bg" x="${round(curveStart + MEMBER_PADDING - 2)}" ` +
        `y="${round(portY - SMALL_FONT_SIZE / 2 - 1)}" width="${round(memberWidth + 4)}" ` +
        `height="${SMALL_FONT_SIZE + 2}" fill="${COLORS.bg}" />` +
        `<text class="dtgraph-muted" x="${round(startX - MEMBER_PADDING)}" ` +
        `y="${round(portY + SMALL_FONT_SIZE * 0.35)}" text-anchor="end" ` +
        `font-size="${SMALL_FONT_SIZE}" fill="${COLORS.muted}">${escapeXml(member)}</text>`;
  return (
    `<g class="dtgraph-edge ${isComposite ? 'composite-member' : 'alias'}">` +
    `<title>${escapeXml(
      `${consumer.key}${member === undefined ? '' : ` (${member})`} references ${placed.edge.reference}`,
    )}</title>` +
    `<path class="dtgraph-line" d="${d}" fill="none" stroke="${color}" stroke-width="1.25"${dash} />` +
    head +
    memberLabel +
    '</g>'
  );
}

export interface RenderTokenGraphOptions {
  /**
   * Minimum pixel width of the returned SVG. The canvas is sized to its content; a wider minimum
   * centers the diagram horizontally. Rounded and clamped to a usable range; anything that is not
   * a finite number means no minimum.
   */
  width?: number;
}

/**
 * Render a `TokenGraph` to a self-contained SVG diagram, laid out left to right: tokens that
 * reference nothing in the first column, each other token one column right of the deepest token
 * it references, rows grouped by top-level group. Every alias is an arrow from the token that
 * holds it to the end of the referenced token's label; composite-member references are dashed
 * and name their member. Color tokens get a swatch (resolved through plain alias chains), every typed token a
 * small `$type` chip, and a description becomes the node's `<title>` tooltip. The canvas is sized
 * to its content.
 *
 * The colors are concrete by default, so a standalone file renders the same in a browser, an
 * image converter or an editor, and each is a CSS custom property a host page can override when
 * the SVG is inlined: `--dtgraph-bg`, `--dtgraph-fg`, `--dtgraph-muted`, `--dtgraph-line`,
 * `--dtgraph-alias`, `--dtgraph-composite`.
 *
 * Every piece of token-derived text (paths, descriptions, types, alias references, member names)
 * is escaped via {@link escapeXml} before being placed in the output — never concatenated or
 * assigned via `innerHTML` — a swatch color only reaches its attribute if it is a plain CSS color,
 * and every numeric option is coerced rather than trusted to match its declared type, so this is
 * safe to call with untrusted token content and untrusted options alike (e.g. the website
 * playground's user-uploaded JSON). Returns a plain string, so it works identically in a browser
 * and in Node (e.g. the CLI writing an `.svg` file) without touching the DOM.
 */
export function renderTokenGraphToSvg(
  graph: TokenGraph,
  options: RenderTokenGraphOptions = {},
): string {
  const minWidth = resolveMinWidth(options.width);

  // One node per path; a duplicate path (possible in a hand-built graph) keeps its first token.
  const nodesByKey = new Map<string, TokenNode>();
  for (const node of graph.nodes) {
    const key = pathKey(node.path);
    if (!nodesByKey.has(key)) nodesByKey.set(key, node);
  }

  const edges = graph.edges.filter((edge) => {
    const from = pathKey(edge.from);
    const to = pathKey(edge.to);
    return from !== to && nodesByKey.has(from) && nodesByKey.has(to);
  });
  const references = new Map<string, string[]>();
  const aliasTarget = new Map<string, string>();
  for (const edge of edges) {
    const from = pathKey(edge.from);
    const to = pathKey(edge.to);
    const list = references.get(from);
    if (list === undefined) references.set(from, [to]);
    else list.push(to);
    if (isAliasEdge(edge) && !aliasTarget.has(from)) aliasTarget.set(from, to);
  }
  // Edges leave from the token holding the reference, one line each, so that is where they need room.
  const portCount = (key: string): number => references.get(key)?.length ?? 0;

  const levels = computeDependencyLevels(nodesByKey.keys(), (key) => references.get(key) ?? []);
  const columns = layeredColumns(levels, (key) => tokenGroup(nodesByKey.get(key)?.path ?? []));

  // Size every node, then every column.
  const placed = new Map<string, PlacedNode>();
  const columnWidths: number[] = [];
  columns.forEach((keys, column) => {
    let columnWidth = 0;
    keys.forEach((key, row) => {
      const token = nodesByKey.get(key) as TokenNode;
      const resolved = resolveChain(token, nodesByKey, aliasTarget);
      const label = key;
      const labelWidth = textWidth(label, FONT_SIZE);
      const chip = chipText(resolved.type);
      const chipWidth =
        chip === undefined ? 0 : textWidth(chip, SMALL_FONT_SIZE) + CHIP_PADDING * 2;
      const width = LABEL_X + labelWidth + (chip === undefined ? 0 : CHIP_GAP + chipWidth);
      placed.set(key, {
        key,
        token,
        label,
        labelWidth,
        chip,
        chipWidth,
        swatch: swatchColor(resolved),
        x: 0,
        y: 0,
        width,
        column,
        row,
        rowHeight: Math.max(ROW_HEIGHT, portCount(key) * PORT_SPACING + 8),
      });
      columnWidth = Math.max(columnWidth, width);
    });
    columnWidths.push(columnWidth);
  });

  // Each column's left gap leaves room for the curves plus the widest member label next to it.
  const gaps = columns.map(() => COLUMN_GAP);
  const placedEdges: PlacedEdge[] = edges.map((edge) => {
    const source = placed.get(pathKey(edge.to)) as PlacedNode;
    const consumer = placed.get(pathKey(edge.from)) as PlacedNode;
    const member = edge.kind === 'composite-member' ? edge.member : undefined;
    const memberWidth = member === undefined ? 0 : textWidth(member, SMALL_FONT_SIZE);
    if (member !== undefined) {
      gaps[consumer.column] = Math.max(
        gaps[consumer.column],
        COLUMN_GAP + memberWidth + MEMBER_PADDING * 2,
      );
    }
    return { edge, source, consumer, member, memberWidth, portY: 0 };
  });

  const columnX: number[] = [];
  let x = MARGIN;
  columns.forEach((_, column) => {
    if (column > 0) x += columnWidths[column - 1] + gaps[column];
    columnX.push(x);
  });
  const contentWidth = columns.length === 0 ? 0 : x + columnWidths[columns.length - 1] - MARGIN;

  const columnHeights = columns.map((keys) =>
    keys.reduce((sum, key) => sum + (placed.get(key) as PlacedNode).rowHeight, 0),
  );
  const contentHeight = Math.max(0, ...columnHeights);

  const width = Math.max(minWidth, Math.ceil(contentWidth + MARGIN * 2));
  const height = Math.ceil(contentHeight + MARGIN * 2);
  const offsetX = (width - (contentWidth + MARGIN * 2)) / 2;

  columns.forEach((keys, column) => {
    let y = MARGIN + (contentHeight - columnHeights[column]) / 2;
    for (const key of keys) {
      const node = placed.get(key) as PlacedNode;
      node.x = offsetX + columnX[column];
      node.y = y + node.rowHeight / 2;
      y += node.rowHeight;
    }
  });

  // Spread the edges leaving one token over its row, ordered by where they go, so they leave
  // without crossing and each member label gets its own line.
  const leaving = new Map<string, PlacedEdge[]>();
  for (const placedEdge of placedEdges) {
    const list = leaving.get(placedEdge.consumer.key);
    if (list === undefined) leaving.set(placedEdge.consumer.key, [placedEdge]);
    else list.push(placedEdge);
  }
  for (const list of leaving.values()) {
    list.sort((a, b) => a.source.y - b.source.y || a.source.x - b.source.x);
    list.forEach((placedEdge, index) => {
      placedEdge.portY = placedEdge.consumer.y + (index - (list.length - 1) / 2) * PORT_SPACING;
    });
  }

  const tokens = nodesByKey.size;
  const referenceCount = placedEdges.length;
  const title =
    `<title>Token graph: ${tokens} token${tokens === 1 ? '' : 's'}, ` +
    `${referenceCount} reference${referenceCount === 1 ? '' : 's'}</title>`;

  const nodeMarkup = columns
    .flat()
    .map((key) => renderNode(placed.get(key) as PlacedNode))
    .join('');

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" ` +
    `width="${width}" height="${height}" role="img" class="dtgraph-static" ` +
    `font-family="${FONT_STACK}" font-size="${FONT_SIZE}">` +
    title +
    STYLE +
    `<rect class="dtgraph-bg" width="${width}" height="${height}" fill="${COLORS.bg}" />` +
    `<g class="dtgraph-edges">${placedEdges.map(renderEdge).join('')}</g>` +
    `<g class="dtgraph-nodes">${nodeMarkup}</g>` +
    '</svg>'
  );
}
