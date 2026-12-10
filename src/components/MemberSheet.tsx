import type { ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export default function MemberSheet({ title, onClose, children }: {
  title: string; onClose: () => void; children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return <Modal transparent visible animationType="fade" onRequestClose={onClose}>
    <View style={s.backdrop}>
      <Pressable accessibilityLabel="Dismiss" accessibilityRole="button" style={StyleSheet.absoluteFill} onPress={onClose}/>
      <View accessibilityViewIsModal style={[s.panel, {paddingBottom: Math.max(insets.bottom, 16)}]}>
        <View style={s.handle}/>
        <View style={s.heading}><Text accessibilityRole="header" style={s.title}>{title}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={s.close}><Text style={s.cross}>×</Text></Pressable>
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.content}>{children}</ScrollView>
      </View>
    </View>
  </Modal>;
}
const s = StyleSheet.create({
  backdrop: {flex: 1, backgroundColor: 'rgba(12,26,46,.48)', justifyContent: 'flex-end', alignItems: 'center'},
  panel: {backgroundColor: 'white', width: '100%', maxWidth: 560, maxHeight: '86%', borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 18},
  handle: {alignSelf: 'center', width: 38, height: 4, borderRadius: 4, marginVertical: 10, backgroundColor: '#DFE7ED'},
  heading: {flexDirection: 'row', alignItems: 'center', gap: 10},
  title: {flex: 1, fontWeight: '800', fontSize: 19, lineHeight: 25, color: '#102339'},
  close: {width: 44, height: 44, alignItems: 'center', justifyContent: 'center'},
  cross: {fontSize: 24, color: '#516677'},
  content: {gap: 12, paddingVertical: 8},
});
