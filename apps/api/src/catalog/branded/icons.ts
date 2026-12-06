import { BRAND, IconKey } from './config';

/** Simple outline icons (24 x 24 grid) drawn in the brand lime, like the ones printed in the template. */
const PATHS: Record<IconKey, string> = {
  shieldCheck: '<path d="M12 2.5l8 3v6c0 5.2-3.4 8.7-8 10-4.6-1.3-8-4.8-8-10v-6l8-3z"/><path d="M8.2 12l2.7 2.7 5-5.4"/>',
  shieldBolt: '<path d="M12 2.5l8 3v6c0 5.2-3.4 8.7-8 10-4.6-1.3-8-4.8-8-10v-6l8-3z"/><path d="M13 7.5l-3.2 5h3.4l-1.2 4.2 3.6-5.4h-3.4z"/>',
  battery: '<rect x="2.5" y="7" width="19" height="13" rx="1.5"/><path d="M6.5 7V4.5h3V7M14.5 7V4.5h3V7"/><path d="M13 9.5l-3 4h3l-1 3.5 3.4-4.6h-3z"/>',
  wrench: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
  gear: '<circle cx="12" cy="12" r="3.2"/><circle cx="12" cy="12" r="7"/><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8"/>',
  truck: '<path d="M2 6h11v10H2zM13 9h5l3.5 3.5V16H13z"/><circle cx="6.5" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
  star: '<path d="M12 2.5l3.1 6.3 6.9 1-5 4.9 1.2 6.8-6.2-3.3-6.2 3.3L7 14.7 2 9.8l6.9-1z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 6.5V12l3.5 2"/>',
  checkCircle: '<circle cx="12" cy="12" r="9"/><path d="M7.8 12.3l3 3 5.4-6"/>',
  droplet: '<path d="M12 2.8s6.5 6.6 6.5 11.2a6.5 6.5 0 0 1-13 0C5.5 9.4 12 2.8 12 2.8z"/>',
  bolt: '<path d="M13.5 2L4.5 14h7l-1 8 9-12h-7z"/>',
};

export function iconSvg(key: IconKey, size: number): Buffer {
  const body = PATHS[key];
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${BRAND.lime}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`,
  );
}
