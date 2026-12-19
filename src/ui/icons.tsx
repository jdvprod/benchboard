/** Line icons for navigation (drawn here so the app has no icon dependency). */
const P: Record<string, string> = {
  home: '<path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 9.8V20h13V9.8"/><path d="M10 20v-5.5h4V20"/>',
  club: '<circle cx="8" cy="8" r="2.6"/><circle cx="16.5" cy="9" r="2.2"/><path d="M3 19c.6-3.2 2.6-5 5-5s4.4 1.8 5 5M13.5 14.6c.9-.7 1.9-1 3-1 2.2 0 3.8 1.6 4.3 4.4"/>',
  tryouts: '<rect x="5" y="3.5" width="14" height="17.5" rx="2"/><path d="M9 3.5V2.5h6v1M8.5 10l1.5 1.5 3-3M8.5 16h7"/>',
  track: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 12h18M12 4v16"/>',
  lineup: '<circle cx="7" cy="8" r="2"/><circle cx="17" cy="8" r="2"/><circle cx="12" cy="16" r="2"/><path d="M3 3h18v18H3z"/>',
  notes: '<path d="M6 3.5h9l4 4V20.5H6z"/><path d="M15 3.5v4h4M9 11h7M9 14.5h7M9 18h4"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M8 3v4M16 3v4M3.5 10h17"/><path d="M7.5 13.5h2M11 13.5h2M14.5 13.5h2M7.5 17h2M11 17h2"/>',
  practice: '<rect x="4" y="4" width="16" height="17" rx="2"/><path d="M8 2.5v3M16 2.5v3M4 9h16M8 13h5M8 17h8"/>',
  formations: '<rect x="3" y="3" width="18" height="18" rx="1.5"/><path d="M3 9h18"/><circle cx="7.5" cy="13" r="1.6"/><circle cx="16.5" cy="13" r="1.6"/><circle cx="12" cy="17.5" r="1.6"/><path d="M9 13.5l2 3" stroke-dasharray="1.5 1.5"/>',
  motion: '<circle cx="14" cy="4.5" r="2"/><path d="M8 21l3-6 3 2v4M11 15l1-5 4 2 3-3M12 10l-4-1-3 3"/>',
  film: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 5v14M17 5v14M3 9.5h4M3 14.5h4M17 9.5h4M17 14.5h4"/><path d="M10.5 10l3.5 2-3.5 2z"/>',
  labs: '<path d="M9 3h6M10 3v6l-5.5 9.5A1.7 1.7 0 0 0 6 21h12a1.7 1.7 0 0 0 1.5-2.5L14 9V3"/><path d="M7.5 15h9"/>',
  matchup: '<path d="M4 4l6 6M4 10l6-6"/><circle cx="17" cy="7" r="3"/><path d="M3 20c0-3 2.5-5 5.5-5s5.5 2 5.5 5"/><path d="M14.5 15.5c.8-.3 1.6-.5 2.5-.5 3 0 4.5 2 4.5 5"/>',
  stats: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  court: '<rect x="5" y="2.5" width="14" height="19" rx="1"/><path d="M3 12h18M5 8.5h14M5 15.5h14"/>',
  team: '<circle cx="9" cy="8" r="3"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><circle cx="17" cy="9" r="2.3"/><path d="M16 14.2c2.9.3 5 2.7 5 5.8"/>',
  bench: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M7 13V10M11 13V8M15 13v-2M8 21h8M12 17v4"/>',
  live: '<circle cx="12" cy="12" r="2.5"/><path d="M7.8 7.8a6 6 0 0 0 0 8.4M16.2 7.8a6 6 0 0 1 0 8.4M4.9 4.9a10 10 0 0 0 0 14.2M19.1 4.9a10 10 0 0 1 0 14.2"/>',
  help: `<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M9.6 9.3a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.2-2.4 3.6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="12" cy="17.2" r="1.1" fill="currentColor"/>`,
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-2.8 1.2V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-2.8-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.6 1.6 0 0 0 3.1 14H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.2-2.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.6 1.6 0 0 0 10 3.1V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 2.8 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1A1.6 1.6 0 0 0 20.9 10H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1z"/>',
  beach: '<circle cx="17" cy="6" r="2.6"/><path d="M3 19.5c2-1.3 4-1.3 6 0s4 1.3 6 0 4-1.3 6 0"/><path d="M5 15.5 13.5 7M8 13l3.5 2"/>',
  lessons: '<circle cx="8" cy="6" r="2.4"/><path d="M4 20v-5.5a4 4 0 0 1 8 0V20"/><path d="M14 7h7M14 11h7M14 15h5"/>',
  account: '<circle cx="12" cy="8" r="3.6"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0"/>',
  brand: '<path d="M5 19V11M10 19V6M15 19v-6"/><circle cx="18.5" cy="6.5" r="2.5"/>',
};
export function Icon({ name }: { name: string }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: P[name] || "" }} />;
}
export const Ball = () => (
  <svg className="ball" viewBox="0 0 16 16" aria-label="serving"><circle cx="8" cy="8" r="6.6" fill="none" stroke="currentColor" strokeWidth="1.6" /><path d="M8 1.6c-1.2 2.6-1 5.4 0 6.4s3.8 1.6 6.3.4M8 8c-1.3 1-4 1.7-6.2.6M8 8c.4 1.6 2 4.1 4.3 5" fill="none" stroke="currentColor" strokeWidth="1.3" /></svg>
);
