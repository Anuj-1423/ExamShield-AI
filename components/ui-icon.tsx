import type { SVGProps } from 'react';

export type UiIconName =
  | 'brand' | 'clipboard' | 'overview' | 'file' | 'monitor' | 'chart'
  | 'settings' | 'help' | 'logout' | 'bell' | 'chevron-right'
  | 'arrow-right' | 'arrow-left' | 'arrow-up-right' | 'bookmark'
  | 'check' | 'check-circle' | 'users' | 'alert' | 'plus';

export default function UiIcon({ name, size = 18, ...props }: SVGProps<SVGSVGElement> & { name: UiIconName; size?: number }) {
  const common = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  let shape;
  switch (name) {
    case 'brand': shape = <><rect x="4" y="3" width="16" height="18" rx="3"/><path d="M8 3v3m8-3v3M8 11h8m-8 4h3m2 2 1.5 1.5L19 14"/></>; break;
    case 'clipboard': shape = <><rect x="5" y="5" width="14" height="16" rx="2"/><path d="M9 5V3h6v2m-6 5h6m-6 4h6m-6 4h3"/></>; break;
    case 'overview': shape = <><rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/></>; break;
    case 'file': shape = <><path d="M7 3.5h7l4 4V20a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 20V5a1.5 1.5 0 0 1 1-1.5Z"/><path d="M14 3.5V8h4m-8 4h5m-5 4h5"/></>; break;
    case 'monitor': shape = <><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8m-4-4v4m-5-9 3-3 2 2 4-4"/></>; break;
    case 'chart': shape = <><path d="M4 20V11m5 9V5m5 15v-7m5 7V8M2 20h20"/></>; break;
    case 'settings': shape = <><path d="M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z"/><path d="m19.4 15 .1.1 1.4 1.1-1.4 2.4-1.7-.6a8 8 0 0 1-1.5.9l-.3 1.8h-2.8l-.3-1.8a8 8 0 0 1-1.5-.9l-1.7.6-1.4-2.4 1.4-1.1a7 7 0 0 1 0-1.8l-1.4-1.1 1.4-2.4 1.7.6a8 8 0 0 1 1.5-.9l.3-1.8h2.8l.3 1.8a8 8 0 0 1 1.5.9l1.7-.6 1.4 2.4-1.4 1.1a7 7 0 0 1 0 1.7Z" transform="translate(-1 -1) scale(.94)"/></>; break;
    case 'help': shape = <><circle cx="12" cy="12" r="9"/><path d="M9.6 9a2.5 2.5 0 1 1 4.4 1.6c-1.2 1.1-2 1.4-2 3m0 3h.01"/></>; break;
    case 'logout': shape = <><path d="M10 5H5.5A1.5 1.5 0 0 0 4 6.5v11A1.5 1.5 0 0 0 5.5 19H10m4-3 4-4-4-4m4 4H9"/></>; break;
    case 'bell': shape = <><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12h4"/></>; break;
    case 'chevron-right': shape = <path d="m9 18 6-6-6-6"/>; break;
    case 'arrow-right': shape = <path d="M4 12h15m-6-6 6 6-6 6"/>; break;
    case 'arrow-left': shape = <path d="M20 12H5m6 6-6-6 6-6"/>; break;
    case 'arrow-up-right': shape = <path d="M7 17 17 7M8 7h9v9"/>; break;
    case 'bookmark': shape = <path d="M6 4.5A1.5 1.5 0 0 1 7.5 3h9A1.5 1.5 0 0 1 18 4.5V21l-6-4-6 4V4.5Z"/>; break;
    case 'check': shape = <path d="m5 12 4 4L19 6"/>; break;
    case 'check-circle': shape = <><circle cx="12" cy="12" r="9"/><path d="m8 12 2.5 2.5L16 9"/></>; break;
    case 'users': shape = <><path d="M16 20v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 4 18.5V20m6-9a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm6-6.5a3.5 3.5 0 0 1 0 6.8m2 3.2a3.5 3.5 0 0 1 2 3.2V20"/></>; break;
    case 'alert': shape = <><path d="m10.3 4.4-7 12.1A2 2 0 0 0 5 19.5h14a2 2 0 0 0 1.7-3L13.7 4.4a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4m0 3h.01"/></>; break;
    case 'plus': shape = <path d="M12 5v14m-7-7h14"/>; break;
  }
  return <svg aria-hidden="true" focusable="false" width={size} height={size} viewBox="0 0 24 24" {...common} {...props}>{shape}</svg>;
}
