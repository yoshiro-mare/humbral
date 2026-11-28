// Minimal line icons (1.5px stroke) so the UI stays calm; no emoji.
type P = { className?: string };
const S = ({ className = "h-5 w-5", children }: P & { children: React.ReactNode }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
    {children}
  </svg>
);

/** Humbral mark: an arch, a threshold ("umbral") you step through. */
export const Mark = ({ className = "h-7 w-7" }: P) => (
  <svg viewBox="0 0 32 32" fill="none" className={className} aria-hidden>
    <path d="M7 27V15a9 9 0 0 1 18 0v12" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    <path d="M11.5 27V15.5a4.5 4.5 0 0 1 9 0V27" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" opacity=".55" />
    <path d="M4 27h24" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
  </svg>
);

export const Compass = (p: P) => <S {...p}><circle cx="12" cy="12" r="9" /><path d="m15.5 8.5-2 5-5 2 2-5z" /></S>;
export const Feather = (p: P) => <S {...p}><path d="M20 4c-6 0-12 4-13 13l-3 3" /><path d="M7 17c5 0 9-2 11-7" /></S>;
export const Spark = (p: P) => <S {...p}><path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6" /></S>;
export const Lock = (p: P) => <S {...p}><rect x="5" y="11" width="14" height="9" rx="2.5" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></S>;
export const Arrow = (p: P) => <S {...p}><path d="M5 12h14M13 6l6 6-6 6" /></S>;
export const Check = (p: P) => <S {...p}><path d="m5 12.5 4.5 4.5L19 7.5" /></S>;
export const Shield = (p: P) => <S {...p}><path d="M12 3 5 6v6c0 4.5 3 7.5 7 9 4-1.5 7-4.5 7-9V6z" /><path d="m9 12 2 2 4-4" /></S>;
export const Play = (p: P) => <S {...p}><path d="M8 5.5v13l11-6.5z" /></S>;
export const Plus = (p: P) => <S {...p}><path d="M12 5v14M5 12h14" /></S>;
export const Link = (p: P) => <S {...p}><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></S>;
export const Upload = (p: P) => <S {...p}><path d="M12 16V4M7 9l5-5 5 5" /><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" /></S>;
export const Seal = (p: P) => <S {...p}><circle cx="12" cy="10" r="6" /><path d="m9 15-1.5 6L12 19l4.5 2L15 15" /></S>;
export const Phone = (p: P) => <S {...p}><rect x="7" y="3" width="10" height="18" rx="2.5" /><path d="M11 18h2" /></S>;
export const Share = (p: P) => <S {...p}><path d="M12 15V4M8 8l4-4 4 4" /><path d="M5 12v6.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V12" /></S>;
