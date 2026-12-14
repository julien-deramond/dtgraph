---
'@dtgraph/storybook': patch
---

Support Storybook 11. The panel reads the manager's light or dark theme from the manager state
instead of `useTheme` from `storybook/theming`, which Storybook 11 no longer types, and the
`storybook` peer dependency now accepts `^10.0.0 || ^11.0.0`.
