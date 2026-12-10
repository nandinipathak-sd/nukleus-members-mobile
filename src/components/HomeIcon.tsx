import Svg, { Circle, Path, Rect } from 'react-native-svg';

const icons = {
  signOut: <Path d="M9 4H4v16h5m5-12 4 4-4 4M8 12h10" />,
  close: <Path d="m6 6 12 12M18 6 6 18" />,
  home: <Path d="m3 10 9-7 9 7M5 9v11h5v-6h4v6h5V9" />,
  rooms: <><Rect x={3} y={4} width={18} height={13} rx={2} /><Path d="M9 21h6m-3-4v4" /></>,
  calendar: <><Rect x={4} y={5} width={16} height={16} rx={3} /><Path d="M8 3v4m8-4v4M4 10h16" /></>,
  events: <Path d="M4 6h16v4a2 2 0 0 0 0 4v4H4v-4a2 2 0 0 0 0-4V6Zm10 0v2m0 3v2m0 3v2" />,
  help: <><Circle cx={12} cy={12} r={9} /><Path d="M9.6 9a2.5 2.5 0 0 1 4.8 1c0 1.7-2.4 2-2.4 3.5M12 17h.01" /></>,
  profile: <><Circle cx={12} cy={7} r={3.5} /><Path d="M4.5 21v-2a7.5 7.5 0 0 1 15 0v2" /></>,
  bell: <Path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9ZM10 21h4" />,
  passes: <><Rect x={3} y={5} width={18} height={14} rx={3} /><Path d="M15 5v2m0 3v4m0 3v2M7 10h4m-4 4h3" /></>,
  passCard: <><Rect x={2} y={6} width={20} height={12} rx={3} /><Path d="M3 11h18M6 14.5h3" /></>,
  seat: <><Rect x={7} y={3} width={10} height={7} rx={2} /><Path d="M6 10h12a2 2 0 0 1 2 2v4H4v-4a2 2 0 0 1 2-2ZM7 16v5m10-5v5M4 12H2m18 0h2" /></>,
  checklist: <Path d="m3 5 1.5 1.5L7 4m-4 8 1.5 1.5L7 11m-4 8 1.5 1.5L7 18M11 5h10M11 12h10m-10 7h10" />,
  chevron: <Path d="m9 5 7 7-7 7" />,
};

export type HomeIconName = keyof typeof icons;

export default function HomeIcon({ name, size = 20, color = '#536982' }: {
  name: HomeIconName; size?: number; color?: string;
}) {
  return <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color}
    strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" focusable={false} aria-hidden>
    {icons[name]}
  </Svg>;
}
