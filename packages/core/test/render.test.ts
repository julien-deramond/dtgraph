import { describe, expect, it } from 'vitest';

import { buildTokenGraph } from '../src/graph.js';
import { renderTokenGraphToSvg, type RenderTokenGraphOptions } from '../src/render.js';
import type { TokenEdge, TokenNode } from '../src/types.js';

function token(path: string[], overrides: Partial<TokenNode> = {}): TokenNode {
  return {
    kind: 'token',
    name: path[path.length - 1] ?? '',
    path,
    value: '#000000',
    ...overrides,
  };
}

function parseSvg(svg: string): Document {
  return new DOMParser().parseFromString(svg, 'image/svg+xml');
}

describe('renderTokenGraphToSvg', () => {
  it('renders a well-formed SVG document with a node per token', () => {
    const nodes = [token(['color', 'brand']), token(['color', 'accent'])];
    const edges: TokenEdge[] = [
      { from: ['color', 'accent'], to: ['color', 'brand'], reference: '{color.brand}' },
    ];
    const svg = renderTokenGraphToSvg(buildTokenGraph(nodes, edges));

    const doc = parseSvg(svg);
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.querySelectorAll('.dtgraph-node')).toHaveLength(2);
    expect(doc.querySelectorAll('.dtgraph-edge')).toHaveLength(1);
    expect(doc.querySelector('.dtgraph-node text')?.textContent).toBe('color.brand');
  });

  it('renders an empty graph as valid, if minimal, SVG', () => {
    const svg = renderTokenGraphToSvg(buildTokenGraph([], []));
    const doc = parseSvg(svg);
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.querySelectorAll('.dtgraph-node')).toHaveLength(0);
  });

  it('visually distinguishes composite-member edges from scalar alias edges', () => {
    const nodes = [token(['color', 'brand']), token(['border', 'accent'], { value: {} })];
    const edges: TokenEdge[] = [
      {
        from: ['border', 'accent'],
        to: ['color', 'brand'],
        reference: '{color.brand}',
        kind: 'composite-member',
        member: 'color',
      },
    ];
    const svg = renderTokenGraphToSvg(buildTokenGraph(nodes, edges));
    const doc = parseSvg(svg);

    const edgeGroup = doc.querySelector('.dtgraph-edge');
    expect(edgeGroup?.classList.contains('composite-member')).toBe(true);
    expect(edgeGroup?.querySelector('path')?.getAttribute('stroke-dasharray')).toBe('4 3');
    // The member name sits on the edge; the reference itself is in the edge's tooltip.
    expect(edgeGroup?.querySelector('text')?.textContent).toBe('color');
    expect(edgeGroup?.querySelector('title')?.textContent).toBe(
      'border.accent (color) references {color.brand}',
    );
  });

  it('never emits unescaped markup for a token with script-laced path/description/reference content', () => {
    const maliciousSegment = '<script>alert(1)</script>';
    const nodes = [
      token(['color', maliciousSegment], { description: '<img src=x onerror=alert(2)>' }),
      token(['color', 'accent'], { value: `{color.${maliciousSegment}}` }),
    ];
    const edges: TokenEdge[] = [
      {
        from: ['color', 'accent'],
        to: ['color', maliciousSegment],
        reference: `{color.${maliciousSegment}}`,
      },
    ];
    const svg = renderTokenGraphToSvg(buildTokenGraph(nodes, edges));

    // The raw payload must never appear as literal, unescaped markup in the output.
    expect(svg).not.toContain('<script>alert(1)</script>');
    expect(svg).not.toContain('<img src=x onerror=alert(2)>');
    // It's still present, but only as escaped text.
    expect(svg).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');

    const doc = parseSvg(svg);
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.querySelectorAll('script')).toHaveLength(0);
    expect(doc.querySelectorAll('img')).toHaveLength(0);
    const label = Array.from(doc.querySelectorAll('.dtgraph-node text')).find((el) =>
      el.textContent?.includes('script'),
    );
    expect(label?.textContent).toBe(`color.${maliciousSegment}`);
  });

  it('treats a usable width as a minimum, rounding it to a whole pixel', () => {
    const graph = buildTokenGraph([token(['color', 'brand'])], []);
    const widthOf = (options?: RenderTokenGraphOptions): number =>
      Number(parseSvg(renderTokenGraphToSvg(graph, options)).documentElement.getAttribute('width'));

    const natural = widthOf();
    expect(natural).toBeLessThan(640);
    expect(widthOf({ width: 640 })).toBe(640);
    expect(widthOf({ width: 640.4 })).toBe(640);
    // Narrower than the content: the content wins.
    expect(widthOf({ width: 10 })).toBe(natural);
  });

  it('keeps the root attributes well-formed for any width a caller can pass at runtime', () => {
    const graph = buildTokenGraph([token(['color', 'brand'])], []);
    // The option is typed `number`, but a type is not a runtime check — a JavaScript consumer can
    // hand over anything, including something it forwarded from its own untrusted input.
    const unusable: unknown[] = [
      '480" onload="ignored',
      Number.NaN,
      Number.POSITIVE_INFINITY,
      -1,
      0,
      1e21,
      null,
      {},
      [],
    ];

    for (const width of unusable) {
      const doc = parseSvg(renderTokenGraphToSvg(graph, { width } as RenderTokenGraphOptions));
      const root = doc.documentElement;

      expect(doc.querySelector('parsererror')).toBeNull();
      // Whatever came in, both attributes it feeds are a plain positive integer.
      expect(root.getAttribute('width')).toMatch(/^[1-9][0-9]*$/);
      expect(root.getAttribute('viewBox')).toMatch(/^0 0 [1-9][0-9]* [1-9][0-9]*$/);
      expect(root.attributes).toHaveLength(8);
    }
  });

  describe('layout', () => {
    // color.blue <- semantic.primary <- button.bg, plus a composite border on two primitives.
    const nodes = [
      token(['button', 'bg'], { value: '{semantic.primary}' }),
      token(['semantic', 'primary'], { value: '{color.blue}' }),
      token(['color', 'blue'], { type: 'color', value: '#3311ff' }),
      token(['size', 'thin'], { type: 'dimension', value: { value: 1, unit: 'px' } }),
      token(['button', 'border'], {
        type: 'border',
        value: { color: '{color.blue}', width: '{size.thin}', style: 'solid' },
      }),
    ];
    const edges: TokenEdge[] = [
      { from: ['button', 'bg'], to: ['semantic', 'primary'], reference: '{semantic.primary}' },
      { from: ['semantic', 'primary'], to: ['color', 'blue'], reference: '{color.blue}' },
      {
        from: ['button', 'border'],
        to: ['color', 'blue'],
        reference: '{color.blue}',
        kind: 'composite-member',
        member: 'color',
      },
      {
        from: ['button', 'border'],
        to: ['size', 'thin'],
        reference: '{size.thin}',
        kind: 'composite-member',
        member: 'width',
      },
    ];
    const doc = parseSvg(renderTokenGraphToSvg(buildTokenGraph(nodes, edges)));

    function nodeFor(path: string): Element {
      const node = Array.from(doc.querySelectorAll('.dtgraph-node')).find(
        (el) => el.querySelector('.dtgraph-label')?.textContent === path,
      );
      if (node === undefined) throw new Error(`no node for ${path}`);
      return node;
    }
    const labelX = (path: string): number =>
      Number(nodeFor(path).querySelector('.dtgraph-label')?.getAttribute('x'));
    const labelY = (path: string): number =>
      Number(nodeFor(path).querySelector('.dtgraph-label')?.getAttribute('y'));

    it('puts each consumer one column right of the deepest token it references', () => {
      expect(labelX('color.blue')).toBe(labelX('size.thin'));
      expect(labelX('semantic.primary')).toBeGreaterThan(labelX('color.blue'));
      expect(labelX('button.border')).toBe(labelX('semantic.primary'));
      expect(labelX('button.bg')).toBeGreaterThan(labelX('semantic.primary'));
    });

    it('draws every edge from the referencing token to an arrowhead at the referenced one', () => {
      const edgeGroups = doc.querySelectorAll('.dtgraph-edge');
      expect(edgeGroups).toHaveLength(4);
      for (const group of edgeGroups) {
        const d = group.querySelector('path')?.getAttribute('d') ?? '';
        const xs = (d.match(/-?[0-9.]+/g) ?? []).map(Number).filter((_, index) => index % 2 === 0);
        const tipX = Number(group.querySelector('polygon')?.getAttribute('points')?.split(',')[0]);
        // Starts on the right, and the head is the leftmost point.
        expect(xs[0]).toBeGreaterThan(tipX);
        expect(Math.min(...xs)).toBeGreaterThan(tipX);
      }
      const bgEdge = Array.from(edgeGroups).find((group) =>
        group.querySelector('title')?.textContent?.startsWith('button.bg '),
      );
      const [tipX, tipY] = (bgEdge?.querySelector('polygon')?.getAttribute('points') ?? '')
        .split(' ')[0]
        .split(',')
        .map(Number);
      // The head sits just past the end of semantic.primary's label, on its row.
      expect(tipX).toBeGreaterThan(labelX('semantic.primary') + 'semantic.primary'.length * 7);
      expect(tipX).toBeLessThan(labelX('button.bg'));
      expect(Math.abs(tipY - labelY('semantic.primary'))).toBeLessThan(6);
    });

    it('gives each composite member its own line and label', () => {
      const memberLabels = Array.from(doc.querySelectorAll('.composite-member text'));
      expect(memberLabels.map((el) => el.textContent).sort()).toEqual(['color', 'width']);
      const ys = memberLabels.map((el) => Number(el.getAttribute('y')));
      expect(ys[0]).not.toBe(ys[1]);
      // Both leave from within the row of the token they belong to.
      for (const y of ys) expect(Math.abs(y - labelY('button.border'))).toBeLessThan(20);
    });

    it('shows a swatch for color tokens, resolved through plain aliases', () => {
      const swatch = (path: string): string | null | undefined =>
        nodeFor(path).querySelector('.dtgraph-swatch')?.getAttribute('fill');
      expect(swatch('color.blue')).toBe('#3311ff');
      expect(swatch('semantic.primary')).toBe('#3311ff');
      expect(swatch('button.bg')).toBe('#3311ff');
      expect(swatch('size.thin')).toBeUndefined();
      expect(swatch('button.border')).toBeUndefined();
    });

    it('shows the $type, inherited along the alias chain', () => {
      const chip = (path: string): string | null | undefined =>
        nodeFor(path).querySelector('.dtgraph-type text')?.textContent;
      expect(chip('color.blue')).toBe('color');
      expect(chip('button.bg')).toBe('color');
      expect(chip('size.thin')).toBe('dimension');
      expect(chip('button.border')).toBe('border');
    });

    it('sizes the canvas to its content', () => {
      const short = parseSvg(renderTokenGraphToSvg(buildTokenGraph([token(['a'])], [])));
      const long = parseSvg(renderTokenGraphToSvg(buildTokenGraph([token(['a'.repeat(120)])], [])));
      const width = (svg: Document): number => Number(svg.documentElement.getAttribute('width'));
      expect(width(long)).toBeGreaterThan(width(short) + 120 * 6);

      const tall = parseSvg(
        renderTokenGraphToSvg(
          buildTokenGraph(
            Array.from({ length: 10 }, (_, index) => token(['t', String(index)])),
            [],
          ),
        ),
      );
      const height = (svg: Document): number => Number(svg.documentElement.getAttribute('height'));
      expect(height(tall)).toBeGreaterThan(height(short) * 3);
      expect(width(tall)).toBeLessThan(width(long));
    });
  });

  it('turns a description into the node tooltip', () => {
    const svg = renderTokenGraphToSvg(
      buildTokenGraph([token(['color', 'brand'], { description: 'Main brand color' })], []),
    );
    expect(parseSvg(svg).querySelector('.dtgraph-node > title')?.textContent).toBe(
      'Main brand color',
    );
  });

  it('paints concrete colors a host page can still override', () => {
    const svg = renderTokenGraphToSvg(
      buildTokenGraph(
        [token(['color', 'brand']), token(['color', 'accent'], { value: '{color.brand}' })],
        [{ from: ['color', 'accent'], to: ['color', 'brand'], reference: '{color.brand}' }],
      ),
    );
    expect(svg).not.toContain('currentColor');
    const doc = parseSvg(svg);
    expect(doc.querySelector('.dtgraph-label')?.getAttribute('fill')).toBe('#18181b');
    expect(doc.querySelector('.dtgraph-edge path')?.getAttribute('stroke')).toMatch(
      /^#[0-9a-f]{6}$/,
    );
    const style = doc.querySelector('style')?.textContent ?? '';
    expect(style).toContain('var(--dtgraph-fg,#18181b)');
    expect(style).toContain('var(--dtgraph-alias,');
    expect(doc.documentElement.getAttribute('role')).toBe('img');
    expect(doc.querySelector('svg > title')?.textContent).toBe(
      'Token graph: 2 tokens, 1 reference',
    );
  });

  it('only paints a swatch for a value that is a plain CSS color', () => {
    const hostile = ['red" onload="alert(1)', 'url(#x)', 'rgb(0 0 0) ; fill: url(javascript:1)'];
    for (const value of hostile) {
      const svg = renderTokenGraphToSvg(
        buildTokenGraph([token(['color', 'x'], { type: 'color', value })], []),
      );
      const doc = parseSvg(svg);
      expect(doc.querySelector('parsererror')).toBeNull();
      expect(doc.querySelector('.dtgraph-swatch')).toBeNull();
      expect(doc.querySelector('[onload]')).toBeNull();
    }
    const object = renderTokenGraphToSvg(
      buildTokenGraph(
        [
          token(['color', 'x'], {
            type: 'color',
            value: { colorSpace: 'srgb', components: [1, 0, 0], hex: '#ff0000' },
          }),
        ],
        [],
      ),
    );
    expect(parseSvg(object).querySelector('.dtgraph-swatch')?.getAttribute('fill')).toBe('#ff0000');
  });

  it('cuts an overlong $type and escapes it', () => {
    const type = `<b>${'x'.repeat(40)}</b>`;
    const svg = renderTokenGraphToSvg(buildTokenGraph([token(['a'], { type })], []));
    expect(svg).not.toContain('<b>');
    const chip = parseSvg(svg).querySelector('.dtgraph-type text')?.textContent ?? '';
    expect(chip.startsWith('<b>')).toBe(true);
    expect(chip.endsWith('…')).toBe(true);
    expect(Array.from(chip)).toHaveLength(24);
  });

  it('draws nothing for edges whose tokens are missing, and survives a cycle', () => {
    const nodes = [token(['a'], { value: '{b}' }), token(['b'], { value: '{a}' })];
    const edges: TokenEdge[] = [
      { from: ['a'], to: ['b'], reference: '{b}' },
      { from: ['b'], to: ['a'], reference: '{a}' },
      { from: ['a'], to: ['nope'], reference: '{nope}' },
    ];
    const doc = parseSvg(renderTokenGraphToSvg(buildTokenGraph(nodes, edges)));
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.querySelectorAll('.dtgraph-node')).toHaveLength(2);
    expect(doc.querySelectorAll('.dtgraph-edge')).toHaveLength(2);
    expect(doc.documentElement.getAttribute('viewBox')).toMatch(/^0 0 [0-9]+ [0-9]+$/);
  });
});
