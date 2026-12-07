# @dtgraph/core

## 0.2.0

### Minor Changes

- [#158](https://github.com/julien-deramond/dtgraph/pull/158) [`83e9839`](https://github.com/julien-deramond/dtgraph/commit/83e9839a366d0b69d1376481357260dfa12ee7a0) Thanks [@julien-deramond](https://github.com/julien-deramond)! - `renderTokenGraphToMermaid(graph, { fullPaths })` renders a token graph to Mermaid flowchart text,
  for pasting where Mermaid renders natively (GitHub and GitLab Markdown, Notion, most docs tools):
  one subgraph per top-level group, alias edges as solid arrows, composite-member edges as dotted
  arrows labeled with the member. Nodes are labeled with their path inside their top-level group
  (`primary.text` in the `button` subgraph), or their full path with `fullPaths: true`. Token names are escaped and node ids are built from a safe alphabet
  with a stable hash, so any token set gives one well-formed diagram whose ids don't change between
  runs.

## 0.1.1

### Patch Changes

- [#116](https://github.com/julien-deramond/dtgraph/pull/116) [`10a3ac3`](https://github.com/julien-deramond/dtgraph/commit/10a3ac355f5f323af0278b95e186c2da6c8662db) Thanks [@julien-deramond](https://github.com/julien-deramond)! - Harden `renderTokenGraphToSvg` against options that do not match their declared type. A
  declaration is not a runtime check, so the `width` option is now rounded and clamped to a usable
  pixel range, and anything that is not a finite number falls back to the default. The SVG's root
  attributes stay well-formed whatever a consumer forwards into it. Callers passing a sensible width
  see no change, beyond a fractional one now being rounded to a whole pixel.

## 0.1.0

### Minor Changes

- [#93](https://github.com/julien-deramond/dtgraph/pull/93) [`b9bd353`](https://github.com/julien-deramond/dtgraph/commit/b9bd353d73c38ccaba59988ea1c71defe9554a25) Thanks [@julien-deramond](https://github.com/julien-deramond)! - Initial public release.
