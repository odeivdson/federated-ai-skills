# WCAG, Core Web Vitals & Client Security Checklist

Load this reference when auditing frontend code under `frontend-a11y-perf-audit`.

## 1. Accessibility (WCAG 2.1 AA)
- Semantic HTML (`button`, `nav`, `main`, heading hierarchy) over clickable `div`/`span`.
- Full keyboard navigation, visible focus ring, proper `aria-label`/`aria-describedby` on icon-only controls and dialogs, and focus trap/restore on modals.
- Form labels linked via `for`/`id`, accessible error messages (`aria-invalid` + `role="alert"`), and sufficient color contrast (`4.5:1` text / `3:1` large text & UI).

## 2. Core Web Vitals & Bundle Hygiene
- **LCP:** prioritize hero media (`fetchpriority="high"`), avoid render-blocking scripts/CSS.
- **INP:** avoid long main-thread tasks, unnecessary re-renders, and unthrottled scroll/resize/search handlers.
- **CLS:** set explicit `width`/`height` or `aspect-ratio` on images, embeds, and skeletons.
- **Bundle:** code-split heavy routes/charts, avoid importing entire icon/utility libraries, and verify tree-shaking.

## 3. Client Security & API Contracts
- No `dangerouslySetInnerHTML`/`innerHTML` with untrusted data without strict sanitization; zero secrets/admin tokens in client bundles or `localStorage`.
- Verify API client types/nullability/UTC date parsing match backend contracts (`contracts/`).
