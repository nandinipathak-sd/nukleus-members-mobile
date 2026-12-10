import { StyleSheet, Text } from 'react-native';

export default function ActiveAccountBadge() {
  return <Text accessibilityLabel="Active account" style={styles.badge}>✓ Active</Text>;
}

const styles = StyleSheet.create({
  badge: { backgroundColor: '#087745', color: 'white', borderRadius: 14, overflow: 'hidden',
    fontSize: 12, fontWeight: '700', lineHeight: 17, paddingHorizontal: 10, paddingVertical: 4 },
});
