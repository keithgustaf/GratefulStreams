// Minimal inline SVG icon set (stroke based, Lucide-like geometry).
const P = {
  home: '<path d="M3 10.6 12 3l9 7.6"/><path d="M5.5 9.5V21h13V9.5"/><path d="M9.5 21v-6h5v6"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20.5 20.5-3.8-3.8"/>',
  compass: '<circle cx="12" cy="12" r="9.2"/><path d="m15.4 8.6-1.9 4.9-4.9 1.9 1.9-4.9z"/>',
  heart:
    '<path d="M12 20.3s-7.6-4.4-9.3-8.9C1.4 8 3.6 4.7 6.9 4.7c2 0 3.7 1.1 5.1 2.9 1.4-1.8 3.1-2.9 5.1-2.9 3.3 0 5.5 3.3 4.2 6.7-1.7 4.5-9.3 8.9-9.3 8.9Z"/>',
  heartFill:
    '<path d="M12 20.3s-7.6-4.4-9.3-8.9C1.4 8 3.6 4.7 6.9 4.7c2 0 3.7 1.1 5.1 2.9 1.4-1.8 3.1-2.9 5.1-2.9 3.3 0 5.5 3.3 4.2 6.7-1.7 4.5-9.3 8.9-9.3 8.9Z" fill="currentColor" stroke="none"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.2 2"/>',
  play: '<path d="M7.5 4.8v14.4L19.5 12z" fill="currentColor" stroke="none"/>',
  pause: '<rect x="6.2" y="4.5" width="4" height="15" rx="1" fill="currentColor" stroke="none"/><rect x="13.8" y="4.5" width="4" height="15" rx="1" fill="currentColor" stroke="none"/>',
  skipBack:
    '<path d="M19 5v14L8.5 12z" fill="currentColor" stroke="none"/><rect x="4.5" y="5" width="2.4" height="14" rx="1" fill="currentColor" stroke="none"/>',
  skipFwd:
    '<path d="M5 5v14l10.5-7z" fill="currentColor" stroke="none"/><rect x="17.1" y="5" width="2.4" height="14" rx="1" fill="currentColor" stroke="none"/>',
  shuffle:
    '<path d="M3 7h3.2c4.4 0 6.2 10 10.6 10H21"/><path d="m17.5 14 3.5 3-3.5 3"/><path d="M3 17h3.2c1.3 0 2.4-.9 3.5-2.1"/><path d="M13.5 8.6C14.5 7.6 15.6 7 17 7h4"/><path d="m17.5 4 3.5 3-3.5 3"/>',
  repeat:
    '<path d="m17 2.5 3.5 3.5L17 9.5"/><path d="M3.5 11V9a3 3 0 0 1 3-3h14"/><path d="m7 21.5-3.5-3.5L7 14.5"/><path d="M20.5 13v2a3 3 0 0 1-3 3h-14"/>',
  repeatOne:
    '<path d="m17 2.5 3.5 3.5L17 9.5"/><path d="M3.5 11V9a3 3 0 0 1 3-3h14"/><path d="m7 21.5-3.5-3.5L7 14.5"/><path d="M20.5 13v2a3 3 0 0 1-3 3h-14"/><path d="M12 10v4"/><path d="m10.5 11 1.5-1 1.5 1"/>',
  volume:
    '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="M15.5 8.7a4.5 4.5 0 0 1 0 6.6"/><path d="M18.2 6a8.5 8.5 0 0 1 0 12"/>',
  mute: '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="m16 9.5 5 5"/><path d="m21 9.5-5 5"/>',
  chevronDown: '<path d="m5 9 7 7 7-7"/>',
  chevronUp: '<path d="m5 15 7-7 7 7"/>',
  chevronRight: '<path d="m9 5 7 7-7 7"/>',
  chevronLeft: '<path d="m15 5-7 7 7 7"/>',
  x: '<path d="M5.5 5.5 18.5 18.5"/><path d="M18.5 5.5 5.5 18.5"/>',
  arrowLeft: '<path d="M20 12H4"/><path d="m10 6-6 6 6 6"/>',
  arrowUpRight: '<path d="M7 17 17 7"/><path d="M8 7h9v9"/>',
  star: '<path d="m12 3 2.7 5.7 6.3.8-4.6 4.3 1.2 6.2L12 17l-5.6 3 1.2-6.2L3 9.5l6.3-.8z"/>',
  bolt: '<path d="M13.4 1.8 4.6 13.6h5.7L9.4 22.2l9.6-12.6h-6.3z" fill="currentColor" stroke="none"/>',
  music:
    '<path d="M9 18V5.5l11-2V16"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
  list: '<path d="M8 6h13"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M3.5 6h.01"/><path d="M3.5 12h.01"/><path d="M3.5 18h.01"/>',
  trash:
    '<path d="M4 7h16"/><path d="M9 7V4.5h6V7"/><path d="M6.5 7 7.5 21h9L17.5 7"/><path d="M10 11v6"/><path d="M14 11v6"/>',
  download:
    '<path d="M12 3v12"/><path d="m7.5 10.5 4.5 4.5 4.5-4.5"/><path d="M4 20h16"/>',
  upload:
    '<path d="M12 16V4"/><path d="m7.5 8.5 4.5-4.5 4.5 4.5"/><path d="M4 20h16"/>',
  share:
    '<path d="M12 15V3"/><path d="m8 7 4-4 4 4"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6"/><path d="M12 7.5h.01"/>',
  sparkles:
    '<path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 15.5 20 18l2.5 1-2.5 1-1 2.5-1-2.5-2.5-1 2.5-1z"/><path d="M5 16.5 5.7 18l1.5.7-1.5.7L5 21l-.7-1.6-1.5-.7 1.5-.7z"/>',
  calendar:
    '<rect x="3.5" y="5" width="17" height="16" rx="3"/><path d="M8 3v4"/><path d="M16 3v4"/><path d="M3.5 10h17"/>',
  mapPin:
    '<path d="M12 21s7-6.1 7-11.2A7 7 0 0 0 5 9.8C5 14.9 12 21 12 21Z"/><circle cx="12" cy="9.8" r="2.6"/>',
  disc: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.6"/>',
  plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
  check: '<path d="m4.5 12.5 5 5 10-11"/>',
  layers:
    '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3.5 12.5 8.5 4.7 8.5-4.7"/><path d="m3.5 16.5 8.5 4.7 8.5-4.7"/>',
  headphones:
    '<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="14" width="4" height="6.5" rx="1.8"/><rect x="17" y="14" width="4" height="6.5" rx="1.8"/>',
  moon: '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z"/>',
  gauge: '<path d="M4 18a8.5 8.5 0 1 1 16 0"/><path d="m12 14 4-5"/><circle cx="12" cy="15" r="1.4" fill="currentColor" stroke="none"/>',
  wave:
    '<path d="M3 12h2l2-6 3 12 3-15 3 18 2.5-11 2 2H21"/>',
  more: '<circle cx="5" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.3" fill="currentColor" stroke="none"/>',
  wifiOff:
    '<path d="m3 3 18 18"/><path d="M8.5 15.5a5 5 0 0 1 7 0"/><path d="M5 12a10 10 0 0 1 3.2-2.2"/><path d="M19 12a10 10 0 0 0-7.6-2.9"/><path d="M12 19h.01"/>',
  queue: '<path d="M4 6h11"/><path d="M4 11h11"/><path d="M4 16h7"/><path d="m15.5 14 5 3-5 3z" fill="currentColor" stroke="none"/>',
};

