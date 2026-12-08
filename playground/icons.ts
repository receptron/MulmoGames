// Bespoke inline SVG icons for the featured MulmoGames titles (64x64 viewBox, zero network requests).

const ICONS: Record<string, string> = {
  "letter-loom": `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <rect width="64" height="64" rx="14" fill="#1e2436"/>
    <rect x="8" y="12" width="14" height="16" rx="3" fill="#3a4258"/>
    <rect x="25" y="12" width="14" height="16" rx="3" fill="#d99b26"/>
    <rect x="42" y="12" width="14" height="16" rx="3" fill="#3a4258"/>
    <rect x="8" y="34" width="14" height="16" rx="3" fill="#2fa36b"/>
    <rect x="25" y="34" width="14" height="16" rx="3" fill="#2fa36b"/>
    <rect x="42" y="34" width="14" height="16" rx="3" fill="#2fa36b"/>
    <text x="15" y="24" text-anchor="middle" fill="#e8ecf5" font-family="system-ui,sans-serif" font-weight="700" font-size="11">L</text>
    <text x="32" y="24" text-anchor="middle" fill="#181c28" font-family="system-ui,sans-serif" font-weight="700" font-size="11">O</text>
    <text x="49" y="24" text-anchor="middle" fill="#e8ecf5" font-family="system-ui,sans-serif" font-weight="700" font-size="11">M</text>
    <text x="15" y="46" text-anchor="middle" fill="#ffffff" font-family="system-ui,sans-serif" font-weight="700" font-size="11">W</text>
    <text x="32" y="46" text-anchor="middle" fill="#ffffff" font-family="system-ui,sans-serif" font-weight="700" font-size="11">I</text>
    <text x="49" y="46" text-anchor="middle" fill="#ffffff" font-family="system-ui,sans-serif" font-weight="700" font-size="11">N</text>
  </svg>`,

  "pebble-pop": `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <rect width="64" height="64" rx="14" fill="#182736"/>
    <circle cx="22" cy="23" r="10" fill="#f7768e"/>
    <circle cx="19" cy="19" r="3" fill="#ffb3c1" opacity="0.7"/>
    <circle cx="42" cy="22" r="10" fill="#73daca"/>
    <circle cx="39" cy="18" r="3" fill="#c7f5ee" opacity="0.7"/>
    <circle cx="23" cy="43" r="10" fill="#e0af68"/>
    <circle cx="20" cy="39" r="3" fill="#fae2b8" opacity="0.7"/>
    <circle cx="43" cy="42" r="10" fill="#7aa2f7"/>
    <circle cx="40" cy="38" r="3" fill="#c4d7fc" opacity="0.7"/>
  </svg>`,

  "lantern-keeper": `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <rect width="64" height="64" rx="14" fill="#1c1f2e"/>
    <circle cx="32" cy="30" r="20" fill="#f5b841" opacity="0.16"/>
    <rect x="20" y="46" width="24" height="7" rx="3" fill="#565f89"/>
    <path d="M26 15h12l3 5H23l3-5Z" fill="#c09040"/>
    <rect x="23" y="20" width="18" height="22" rx="4" fill="#f5b841" stroke="#c09040" stroke-width="2"/>
    <ellipse cx="32" cy="31" rx="4" ry="7" fill="#fff6d6"/>
    <rect x="21" y="42" width="22" height="4" rx="2" fill="#c09040"/>
  </svg>`,

  "mosaic-drop": `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <rect width="64" height="64" rx="14" fill="#1c2230"/>
    <rect x="10" y="10" width="20" height="20" rx="4" fill="#e06c75"/>
    <rect x="34" y="10" width="20" height="20" rx="4" fill="#61afef"/>
    <rect x="10" y="34" width="20" height="20" rx="4" fill="#e5c07b"/>
    <rect x="34" y="34" width="20" height="20" rx="4" fill="#98c379"/>
    <path d="M15 15h10v10H15z" fill="#ffffff" opacity="0.18"/>
    <path d="M39 15h10v10H39z" fill="#ffffff" opacity="0.18"/>
    <path d="M15 39h10v10H15z" fill="#ffffff" opacity="0.18"/>
    <path d="M39 39h10v10H39z" fill="#ffffff" opacity="0.18"/>
  </svg>`,

  "grove-doubles": `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <rect width="64" height="64" rx="14" fill="#1f2421"/>
    <rect x="10" y="10" width="44" height="44" rx="10" fill="#e8b04a"/>
    <rect x="14" y="14" width="36" height="36" rx="7" fill="#f3c969"/>
    <text x="32" y="38" text-anchor="middle" fill="#1c1914" font-family="system-ui,sans-serif" font-weight="800" font-size="16">2048</text>
  </svg>`,
};

const DEFAULT_ICON = `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <rect width="64" height="64" rx="14" fill="#1f2335"/>
  <rect x="14" y="14" width="16" height="16" rx="4" fill="#7aa2f7"/>
  <rect x="34" y="14" width="16" height="16" rx="4" fill="#bb9af7"/>
  <rect x="14" y="34" width="16" height="16" rx="4" fill="#73daca"/>
  <rect x="34" y="34" width="16" height="16" rx="4" fill="#e0af68"/>
</svg>`;

/** Creates a crisp inline SVG icon element for a game id. */
export function gameIcon(id: string, className = "game-icon"): HTMLElement {
  const wrap = document.createElement("span");
  wrap.className = className;
  wrap.innerHTML = ICONS[id] ?? DEFAULT_ICON;
  return wrap;
}
