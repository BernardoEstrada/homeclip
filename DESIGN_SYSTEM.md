# Design system integration

Homeclip uses [`@bernardoestrada/design-system`](https://github.com/BernardoEstrada/design-system) (GitHub Packages, **0.8.1**) for every UI component, its icons and the theme.

## Added to the design system for Homeclip (0.7.0 / 0.7.1)

| Component | Used for |
|---|---|
| `ChipGroup` | Bundle picker on the home page; groups, users, bundles and grants in the admin |
| `FileDrop` | Icon upload (click or drop, `accept` filtering, a preview slot) |
| `ThemePicker`, `listThemes()` (0.8.0 / 0.8.1) | Theme section of `/settings` |
| `MaskableIcon` / `MaskablePreview` / `ICON_SHAPES` | Clip icons everywhere (iOS shape) and the icon editor's shape row with the safe-zone ring |

## Where it's wired in

| File | What |
|---|---|
| `apps/web/package.json` | `"@bernardoestrada/design-system": "0.8.1"` |
| `.yarnrc.yml` | `@bernardoestrada` scope → `npm.pkg.github.com`, token from `NODE_AUTH_TOKEN`. The scope is exempt from the new-release age gate. |
| `apps/web/src/index.css` | Package CSS imported **before** Tailwind, then daisyUI with built-in themes off, plus `@source` on the package's `dist` |
| `apps/web/src/lib/theme.tsx` | `applyTheme('navigator', appearance)`. Appearance (system, light or dark) is a per-browser preference, toggled from the user menu. |
| `Dockerfile` (stage 1) | `--mount=type=secret,id=npm_token,env=NODE_AUTH_TOKEN` |
| `.github/workflows/*.yml` | `NODE_AUTH_TOKEN: secrets.PACKAGES_TOKEN \|\| secrets.GITHUB_TOKEN` |

Components used: `Alert`, `Badge`, `Button`, `ChipGroup`, `ColorPicker`, `Dropdown`, `FileDrop`, `Input`, `Loading`, `MaskableIcon`, `MaskablePreview`, `Modal`, `Textarea`, `Toast`, `Toggle`, plus icons from `/icons`.

## Suggested improvements

None of these block Homeclip.

1. **Bundle size.** The main chunk is ~340 KB (108 KB gzipped). Most of that is lucide, pulled in through the root export. Marking `lucide-react` as external and adding `"sideEffects": ["*.css"]` would let consumers tree-shake it. Pagebin reported the same.
2. **daisyUI build warnings.** Tailwind's optimizer warns "Invalid empty selector" for daisyUI's `.join` rules while building the consumer CSS. This is harmless but noisy, and probably needs a daisyUI bump upstream.
3. **`Modal` size prop.** Every admin modal passes `className="max-w-2xl"`. A `size` prop (`sm`/`md`/`lg`) would be tidier.
4. **`Range` component.** The icon editor uses a raw `<input type="range" class="range">` with a fieldset label. A `Range` that matches `Input` (label, hint, value display) would fit the set.
5. **Glass overrides leak into nested themes.** The app themes replace `bg-base-100` with `var(--glass-bg)`. Other themes don't define `--glass-bg`, so an element with `data-theme="vsdark"` inside a navigator page still gets navigator's glass background. `ThemePicker` works around this with inline `var(--color-base-100)`. A better fix would be to scope the overrides to the app themes' own selectors, or to give every theme a `--glass-bg` fallback.
6. **Disabled primary buttons.** In navigator-light a disabled `btn-primary` (e.g. Settings → Save before any change) keeps the gradient but its label is almost invisible.
7. **`MaskableIcon` shapes.** The shapes are approximations. If more apps use them, an option to render the exact iOS continuous-corner curve, or let consumers pass their own path, would help.