export function icon(name, cls = "") {
  const body = P[name] || P.music;
  return `<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

/** 13-point lightning bolt used as the brand mark. */
export function bolt(cls = "") {
  return `<svg class="ic bolt ${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="M13.4 1.8 4.6 13.6h5.7L9.4 22.2l9.6-12.6h-6.3z" fill="currentColor"/></svg>`;
}

let shellSeq = 0;

/** Pointy-top hex cell used for the Terrapin's shell scutes. */
function hexCell(cx, cy, hw, hh) {
  const pts = [
    [cx, cy - hh],
    [cx + hw, cy - hh / 2],
    [cx + hw, cy + hh / 2],
    [cx, cy + hh],
    [cx - hw, cy + hh / 2],
    [cx - hw, cy - hh / 2],
  ];
  return `M${pts.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L")}Z`;
}

/**
 * Marching bear — the chubby, front-facing bear from the back of Bear's Choice:
 * shaggy outline, round ears, open mouth and the signature jagged "bib" of chest fur.
 */
export function bear(cls = "") {
  return `<svg class="bear ${cls}" viewBox="0 0 64 48" aria-hidden="true">
    <g fill="currentColor" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">
      <path d="M38.5 38Q45 40.5 48 42.8" fill="none" stroke-width="6.4"/>
      <ellipse cx="49.4" cy="43.2" rx="4.2" ry="2.2" stroke="none"/>
      <path d="M32 21.5C22.5 21.5 18.5 27.5 18.5 33.5C18.5 39.5 24 42.8 32 42.8C40 42.8 45.5 39.5 45.5 33.5C45.5 27.5 41.5 21.5 32 21.5Z" stroke="none"/>
      <path d="M19.5 29.5L16.2 31.2L19.8 32.4Z" stroke="none"/>
      <path d="M19 34.8L15.8 36.6L19.6 37.6Z" stroke="none"/>
      <path d="M44.5 29.5L47.8 31.2L44.2 32.4Z" stroke="none"/>
      <path d="M45 34.8L48.2 36.6L44.4 37.6Z" stroke="none"/>
      <path d="M25.5 38.5Q23.2 42.5 22.4 45" fill="none" stroke-width="6.4"/>
      <ellipse cx="21.4" cy="45.4" rx="4.4" ry="2.2" stroke="none"/>
      <circle cx="32" cy="17" r="9.5" stroke="none"/>
      <circle cx="21.2" cy="9" r="4.3" stroke="none"/>
      <circle cx="42.8" cy="9" r="4.3" stroke="none"/>
      <path d="M23.8 17L17.6 19.2L23.4 21.4Z" stroke="none"/>
      <path d="M40.2 17L46.4 19.2L40.6 21.4Z" stroke="none"/>
      <path d="M22.5 28Q16.5 31 11.5 35.8" fill="none" stroke-width="5.8"/>
      <circle cx="11" cy="36.2" r="3.2" stroke="none"/>
      <path d="M41.8 27.5Q48.5 25.5 51.8 20.5" fill="none" stroke-width="5.8"/>
      <circle cx="52.4" cy="19.8" r="3.2" stroke="none"/>
    </g>
    <path d="M24 21.2Q32 23.4 40 21.2L38.6 25.6L36.4 23.4L34.6 28L32 24.6L29.4 28L27.6 23.4L25.4 25.6Z" fill="var(--bib, #ff7a5c)"/>
    <g fill="var(--bg, #08060f)">
      <circle cx="21.2" cy="9" r="1.9"/>
      <circle cx="42.8" cy="9" r="1.9"/>
      <circle cx="27.6" cy="14.6" r="1.35"/>
      <circle cx="36.4" cy="14.6" r="1.35"/>
      <circle cx="32" cy="17.2" r="1.15"/>
      <ellipse cx="32" cy="21.2" rx="3.2" ry="2.4"/>
    </g>
  </svg>`;
}

