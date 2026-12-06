# Zyqentra Labs brand assets

Source: `zyqentra-labs-brand-sheet.png` (the brand sheet). The SVGs here are clean vector
versions traced from it; the wordmark is outlined Montserrat (OFL), so no font is needed.

| Color  | Hex       | Use                                    |
|--------|-----------|----------------------------------------|
| Ink    | `#080808` | Dark backgrounds, mark on light        |
| Orange | `#FF5A00` | The Q slash, primary actions, accents  |
| White  | `#FFFFFF` | Light backgrounds, mark on dark        |

Files (`-dark` = ink artwork for light backgrounds, `-light` = white artwork for dark backgrounds):

- `zq-mark-*.svg`: the ZQ monogram alone.
- `zyqentra-labs-wordmark-*.svg`: ZYQENTRA with LABS spaced between two rules.
- `zyqentra-labs-lockup-horizontal-*.svg`, `zyqentra-labs-lockup-stacked-*.svg`: mark + wordmark.
- `zq-app-icon-{dark,light,orange}.svg` and `-512.png`: rounded app-icon tiles.

Rules: the slash is always brand orange, except on the orange tile where it turns ink.
Keep clear space of at least the slash's width around the mark. Do not recolor the
letters orange, stretch, or add effects. White text on `#FF5A00` is only 3:1 contrast,
so small text on orange buttons is ink (`#080808`), which is 6.4:1.

In the console the same artwork lives in `apps/console/app/brand.jsx`
(`BrandMark`, `Wordmark`, `BrandLockup`, `Monogram`) and the colors are Tailwind tokens
in `apps/console/app/globals.css` (`brand-ink`, `brand-orange`, `brand-white`, and the
`orange-*` / `stone-*` scales retuned to the brand).
