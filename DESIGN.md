# Zyhuka Soft Studio

Modern claymorphism applied to Home, Playground, Monitor, Privacy, and Terms. This is an intentional redesign of the original frontend.

Light is the default, with porcelain background #eef0f7, surfaces #f7f8fc, lavender #7254c9, and mint #2d7b65. Saved preferences remain respected. Dark mode uses slate #1f2332, surfaces #2a3043, lavender #b7a1ff and mint #a5ddc6.

Clay surfaces combine diffuse outer shadows, inset highlights and recessed controls. Corners range from 14px controls to 28px cards. Low-opacity static CSS speckles add texture without procedural SVG filters or external assets. Satoshi and JetBrains Mono fonts remain local.

The floating header is constrained to 1152px. The hero combines typography and an interactive example console, switching to one column below 700px. Request/response examples are clearly labelled; real API execution remains in Playground. Feature cards, FAQ, endpoints, search, responses, monitor tables, dialogs and legal pages share the same tokens.

Sponsor sections, popups, links and production image files are removed. API and WebSocket configuration remains unchanged.

Motion includes short entry fades, button lift/compression, a console that straightens on focus, and two clay loading blocks. The decorative clay shapes sit still: an infinite float loop cannot be paused, so it was removed and the shapes keep their sculpted tilt instead. Mobile blur/shadows are lighter. Keyboard focus stays visible. Reduced-motion preferences disable movement. Copy feedback uses a polite live region, including a manual-copy message if clipboard permission fails.

Accessibility pass: light-mode muted text moved from #68708b to #5f6880 so it clears 4.5:1 on both the porcelain background and the tertiary surface (measured 4.88:1 and 4.66:1). Console meta text moved from 8-10px to 11-12px, tabs and icon buttons now meet the 44px tap target, and the hero gained a tablet state at 980px instead of jumping straight from desktop to phone. The inline theme fallback in index.html uses the same tokens as clay.css, so the first paint no longer flashes a different palette.

Styles live in src/clay.css; the hero and back-to-top control live in src/clay.js. Monitor/chart code loads on demand from src/monitor.js; production JS/CSS are minified. Historical screenshots under reference/ document the previous design. DOM tests do not establish pixel accuracy, canvas rendering or animation smoothness.