/**
 * Terrapin — the turtle from the Terrapin Station cover: long raised neck,
 * beak-like snout, stubby legs, pointed tail and a domed shell of big scutes.
 */
export function turtle(cls = "") {
  const id = `terrapin-shell-${++shellSeq}`;
  const cells = [
    [21.5, [28.5, 39.3]],
    [30.5, [23.1, 33.9, 44.7]],
    [39.5, [28.5, 39.3]],
  ]
    .flatMap(([cy, xs]) => xs.map((cx) => `<path d="${hexCell(cx, cy, 5.4, 6)}"/>`))
    .join("");
  return `<svg class="bear turtle ${cls}" viewBox="0 0 64 48" aria-hidden="true">
    <defs><clipPath id="${id}"><ellipse cx="33.5" cy="30" rx="14.2" ry="13"/></clipPath></defs>
    <g fill="currentColor" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">
      <path d="M46 33Q52 35 54.5 39.5Q49 39 45 37Z" stroke="none"/>
      <path d="M27 37Q25 41 23.5 44.5" fill="none" stroke-width="6.4"/>
      <ellipse cx="22.2" cy="45.4" rx="5" ry="2.4" stroke="none"/>
      <path d="M41 37Q43.5 41 45 44.5" fill="none" stroke-width="6.4"/>
      <ellipse cx="46.2" cy="45.4" rx="5" ry="2.4" stroke="none"/>
      <path d="M27.5 25Q21.5 23 18 14.5" fill="none" stroke-width="6.4"/>
      <ellipse cx="14.6" cy="9.4" rx="6.6" ry="4.9" transform="rotate(-24 14.6 9.4)" stroke="none"/>
      <ellipse cx="33.5" cy="30" rx="14.2" ry="13" stroke="none"/>
    </g>
    <g clip-path="url(#${id})" fill="none" stroke="var(--bg, #08060f)" stroke-width="1.7" stroke-linejoin="round">
      ${cells}
    </g>
    <g fill="var(--bg, #08060f)">
      <circle cx="13.2" cy="8.2" r="1.2"/>
      <ellipse cx="9.4" cy="10.8" rx="1.9" ry="1.1" transform="rotate(-30 9.4 10.8)"/>
    </g>
    <g fill="none" stroke="var(--bg, #08060f)" stroke-linecap="round" stroke-width="1">
      <path d="M21.5 44.6L20.8 47"/>
      <path d="M23.6 44.7L23.4 47"/>
      <path d="M45.4 44.6L46 47"/>
      <path d="M47.4 44.7L47.7 47"/>
    </g>
  </svg>`;
}
