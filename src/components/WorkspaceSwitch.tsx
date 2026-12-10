import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { MemberAccount } from '../lib/memberApi';
import HomeIcon from './HomeIcon';
import ActiveAccountBadge from './ActiveAccountBadge';

const accountDetails = {
  company: { icon: 'seat', description: 'Company account · rooms on credits, requests' },
  personal: { icon: 'profile', description: 'Your own day passes, rooms and events' },
  bundle: { icon: 'passes', description: 'Day pass bundle you manage' },
} as const;

type Props = {
  accounts: MemberAccount[];
  current: MemberAccount;
  onSelect: (account: MemberAccount) => void;
  onClose: () => void;
};

export default function WorkspaceSwitch({ accounts, current, onSelect, onClose }: Props) {
  return <Modal visible transparent animationType="fade" onRequestClose={onClose}>
    <View style={styles.backdrop}>
      <Pressable accessible={false} importantForAccessibility="no" style={StyleSheet.absoluteFill} onPress={onClose}/>
      <View style={styles.panel} accessibilityViewIsModal onAccessibilityEscape={onClose}>
        <View style={styles.handle}/>
        <Text accessibilityRole="header" style={styles.title}>Switch</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={styles.close}>
          <HomeIcon name="close" size={16} color="#607491"/>
        </Pressable>
        <ScrollView style={styles.body} contentContainerStyle={styles.content} bounces={false}>
          <Text style={styles.note}>One account, {accounts.length} parts. Everything stays where it is.</Text>
          <View accessibilityRole="radiogroup" accessibilityLabel="Workspaces" style={styles.options}>
            {accounts.map((item, index) => {
              const selected = item.kind === current.kind && item.id === current.id;
              const { icon, description } = accountDetails[item.kind];
              const needsCentre = item.centre && accounts.some(other => other.kind === item.kind && other.id !== item.id && other.name === item.name);
              const bundleCode = item.kind==='bundle' && accounts.some(other=>other.kind==='bundle' && other.id!==item.id && other.name===item.name) ? item.id : '';
              return <Pressable key={item.kind + ':' + item.id} accessibilityRole="radio"
                accessibilityState={{ checked: selected }} aria-checked={selected} onPress={() => onSelect(item)}
                style={({ pressed }) => [styles.option, index > 0 && styles.divider, pressed && styles.pressed]}>
                <View style={[styles.icon,item.kind==='personal' && styles.personalIcon]}><HomeIcon name={icon} size={18} color={item.kind==='personal'?'#7755AC':'#00849E'}/></View>
                <View style={styles.copy}>
                  <Text style={styles.name}>{item.name}</Text>
                  <Text style={styles.description}>{[description,needsCentre?item.centre:bundleCode].filter(Boolean).join(' · ')}</Text>
                </View>
                {selected && <ActiveAccountBadge/>}
              </Pressable>;
            })}
          </View>
          {accounts.some(item => item.kind === 'company') &&
            <Text style={styles.note}>The company part opens with your password. If you signed in with a code, you are asked for it once.</Text>}
        </ScrollView>
      </View>
    </View>
  </Modal>;
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 16, backgroundColor: 'rgba(13,25,39,0.48)' },
  panel: { width: '100%', maxWidth: 430, maxHeight: '90%', borderRadius: 20, backgroundColor: '#FFFFFF', paddingTop: 17 },
  handle: { alignSelf: 'center', width: 38, height: 4, borderRadius: 2, backgroundColor: '#E5EBF1', marginBottom: 12 },
  title: { color: '#101F34', fontSize: 19, lineHeight: 26, fontWeight: '700', marginLeft: 16, marginRight: 52 },
  close: { position: 'absolute', right: 4, top: 3, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  body: { flexGrow: 0, flexShrink: 1 },
  content: { paddingHorizontal: 16, paddingBottom: 22, gap: 12 },
  note: { color: '#536882', fontSize: 13, lineHeight: 19 },
  options: { backgroundColor: '#FFFFFF', paddingVertical: 8, paddingHorizontal: 14, borderWidth: 1,
    borderColor: '#EEF1F4', borderRadius: 18, boxShadow: '0 2px 7px rgba(12,26,46,0.07)' },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11, minHeight: 60 },
  divider: { borderTopColor: '#DBE4EC', borderTopWidth: 1 },
  personalIcon: { backgroundColor: '#F0EAFA' },
  pressed: { backgroundColor: '#F3F9FC' },
  icon: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: '#DFF5FB' },
  copy: { flex: 1, minWidth: 0, gap: 1 },
  name: { fontSize: 15, lineHeight: 20, fontWeight: '600', color: '#102137' },
  description: { fontSize: 12, lineHeight: 17, color: '#536882' },
});
