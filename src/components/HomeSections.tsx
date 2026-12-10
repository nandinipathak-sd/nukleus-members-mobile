import { useState, type ComponentProps, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import HomeIcon from './HomeIcon';

type Icon = ComponentProps<typeof HomeIcon>['name'];
type Tone = 'cyan' | 'green' | 'purple' | 'teal';
const tones: Record<Tone, [string, string]> = {
  cyan: ['#E2F6FB', '#0088AF'], green: ['#E4F4EB', '#18894B'],
  purple: ['#F0EBFA', '#7954B4'], teal: ['#E4F1F0', '#147C74'],
};

export function HomeSection({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return <View style={styles.section}>
    <View style={styles.heading}>
      <Text accessibilityRole="header" style={styles.title}>{title}</Text>
      {note ? <View style={styles.pill}><Text style={styles.note}>{note}</Text></View> : null}
    </View>
    <View style={styles.card}>{children}</View>
  </View>;
}

export function HomeListRow({ icon, tone, title, detail, status, divider }: {
  icon: Icon; tone: Tone; title: string; detail: string; status?: string; divider?: boolean;
}) {
  const [backgroundColor, color] = tones[tone];
  return <View style={[styles.row, divider && styles.divider]}>
    <View style={[styles.icon, { backgroundColor }]}><HomeIcon name={icon} size={17} color={color}/></View>
    <View style={styles.copy}>
      <Text style={styles.rowTitle}>{title}</Text>
      {detail ? <Text style={styles.detail}>{detail}</Text> : null}
    </View>
    {status ? <Text style={styles.status}>{status}</Text> : null}
  </View>;
}

const guideItems: { title: string; icon: Icon; detail: string }[] = [
  { title: 'Your seats', icon: 'seat', detail: 'Reception can confirm your assigned seat and floor.' },
  { title: 'Your floor today', icon: 'checklist', detail: 'Ask reception about housekeeping rounds, washroom inspections, pantry restocking, and AC and electrical checks on your floor.' },
  { title: 'Open requests', icon: 'help', detail: 'For an update on a request, give reception your ticket number.' },
];

export function DisclosureRow({title,icon,expanded,onPress,bold}:{bold?:boolean;title:string;icon:Icon;expanded:boolean;onPress:()=>void}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={title} aria-expanded={expanded}
          onPress={onPress}
          style={({ pressed }) => [styles.guideRow, pressed && styles.pressed]}>
          <View style={styles.guideIcon}><HomeIcon name={icon} size={18} color="#476777" /></View>
          <Text style={[styles.rowTitle, styles.guideTitle, bold && {fontSize:17,fontWeight:'800'}]}>{title}</Text>
          <View style={expanded ? styles.expandedChevron : undefined}><HomeIcon name="chevron" size={14} color="#526A79" /></View>
        </Pressable>;
}

export function CentreGuide({floorDetails,requestDetails}:{floorDetails?:ReactNode;requestDetails?:ReactNode}) {
  const [open, setOpen] = useState<string | null>(null);
  return <HomeSection title="At your centre">
    {guideItems.map(({ title, icon, detail }, index) => {
      const expanded = title === open;
      const content = icon==='checklist'?floorDetails:icon==='help'?requestDetails:undefined;
      return <View key={title} style={index > 0 && styles.divider}>
        <DisclosureRow title={title} icon={icon} expanded={expanded} onPress={() => setOpen(expanded ? null : title)}/>
        {expanded && (content
          ? <View style={styles.floorDetails}>{content}</View>
          : <Text style={styles.guideDetail}>{detail}</Text>)}
      </View>;
    })}
  </HomeSection>;
}

const styles = StyleSheet.create({
  section: { gap: 9, marginTop: 5 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 2 },
  title: { flexShrink: 1, fontSize: 18, lineHeight: 24, fontWeight: '700', letterSpacing: -0.35, color: '#112B3F' },
  pill: { minWidth: 24, minHeight: 22, paddingHorizontal: 7, paddingVertical: 2, alignItems: 'center',
    justifyContent: 'center', borderRadius: 12, backgroundColor: '#E1EBEF' },
  note: { color: '#314D60', fontSize: 12, fontWeight: '700' },
  card: { minHeight: 52, justifyContent: 'center', paddingHorizontal: 15, paddingVertical: 5, backgroundColor: '#FFFFFF', borderRadius: 18,
    borderWidth: 1, borderColor: '#DCE5E9' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 11, paddingVertical: 12, minHeight: 60 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: '#D9E1EB' },
  icon: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  copy: { flex: 1, gap: 2 },
  rowTitle: { color: '#112035', fontSize: 14, lineHeight: 18, fontWeight: '600' },
  detail: { color: '#536782', fontSize: 12, lineHeight: 16 },
  status: { color: '#152A40', fontSize: 12, fontWeight: '700', maxWidth: '28%', textAlign: 'right' },
  guideRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 51, paddingVertical: 9 },
  guideTitle: { flex: 1 },
  floorDetails: { paddingLeft: 41, paddingBottom: 13, paddingRight: 8 },
  guideIcon: { width: 29, height: 29, backgroundColor: '#EFF4F5', borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.7 },
  expandedChevron: { transform: [{ rotate: '90deg' }] },
  guideDetail: { color: '#446073', fontSize: 14, lineHeight: 20, paddingLeft: 41, paddingBottom: 13, paddingRight: 8 },
});
