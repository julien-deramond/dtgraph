---
'@dtgraph/core': minor
'@dtgraph/viewer': patch
'dtgraph': patch
'@dtgraph/mdx': patch
---

`renderTokenGraphToSvg` draws a real diagram instead of a list of rows: tokens laid out left to right in dependency columns (primitives first, each token one column right of the deepest token it references), an arrow for every alias, from the token that holds it to the end of the referenced token's label (the direction the viewer uses), composite-member references dashed and named, a color swatch beside color tokens (resolved through alias chains), a `$type` chip, and descriptions as tooltips. The canvas is sized to its content: `width` is now a minimum rather than a fixed width, and labels are no longer clipped. Colors are concrete by default (dark on white), so a standalone `.svg` renders everywhere, including tools that left the old `currentColor` file blank; a page that inlines the SVG can retheme it with `--dtgraph-bg`, `--dtgraph-fg`, `--dtgraph-muted`, `--dtgraph-line`, `--dtgraph-alias` and `--dtgraph-composite`. `dtgraph render` and `<TokenGraph>` in static mode write the new diagram.

New exports `computeDependencyLevels`, `layeredColumns` and `tokenGroup` hold the column layout, which `@dtgraph/viewer`'s small-graph layout now shares (its positions are unchanged).
