# Miso landing UI

This guide covers the dark, monochrome landing page served at `/`: its look, tokens, building
blocks, motion system, illustrations and every section. It gives the exact values from the code, so
the same UI can be rebuilt in another project.

- Code: `frontend/app/components/site/` (this folder) and the page at `frontend/app/page.tsx`.
- No UI library, animation library, icon set or canvas library is used. It needs only React, Tailwind
  and the Inter font.

## Contents

1. [Look and principles](#1-look-and-principles)
2. [Stack and setup](#2-stack-and-setup)
3. [Page shell](#3-page-shell)
4. [Design tokens](#4-design-tokens)
5. [Building blocks](#5-building-blocks)
6. [Motion system](#6-motion-system)
7. [Objects (the illustrations)](#7-objects-the-illustrations)
8. [Sections, one by one](#8-sections-one-by-one)
9. [Brand: wordmark and mark](#9-brand-wordmark-and-mark)
10. [Accessibility](#10-accessibility)
11. [Gotchas](#11-gotchas)
12. [Reusing it in another project](#12-reusing-it-in-another-project)
13. [File map](#13-file-map)

---

## 1. Look and principles

- **Near-black and white.** The page is `#0f0f0f`. White is kept for what matters most. Everything
  else uses a ladder of greys. There is no accent colour.
- **Hairlines, not boxes.** Sections and cells are divided by 1px `#191919` rules. Cards appear only
  where something is meant to look like a product.
- **Inter, medium weight, tight tracking.** Headings use `font-medium` with negative letter spacing
  (`-0.045em` at section size).
- **Two-tone headings.** Every heading is two short lines: the first white, the second grey
  (`#a9a9a9`). A grey lead paragraph (`#bcbcbc`) follows.
- **One object per section, never repeated.** Each section has its own illustration. They are drawn
  in **dots** (dithered globe, moon, dotted wordmark), **hairlines** (outline shapes, snake line,
  instruments, brackets) or **engraving lines** (the stamp), always monochrome.
- **Motion follows the scroll.** Most animation is driven by how far a section has scrolled, not by
  timers. This keeps it calm, reversible and impossible to miss. Every animation has a final state
  for reduced motion.
- **Real numbers only.** Limits and prices come from the app's real plan data (`PLAN_LIMITS`). No
  invented customers or statistics.
- **Readable copy.** Paragraphs are 13–15px. The 11px mono size is only for captions and labels.

## 2. Stack and setup

| Part | Used here |
| --- | --- |
| Framework | Next.js 16 (App Router), React 19, TypeScript |
| Styling | Tailwind CSS 4, CSS-first (no `tailwind.config`), values written inline as arbitrary values (`bg-[#0f0f0f]`) |
| Font | Inter Variable from `@fontsource-variable/inter` (the `opsz` build) |
| Other runtime deps | none |

Install the font:

```bash
pnpm add @fontsource-variable/inter
```

In your global CSS:

```css
@import "tailwindcss";
@import "@fontsource-variable/inter/opsz.css";

@theme inline {
  --font-sans: "Inter Variable", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
  --font-mono: ui-monospace, "SF Mono", SFMono-Regular, Menlo, Consolas, monospace;
}
```

Imports use the alias `@/*` → project root (`"paths": { "@/*": ["./*"] }` in `tsconfig.json`), as in
`@/app/components/site/Nav`. Inside the folder, imports are relative (`../useScroll`).

The root layout sets `<html lang="en" className="dark">` and the viewport's
`colorScheme: "dark"`. The landing page paints its own background, so it does not depend on the app's
theme variables.

## 3. Page shell

```tsx
// app/page.tsx (server component)
export default function MisoLanding() {
  return (
    <div className="min-h-screen overflow-x-clip bg-[#0f0f0f] font-sans antialiased [font-optical-sizing:none]">
      <Nav />
      <main>
        <Hero />
        <Sources />
        <Features />
        <div id="product" className="scroll-mt-[80px] pb-[160px] pt-[64px]"><DeepDive /></div>
        <div id="how" className="scroll-mt-[80px] pb-[160px]"><HowItWorks /></div>
        <div id="follow-ups" className="scroll-mt-[80px] pb-[160px]"><FollowUps /></div>
        <div id="safety" className="scroll-mt-[80px] pb-[160px]"><Safety /></div>
        <div id="extension" className="scroll-mt-[80px] pb-[160px]"><Extension /></div>
        <div id="pricing" className="scroll-mt-[80px] pb-[160px]"><Pricing /></div>
        <div id="faq" className="scroll-mt-[80px] pb-[160px]"><Faq /></div>
      </main>
      <Closing />
    </div>
  );
}
```

- `overflow-x-clip` stops objects that bleed past the edge from causing sideways scroll. Unlike
  `overflow-hidden`, it keeps `position: sticky` working; the follow-ups moon is sticky.
- `antialiased` and `[font-optical-sizing:none]` keep Inter's letterforms the same at every size.
  Large headings would otherwise switch to the display cut.
- The section wrappers carry three things:
  - the anchor `id` that the nav and footer link to;
  - `scroll-mt-[80px]`, so a jump lands below the nav;
  - `pb-[160px]`, the vertical rhythm between sections.
- The page is a server component. Only sections that read the scroll or hold state are
  `"use client"`.

## 4. Design tokens

### Colour

| Role | Value | Used for |
| --- | --- | --- |
| Page | `#0f0f0f` | page background, deep-dive stages, the step rings in how-it-works |
| Pit | `#070707` | the receipt printer slot |
| Hairline | `#191919` | section rules, grid lines, footer rules |
| Card hairline | `#1d1d1d` `#222` `#232323` | browser frame, product cards |
| Card | `#141414` | product mock cards, follow-up beats |
| Raised card | `#151515` / `#1a1a1a` | FAQ card front / back, the reply beat |
| Control | `#1d1d1d`, hover `#252525`, border `#2b2b2b` | secondary buttons |
| Track (off) | `#262626` `#2a2a2a` | unlit dots and ticks, dashed routes |
| Muted border | `#303030` `#333` `#3a3a3a` `#444` | pills, check circles, raised cards |
| White | `#ffffff` | heading line 1, key numbers |
| Near-white | `#ededed` `#e8e8e8` | button text, lit objects, active marks |
| Lead | `#bcbcbc` | lead paragraph under a heading |
| Heading grey | `#a9a9a9` | heading line 2 |
| Body | `#a8a8a8` | body copy in cards and rows |
| Quiet | `#8a8a8a` | footer links and blurb |
| Caption | `#7a7a7a` `#6b6b6b` `#666` | eyebrows, mono captions |
| Faint | `#5f5f5f` `#555` | footer base line, step numbers |
| Paper | `#ecebe6` (stamp), `#efeee9` (receipt) | light objects |
| Ink | `#1b1b1a` (stamp), `#141414` (receipt) | text and lines on paper |

### Type

The font is Inter Variable. Weights used: 450 for the wordmark, 500 for headings and links, 600 for
buttons and figures.

| Style | Size / line height | Tracking | Colour | Used for |
| --- | --- | --- | --- | --- |
| Display | `clamp(32px,3.2vw,46px)` / `1.04` | `-0.045em` | white, then `#a9a9a9` | hero `h1` |
| Closing | `44px/48px`, `md:52px/56px` | `-0.05em` | white, then `#a9a9a9` | closing `h2` |
| Section | `34px/40px` | `-0.045em` | white, then `#a9a9a9` | every section `h2` |
| FAQ card | `27px/34px` (`23px/30px` on phones) | `-0.035em` | white | the question on a card |
| Row title | `26px/32px` | `-0.04em` | white | deep-dive `h3` |
| Step title | `20px` | `-0.035em` | white | how-it-works `h3` |
| Card title | `17px` | `-0.03em` | white | safety, extension and pricing `h3` |
| Feature | `15.5px/20px` | `-0.01em` | white | features `h3` |
| Lead | `14.5px/20px` (hero and closing: `15px/23px`) | `-0.01em` | `#bcbcbc` | under headings |
| Body | `13px/20px` to `14.5px/22px` | `0` to `-0.01em` | `#a8a8a8` | cards, rows |
| Nav link | `13px`, medium | `-0.01em` | `#e8e8e8` | nav |
| Button | `11.5px` (hero `11px`, closing `12px`), semibold | `-0.01em` | see buttons | all buttons |
| Mono caption | `11px` mono (`10.5px` for small labels) | – | `#666` | eyebrows, timings, labels |
| Wordmark | `22px`, weight `450` | `-0.03em` | white | "miso" in the nav and footer |

### Layout

- **Container** (every section): `mx-auto max-w-[1144px] px-6 lg:px-0`.
- **Rhythm:** `pb-[160px]` between sections. Heading to content is usually `mt-[80px]`; the range is
  `mt-[72px]` to `mt-[150px]`.
- **Breakpoints:** Tailwind defaults. Two-column layouts start at `md` (768px). Nav links show at `lg`
  (1024px).
- **Hairline cell grid:** the grid is `grid border-y border-[#191919] md:grid-cols-3`. Each cell is
  `border-[#191919] ${i ? "border-t md:border-l md:border-t-0" : ""}`: stacked rules on mobile,
  column rules on desktop.

### Radius

| Element | Radius |
| --- | --- |
| Buttons | `7px` |
| Cards | `10px` |
| Browser frame | `12px` |
| FAQ cards | `16px` |
| Logo tile | `15/64` of its size |
| Pills, dots | `rounded-full` |

### Shadow and glow

| Use | Class |
| --- | --- |
| Card lift | `shadow-[0_20px_60px_-20px_rgba(0,0,0,0.8)]` |
| Popup lift | `shadow-[0_24px_70px_-20px_rgba(0,0,0,0.9)]` |
| FAQ card lift | `shadow-[0_30px_80px_-30px_rgba(0,0,0,0.95)]` |
| Primary button | `shadow-[0_2px_10px_rgba(0,0,0,0.55),inset_0_-1px_0_rgba(0,0,0,0.12)]` |
| Secondary button | `shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]` |
| Glowing line | `shadow-[0_0_8px_rgba(255,255,255,0.35)]` |
| Glowing dot | `shadow-[0_0_12px_4px_rgba(255,255,255,0.35)]` |
| Object drop (the stamp) | `drop-shadow-[0_30px_50px_rgba(0,0,0,0.8)]` |

### Easing and duration

| Motion | Classes |
| --- | --- |
| Reveal | `duration-700 ease-[cubic-bezier(0.22,1,0.36,1)]` |
| Deck moves | `duration-500 ease-[cubic-bezier(.2,.8,.2,1)]` |
| Card flips | `duration-[650ms] ease-[cubic-bezier(.2,.8,.2,1)]` |
| Small state changes | `duration-300`, or `duration-500 ease-out` |

## 5. Building blocks

### Section heading

Each section has its own heading component (`DeepDiveHeading`, `SafetyHeading`, …). They all share
this shape:

```tsx
<div>
  <h2 className="text-[34px] font-medium leading-[40px] tracking-[-0.045em]">
    <span className="block text-white">Every step to the offer.</span>
    <span className="block text-[#a9a9a9]">All in one place.</span>
  </h2>
  <p className="mt-[24px] text-[14.5px] leading-5 tracking-[-0.01em] text-[#bcbcbc]">
    Find roles, reach the right person, follow up and track every reply, all from your own inbox.
  </p>
</div>
```

In a new project, one shared component is simpler:

```tsx
export function SectionHeading({ title, sub, lead, center = false }: {
  title: string; sub: string; lead?: React.ReactNode; center?: boolean;
}) {
  return (
    <div className={center ? "text-center" : ""}>
      <h2 className="text-[34px] font-medium leading-[40px] tracking-[-0.045em]">
        <span className="block text-white">{title}</span>
        <span className="block text-[#a9a9a9]">{sub}</span>
      </h2>
      {lead && (
        <p className={`mt-[24px] max-w-[520px] text-[14.5px] leading-5 tracking-[-0.01em] text-[#bcbcbc] ${center ? "mx-auto" : ""}`}>
          {lead}
        </p>
      )}
    </div>
  );
}
```

### Buttons

Every button is 36px tall (38px in the closing section) with a 7px radius and semibold 11.5px text.

**Primary**: white with a soft metal gradient. Used for the main action in each place.

```
flex h-[36px] items-center rounded-[7px] border border-white/70
bg-[linear-gradient(180deg,#ffffff_0%,#f1f1f1_40%,#d2d2d2_100%)] px-[16px]
text-[11.5px] font-semibold tracking-[-0.01em] text-[#161616]
shadow-[0_2px_10px_rgba(0,0,0,0.55),inset_0_-1px_0_rgba(0,0,0,0.12)]
transition-[filter] hover:brightness-105
```

**Secondary**: dark, with a 1px top highlight.

```
flex h-[36px] items-center rounded-[7px] border border-[#2b2b2b] bg-[#1d1d1d] px-[14px]
text-[11.5px] font-semibold tracking-[-0.01em] text-[#ededed]
shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] transition-colors hover:bg-[#252525]
```

**Silver**: the nav's "Sign up". A mid-grey metal, so it doesn't compete with the hero's white button.

```
flex h-[36px] items-center rounded-[7px] border border-[#5b5b5f]
bg-[linear-gradient(180deg,#78787c_0%,#5a5a5e_45%,#434346_100%)] px-[15px]
text-[11.5px] font-semibold tracking-[-0.01em] text-white
shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_1px_2px_rgba(0,0,0,0.6)]
transition-[filter] hover:brightness-110
```

**Text link** (nav): `text-[13px] font-medium tracking-[-0.01em] text-[#e8e8e8] hover:text-white`.

**Footer link:** `text-[13px] text-[#8a8a8a] transition-colors hover:text-white`.

### Card

Used where something should look like a piece of product (score card, popup, draft, …):

```
rounded-[10px] border border-[#232323] bg-[#141414] shadow-[0_20px_60px_-20px_rgba(0,0,0,0.8)]
```

### Check circle, pill, caption

```tsx
// check in a circle
<span className="flex size-[18px] items-center justify-center rounded-full border border-[#333] text-[#e8e8e8]">
  <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden>
    <path d="M2.5 6.2 5 8.5l4.5-5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
</span>

// pill / status tag
<span className="rounded-full border border-[#333] px-2 py-[2px] text-[10.5px] text-[#9a9a9a]">Sent</span>
// active: border-[#e8e8e8] text-white · cancelled: border-dashed border-[#3a3a3a] text-[#5f5f5f]

// mono caption
<p className="font-mono text-[11px] text-[#666]">90 s to 7 min between sends</p>

// numbered eyebrow (deep dive)
<p className="flex items-center gap-3 text-[12px] font-medium tracking-[-0.01em] text-[#7a7a7a]">
  <span className="font-mono text-[11px] text-[#555]">01</span>Jobs
</p>
```

### Backgrounds

```ts
// Stage behind the deep-dive mocks: a faint 8px dot grid with light rising from the bottom.
export const STAGE_BG = [
  "radial-gradient(60% 55% at 50% 100%, rgba(255,255,255,0.07), rgba(255,255,255,0) 100%)",
  "radial-gradient(rgba(255,255,255,0.07) 1px, transparent 1px)",
].join(",");
// style={{ backgroundImage: STAGE_BG, backgroundSize: "100% 100%, 8px 8px" }}

// Features panel: light rising from the bottom edge, stronger where the columns meet.
const PANEL_BG = [
  ...[0, 25, 50, 75, 100].map(
    (x) => `radial-gradient(70px 125px at ${x}% 100%, rgba(255,255,255,0.075), rgba(255,255,255,0) 100%)`,
  ),
  "linear-gradient(180deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0.008) 45%, rgba(255,255,255,0.045) 72%, rgba(255,255,255,0.155) 100%)",
].join(",");
```

Dashed hairline (the how-it-works track): `h-px bg-[repeating-linear-gradient(90deg,#2a2a2a_0_3px,transparent_3px_8px)]`.

### Reveal

Items appear by rising 16px, sharpening from a 3px blur and fading in. They are staggered 110ms
apart:

```ts
const step = `transition-[opacity,translate,filter] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
  on ? "translate-y-0 opacity-100 blur-0" : "translate-y-4 opacity-0 blur-[3px]"
}`;
const delay = (n: number) => ({ transitionDelay: on ? `${n * 110}ms` : "0ms" });
// <h3 className={step} style={delay(1)}>…</h3>
```

`on` comes from the scroll (see the next section). Note `translate` in the transition list, not
`transform` (see [Gotchas](#11-gotchas)).

## 6. Motion system

There are two hooks, and every animation is built from them.

### `useScrollProgress(ref, { from, to, through })` (`useScroll.ts`)

It returns a number from 0 to 1 that tracks how far an element has moved up the viewport. `from` and
`to` are fractions of the viewport height measured from the top.

- **Default mode:** 0 while the element's top is below `from × viewport height`, rising to 1 when its
  top reaches `to × viewport height`. Use it for "play as it comes into view".
- **`through: true`:** runs from the element's top reaching `from` until its bottom reaches `from`.
  Use it for tall lists, where progress should last the whole scroll.
- Scroll and resize events are passive and throttled to one animation frame.
- With reduced motion it returns 1, so everything shows in its final state.

```ts
"use client";
import { type RefObject, useEffect, useState } from "react";

export function useScrollProgress(ref: RefObject<Element | null>, { from = 0.85, to = 0.4, through = false } = {}) {
  const [p, setP] = useState(0);
  useEffect(() => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    const update = () => {
      raf = 0;
      const el = ref.current;
      if (!el) return;
      if (still) return setP(1);
      const r = el.getBoundingClientRect();
      const vh = window.innerHeight;
      const raw = through ? (vh * from - r.top) / Math.max(1, r.height) : (vh * from - r.top) / (vh * (from - to));
      setP(Math.min(1, Math.max(0, raw)));
    };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(update); };
    raf = requestAnimationFrame(update);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [ref, from, to, through]);
  return p;
}
```

Patterns used with it:

| Pattern | Code | Where |
| --- | --- | --- |
| Draw a line | `` style={{ width: `${p * 100}%` }} `` | how-it-works track |
| Light items in order | `const on = p >= i / n \|\| p === 1` | steps, follow-up beats |
| Stagger columns | `p={(p - i * 0.12) / 0.64}` | pricing receipts |
| Use part of the range | `const beam = Math.min(1, p / 0.5)` | extension scan beam |
| Trigger once past a point | `const stamped = p > 0.7` | the postmark |
| Ease the value | `const e = 1 - Math.pow(1 - p, 2)` | receipt print-out |
| Count up | `{Math.round(score * p)}` | health dial |
| Fan out | `translateY(${k * 20 * fan}px) rotate(…)` | FAQ deck |

Per-frame values go in `style` (transform, width, top). Discrete states (`on`/off) use classes with
a transition.

### `useCanvasLoop(draw)` (`objects/canvas.ts`)

It gives a canvas sized to its CSS box and to the screen's pixel ratio (capped at 2), redrawn every
frame while it is on screen.

- `draw(ctx, width, seconds)` receives a cleared context.
- Read the height with `ctx.canvas.clientHeight`.
- It pauses off screen (IntersectionObserver) and resizes with ResizeObserver.
- With reduced motion it draws one still frame.

```tsx
const ref = useCanvasLoop((ctx, size, t) => {
  ctx.fillStyle = "rgba(255,255,255,0.9)";
  ctx.fillRect(size / 2 + Math.sin(t) * 40, 20, 3, 3);
});
return <canvas ref={ref} aria-hidden className="size-[400px]" />;
```

### Dithering (the dot look)

The globe and the moon use **ordered dithering**. A brightness value `b` (0–1) is computed per grid
cell, and the dot is drawn only if `b` beats that cell's 4×4 Bayer threshold. This gives a clean
halftone with no randomness and no flicker:

```ts
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
for (let j = 0, y = pitch / 2; y < h; j++, y += pitch)
  for (let i = 0, x = pitch / 2; x < w; i++, x += pitch) {
    const b = brightness(x, y);                 // your shading
    if (b <= BAYER[(j % 4) * 4 + (i % 4)]) continue;
    ctx.fillStyle = `rgba(255,255,255,${0.35 + 0.6 * Math.min(1, b)})`;
    ctx.fillRect(x - dot / 2, y - dot / 2, dot, dot);  // square dots
  }
```

Texture comes from cheap value noise (`hash` → `noise` → `fbm`). Both files contain small copies.

### Rules followed everywhere

1. Scroll listeners are passive and update at most once per animation frame.
2. Reduced motion always gets the finished state: progress is 1 and canvases draw one frame.
3. Canvases pause off screen and cap the pixel ratio at 2.
4. No `setState` directly in an effect body (React 19 hooks lint). State is set inside rAF, observer
   or event callbacks.
5. Numbers computed for SVG attributes are rounded to 2 decimals, so server and browser HTML match.
6. Nothing animates on a timer unless it's ambient. The globe spin, moon drift and pulse line are
   ambient; everything else follows the scroll or a click.

## 7. Objects (the illustrations)

| Object | File | Drawn with | Props | Motion |
| --- | --- | --- | --- | --- |
| Dithered globe | `DitherGlobe.tsx` | canvas, square dots, Bayer dither | `className` | slow spin (0.025 rad/s, 20 fps), pauses off screen |
| Outline shapes | `Features.tsx` | SVG, 1px `#d4d4d4` non-scaling strokes | – | static |
| Snake line | `deepdive/DeepDive.tsx` | SVG path measured through the panels | – | draws to the reader's eye line (62% of the viewport) |
| Numbered track | `setup/HowItWorks.tsx` | dashed hairline, solid hairline, glowing tip | – | width follows scroll |
| Dithered moon | `objects/DitherMoon.tsx` | canvas, Bayer dither | `phase` 0 (new) → 1 (full) | phase follows scroll, craters drift |
| Warm-up ramp | `objects/Instruments.tsx` → `RampBars` | SVG dot columns | `p` | columns light day by day |
| Pulse line | `objects/Instruments.tsx` → `PulseLine` | canvas | – | ambient drift, one spike per send |
| Health dial | `objects/Instruments.tsx` → `HealthDial` | SVG ticks on a 270° arc | `p`, `score` | ticks and number count up |
| Scan beam and brackets | `extension/Extension.tsx` | gradient band, corner brackets | – | beam sweeps, brackets lock on |
| Browser frame and popup | `extension/shared.tsx` | HTML | `url`, `lit` / `step` | popup rows reveal one by one |
| Receipt | `objects/Receipt.tsx` | HTML, zigzag CSS mask, SVG barcode | `title`, `rows`, `total`, `light`, `p` | prints out of a slot |
| Card deck | `faq/Faq.tsx` | HTML cards, 3D flip | – | fans out on scroll; flip and throw on click |
| Postage stamp | `objects/Stamp.tsx` → `Stamp` | SVG engraving lines, perforation mask | `className` | settles in on scroll |
| Postmark | `objects/Stamp.tsx` → `Postmark` | SVG rings, ring text, wavy lines | `className`, `style` | lands on the stamp (`mix-blend-difference`) |
| Dotted wordmark | `objects/Wordmark.tsx` | SVG text filled with a dot pattern, masks | `word`, `p` | fills bottom-up on scroll; dots under the pointer light up |
| Logo mark | `brand/Mark.tsx` | SVG, engraving lines clipped to an M | `size`, `className` | static |

Notes on a few:

- **Globe.**
  - Geometry is laid out on a 1440px frame and scales down below that.
  - It is the top cap of a huge ellipse (centre far below the canvas) with a bright atmosphere rim
    plus a blurred glow stroke.
  - Its placement in the hero:
    `relative z-0 -mt-[min(89px,6.18vw)] block h-[min(346px,24.03vw)] w-full`.
- **Snake line.**
  - The path runs down the middle of each visual, with an S-curve to the next one.
  - It is sampled once (401 points) after layout, so scrolling only looks up a length.
  - It is drawn three times: a faint dashed full route (`#2a2a2a`, `3 5`), the travelled part with a
    gradient that fades at both ends, and a blurred glow copy.
  - The tip is a dot with a soft halo.
- **Receipt.**
  - The torn edge is a CSS mask: a `linear-gradient` for the body plus a `conic-gradient` zigzag
    repeated 14px × 7px along the bottom.
  - The paper slides out with `translateY(-(1 - e) * 100%)` inside an `overflow-hidden` slot.
- **Card flip.**
  - The rotation sits on the flipping element itself: `transform: perspective(1400px) rotateY(…)`.
  - Both faces use `[backface-visibility:hidden]`; the back face is `[transform:rotateY(180deg)]`.
- **Stamp.**
  - Perforations are circles cut out with a mask along each edge.
  - The picture is only horizontal lines. They are thicker where the area is darker: sky lines thin
    out toward the horizon, the sun is drawn as rings only, and the hills use heavy lines.
- **Postmark.** It uses `text-white mix-blend-difference`, so it reads dark on the paper and light on
  the page.
- **Dotted wordmark.** The `<text>` is stretched to the full width with
  `textLength` + `lengthAdjust="spacing"`. Three layers are stacked:
  1. a `#262626` outline;
  2. a dot-pattern fill under a rising linear mask driven by `p`;
  3. a dot fill under a radial mask that follows the pointer.

## 8. Sections, one by one

Content (copy, lists, numbers) sits in each section's `shared.tsx`, or at the top of the file, so
text can change without touching layout.

| # | Section | Anchor | Files | Object | Driven by |
| --- | --- | --- | --- | --- | --- |
| 1 | Nav | – | `Nav.tsx` | wordmark (+ mark) | – |
| 2 | Hero | – | `Hero.tsx`, `DitherGlobe.tsx` | dithered globe | ambient spin |
| 3 | Sources row | – | `Sources.tsx` | four source logos | – |
| 4 | Features | – | `Features.tsx` | circle, square, triangle, hexagon outlines | – |
| 5 | Deep dive | `#product` | `deepdive/DeepDive.tsx`, `deepdive/Mockups.tsx` | snake line + product mocks | scroll (eye line) |
| 6 | How it works | `#how` | `setup/HowItWorks.tsx`, `setup/shared.tsx` | numbered track | scroll |
| 7 | Follow-ups | `#follow-ups` | `followups/FollowUps.tsx`, `followups/shared.tsx`, `objects/DitherMoon.tsx` | dithered moon | scroll (`through`) |
| 8 | Inbox safety | `#safety` | `safety/Safety.tsx`, `safety/shared.tsx`, `objects/Instruments.tsx` | three instruments | scroll + ambient |
| 9 | Chrome extension | `#extension` | `extension/Extension.tsx`, `extension/shared.tsx` | scan beam, brackets, popup | scroll |
| 10 | Pricing | `#pricing` | `pricing/Pricing.tsx`, `pricing/shared.tsx`, `objects/Receipt.tsx` | receipts | scroll |
| 11 | FAQ | `#faq` | `faq/Faq.tsx`, `faq/shared.tsx` | card deck | scroll + click |
| 12 | Closing + footer | – | `cta/Closing.tsx`, `cta/shared.tsx`, `objects/Stamp.tsx`, `objects/Wordmark.tsx` | stamp, postmark, dotted wordmark | scroll + pointer |

### 1. Nav

- Bar: `relative z-20` header containing a `h-[62px]` row in the container. It sits over the hero and
  does not stick.
- Left: the mark (26px), then the wordmark (22px, weight 450, `-0.03em`), 9px apart.
- Centre: five anchor links, `gap-[26px]`, absolutely placed at `left-[calc(50%-286px)]`, shown from
  `lg`.
- Right: the text links "Pricing" and "Download", GitHub's mark, then the secondary **Sign in** and the silver **Sign up**.
  While there's no online version to sign up for (`open` is false), the last two make room for a silver **Get Miso**.

### 2. Hero

- Centred column with top padding `pt-[clamp(140px,18.6vw,268px)]`.
- The `h1` is a two-tone display heading that says what Miso does. On a phone its size follows the width, so each half
  stays on one line. Below it is a 15px `#bcbcbc` lead, on two lines from `sm` up. Then the two ways to use Miso
  (`Ways.tsx`), `mt-[31px]`: a white card for the laptop and a dark one for online, 54px high, each with a title and its price. The dark one says "coming soon" while `open` is false.
- The globe is pulled up under the cards with a negative margin, so they sit on the rim.

### 3. Sources row

- A centred one-liner: a white phrase followed by a grey phrase.
- Below it, a `grid-cols-2 md:grid-cols-4` row of 162px-tall cells with hairline borders. Each cell
  holds a small abstract grey icon and a name (14px medium `#a8a8a8`).
- Small `nudge` translations align the icons optically.

### 4. Features

- Heading at `mt-[189px]`.
- A 230px panel with `PANEL_BG`. Its four columns each hold a centred outline shape at 87px from the
  top.
- Below the panel, four columns each with a title (15.5px) and two lines of body (13px `#a8a8a8`).
- On mobile the shapes move above each column.

### 5. Deep dive (`#product`)

- Four rows, text and visual alternating sides (`md:grid-cols-2 md:gap-[72px]`, `space-y-[150px]`).
- Each visual is a `h-[380px]` panel with a `#191919` border, holding a product mock on `STAGE_BG`.
- The snake line connects the panels. Each row's text reveals (eyebrow, title, body, staggered) when
  the line reaches it, and its mock scales from 0.97 and brightens.

### 6. How it works (`#how`)

- Three columns on a track. A dashed hairline is drawn over by a solid glowing line as you scroll.
- Each step has:
  - a 13px ring that fills;
  - a 64px outlined number (`text-transparent` with `-webkit-text-stroke`, from `#333` to
    `#9a9a9a`);
  - a title, body and mono time (`≈ 0:40`).
- Each step reveals as the line arrives.

### 7. Follow-ups (`#follow-ups`)

- Left: the email thread as cards. Each card has a mono day, a title and a status pill.
- Card states:
  - sent: `#141414`;
  - reply: indented `ml-12`, `#1a1a1a`, brighter border;
  - cancelled: dashed border, struck-through title.
- Right, sticky at `top-[18vh]`: a 400px dithered moon that waxes from new to full across the thread,
  with a mono caption of the current beat.

### 8. Inbox safety (`#safety`)

- A three-cell hairline grid of instruments (warm-up ramp, pulse line, health dial), each above a
  caption, title and body.
- Under it, a second three-cell row with check circles for the other safeguards.

### 9. Chrome extension (`#extension`)

- A browser frame (traffic lights, URL pill, toolbar mark) around a mock careers page.
- A scan band sweeps down. Corner brackets lock onto the title, company and description, with mono
  labels to the right.
- The popup then drops in at the top right and reveals its rows one by one.
- Below, a hairline row of four cells (two by two on tablets) explains each kind of page.

### 10. Pricing (`#pricing`)

- Three columns: on your laptop, online, for a college. Each has a header (name + price), a receipt, a blurb and a
  button. The free one prints on white paper and gets the primary button.
- Receipt rows are computed from `PLAN_LIMITS`, with Yes/No values; "No" is dimmed. Keep a label and its value under 32
  characters together, or the row breaks on a phone.
- What can't be bought yet says "Coming soon" in place of its button (`tiers(online)`).
- The receipts print one after another as you scroll.

### 11. FAQ (`#faq`)

- A centred heading.
- A fanned deck of 300px cards (`max-w-[580px]`):
  - the top card flips on click to show the answer;
  - Next throws the top card off to the left;
  - Back brings it back.
- Controls: Back, dot indicators (not on phones, where they don't fit), Answer/Question, and a primary Next.
- Only the top card takes clicks. The hidden ones reach over the controls, so they let clicks through.
- The deck is `aria-hidden`; a visually hidden `<dl>` holds every question and answer for screen
  readers.

### 12. Closing + footer

- Two columns: the closing copy (44/52px heading, lead, the two ways as in the hero) and the stamp.
- The stamp tilts in as you scroll. Past 70% progress, the postmark lands with a quick scale-down.
- The stamp area uses `aspect-[460/440]` with positions in percent, so it scales on phones.
- The footer has a wordmark, a blurb and the repository, then three link columns (Product, Get Miso, Open source), then a base
  row with © and a one-line promise.
- The giant dotted wordmark is the last thing on the page. It sits in an `overflow-hidden` box,
  shifted `translate-y-[9%]`, so its bottom is cut by the page edge.

## 9. Brand: wordmark and mark

- **Wordmark:** "miso", lowercase, Inter 22px, weight 450, tracking `-0.03em`, white. Used in the
  nav and footer. In running text the name is written "Miso".
- **Giant wordmark:** `<Wordmark word="miso" p={…} />` at full container width.
- **Mark:** `brand/Mark.tsx` → `<Mark size={…} />`. It is a heavy geometric M cut from engraving
  lines on a dark tile (`#151515`, border `#2c2c2c`, radius 15/64). The lines are hairlines at the top
  and thicken into an almost solid base, like the engraving on the stamp. Below 40px it switches to 8
  heavier lines and a thicker outline, so it stays sharp at 16px.
- **Where it appears:**
  - the nav, at 26px before the wordmark, 9px apart;
  - the footer, at the same size;
  - the extension mock's toolbar, at 20px;
  - the app logo (`components/Logo.tsx`);
  - the favicon (`app/icon.svg`, the small version);
  - the Chrome extension icons (`extension/icon-*.png`).

## 10. Accessibility

- Decorative canvases and SVGs are `aria-hidden`. The dotted wordmark is `role="img"` with
  `aria-label`.
- The FAQ deck is hidden from assistive tech and mirrored by an `sr-only` `<dl>`.
- `prefers-reduced-motion` gives the finished state everywhere: no scroll-scrubbing and no ambient
  loops.
- Every link and button is a real `<a>`/`<Link>` or `<button>`, with visible text or an `aria-label`
  (the FAQ dot buttons).
- Section copy is `#a8a8a8` or lighter on `#0f0f0f`; the footer uses `#8a8a8a`. The darkest grey,
  `#666`, is kept for short mono labels, never sentences.

## 11. Gotchas

1. **Tailwind 4 transforms are separate properties.** `translate-*`, `scale-*` and `rotate-*` compile
   to the CSS `translate`, `scale` and `rotate` properties, not `transform`. So
   `transition-[opacity,transform]` will **not** animate `translate-y-4 → translate-y-0`. List the
   real property: `transition-[opacity,translate,filter]`, `transition-[opacity,scale]`. Keep
   `transform` in the list only when you set an inline `style={{ transform }}`.
2. **3D flips.** A `perspective` on a grandparent doesn't apply through a transformed parent. Put
   `perspective()` in the flipping element's own `transform`.
3. **Hydration.** Round computed SVG coordinates (`Math.round(n * 100) / 100`). Don't read `window`
   or random values during render.
4. **SVG ids.** Gradients, masks and clip paths need unique ids when an object can appear more than
   once. Use `useId()` and strip characters that break `url(#…)`:
   `useId().replace(/[^a-zA-Z0-9_-]/g, "")`.
5. **Server and client.** A server component can render a `"use client"` component, but it can't
   import plain values (arrays, helpers) from a `"use client"` file. Keep data in files without the
   directive (the `shared.tsx` files).
6. **Sideways scroll.** Objects that bleed (the postmark's wavy lines) need a clip. Use
   `overflow-x-clip` on the page and section wrappers; `overflow-hidden` would break sticky.
7. **Canvas size.** Size the canvas from `clientWidth`/`clientHeight × devicePixelRatio`, then
   `setTransform(dpr, …)` so drawing code works in CSS pixels.
8. **Keyframes without touching global CSS.** Nothing here needs keyframes. If a new object does,
   render a `<style>` tag with them next to it instead of editing the global stylesheet.

## 12. Reusing it in another project

1. Set up Next.js (App Router), React 19, Tailwind 4 and the Inter font as in
   [Stack and setup](#2-stack-and-setup).
2. Copy `components/site/` and the page file. Fix the import alias if yours differs from `@/`.
3. Replace the `shared` package imports: `PLAN_LIMITS` is used by `pricing/` and `faq/shared.tsx`.
   Put your own plan numbers in a local object with the same fields, or rewrite `rowsFor()` in
   `pricing/Pricing.tsx`. `page.tsx` asks `onlineNow()` in `services/api.ts` what is open; pass
   `{ open: true, payments: true }` if yours always is.
4. Change the copy in each section's `shared.tsx` (or the constants at the top of the file).
5. Change the brand text that lives inside objects:
   - `Receipt` prints "MISO" at the top;
   - `Stamp` prints "MISO", "1 EMAIL" and "FIRST CLASS · YOUR OWN INBOX";
   - `Postmark` prints "SENT FROM YOUR OWN INBOX", "10:00" and "THEIR TIME";
   - `Wordmark` takes the word as a prop;
   - the extension's toolbar mark shows "m".
6. Point the buttons at your routes. They link to `/download`, `/auth/signup`, `/auth/signin` and the repository
   (`app/lib/project.ts`).
7. Drop sections you don't need. Each section is independent; remove its wrapper and anchor, and its
   nav and footer links.
8. Keep the rhythm: same container, `pb-[160px]` between sections, `mt-[80px]` from heading to
   content, and one new object per section.

## 13. File map

```
components/site/
├── README.md                 this guide
├── Nav.tsx                   nav bar
├── Hero.tsx                  hero copy
├── Ways.tsx                  on your laptop, or online: the two main buttons
├── DitherGlobe.tsx           the hero's dithered planet (canvas)
├── Sources.tsx               job-source logo row
├── Features.tsx              four features with outline shapes
├── useScroll.ts              useScrollProgress
├── brand/
│   ├── Mark.tsx              the logo mark
│   ├── GitHub.tsx            GitHub's mark, and the link to the repository
│   └── SystemIcon.tsx        Windows, Mac and Linux, for the download page
├── objects/
│   ├── canvas.ts             useCanvasLoop
│   ├── DitherMoon.tsx        phased dithered moon (canvas)
│   ├── Instruments.tsx       RampBars, PulseLine, HealthDial
│   ├── Receipt.tsx           printing receipt
│   ├── Stamp.tsx             Stamp + Postmark
│   └── Wordmark.tsx          giant dotted wordmark
├── deepdive/
│   ├── DeepDive.tsx          rows + snake line
│   └── Mockups.tsx           four product mocks, heading, STAGE_BG
├── setup/                    how it works (HowItWorks.tsx, shared.tsx)
├── followups/                follow-ups (FollowUps.tsx, shared.tsx)
├── safety/                   inbox safety (Safety.tsx, shared.tsx)
├── extension/                Chrome extension (Extension.tsx, shared.tsx)
├── pricing/                  pricing (Pricing.tsx, shared.tsx)
├── faq/                      FAQ deck (Faq.tsx, shared.tsx)
└── cta/                      closing + footer (Closing.tsx, shared.tsx)

app/page.tsx                  assembles the page
app/download/page.tsx         the version for a laptop, in the same look
```
