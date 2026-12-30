import type { ReactNode } from 'react'

const Svg = ({ children, size = 26 }: { children: ReactNode; size?: number }) => (
  <svg viewBox="0 0 32 32" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
)

export const icons = {
  hand: <Svg><path d="M11 16V7a2 2 0 0 1 4 0v7m0-8.5a2 2 0 0 1 4 0V14m0-6a2 2 0 0 1 4 0v11c0 5-3 8-8 8-4 0-6-2-8-6l-2.5-5a2 2 0 0 1 3.5-2l3 4" /></Svg>,
  ruler: <Svg><g transform="rotate(-20 16 16)"><rect x="2" y="11" width="28" height="10" rx="1.5" fill="#e9c483" stroke="#6b4a22" /><path d="M7 11v4M11.5 11v3M16 11v4M20.5 11v3M25 11v4" stroke="#6b4a22" strokeWidth="1.6" /></g></Svg>,
  compass: <Svg><path d="M16 9 8 28M16 9l8 19" stroke="#8f9294" strokeWidth="3" /><path d="M12 19h8" stroke="#c9a24f" /><path d="M16 3v3" stroke="#77797b" strokeWidth="4" /><circle cx="16" cy="9" r="3.5" fill="#c9a24f" stroke="#5c5f61" /></Svg>,
  pencil: <Svg><g transform="rotate(45 16 16)"><path d="M12.5 5h7v17l-3.5 7-3.5-7z" fill="#f0a92e" stroke="#6b4a22" strokeWidth="1.6" /><path d="M12.5 22h7L16 29z" fill="#f3dcb4" stroke="#6b4a22" strokeWidth="1.6" /><path d="M12.5 3h7v4h-7z" fill="#e08d86" stroke="#6b4a22" strokeWidth="1.6" /></g></Svg>,
  undo: <Svg size={22}><path d="M10 7 4 13l6 6M5 13h14a7 7 0 0 1 0 14h-5" /></Svg>,
  redo: <Svg size={22}><path d="m22 7 6 6-6 6M27 13H13a7 7 0 0 0 0 14h5" /></Svg>,
  cut: <Svg><circle cx="8" cy="23" r="4" /><circle cx="8" cy="9" r="4" /><path d="M11.5 11 28 23M11.5 21 28 9" /></Svg>,
  check: <Svg><path d="m6 17 7 7L27 8" strokeWidth="3.5" /></Svg>,
  gear: <Svg size={22}><circle cx="16" cy="16" r="4.5" /><path d="M16 3v5M16 24v5M3 16h5M24 16h5M6.800 6.800l3.5 3.5M21.700 21.700l3.5 3.5M6.800 25.200l3.5-3.5M21.700 10.300l3.5-3.5" /></Svg>,
  help: <Svg size={22}><path d="M11 11a5 5 0 1 1 7 5c-1.5.8-2 1.6-2 3.5M16 25v.2" strokeWidth="3" /></Svg>,
  reset: <Svg size={22}><path d="M26 16a10 10 0 1 1-3-7.200L26 12M26 5v7h-7" /></Svg>,
  home: <Svg size={22}><path d="M4 15 16 5l12 10M8 13v13h16V13" /></Svg>,
}
