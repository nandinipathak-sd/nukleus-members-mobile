import { useEffect, useState } from 'react';
import {
  AccessibilityInfo, Animated, Easing, Platform, StyleSheet, Text, View,
  type StyleProp, type ViewStyle,
} from 'react-native';

// The three dots occupy the top-left, top-right and bottom-right of the mark.
const peaks = [[1, 0, 0, 1], [0, 1, 0, 0], [0, 0, 1, 0]];
const pulse = [0, 1, 2, 3];

export function BrandMark({ size = 36, phase }: { size?: number; phase?: Animated.Value }) {
  const dot = { width: size / 2, height: size / 2, borderRadius: size / 4, backgroundColor: '#00B8DF' };
  return <View accessible={false} style={{ width: size, height: size, flexDirection: 'row' }}>
    {peaks.map((peak, index) => {
      const position = index === 2 ? styles.last : undefined;
      if (!phase) return <View key={index} style={[dot, position]}/>;
      const opacity = phase.interpolate({ inputRange: pulse, outputRange: peak.map(v => v ? 1 : 0.35) });
      const scale = phase.interpolate({ inputRange: pulse, outputRange: peak.map(v => v ? 1 : 0.75) });
      return <Animated.View key={index} style={[dot, position, { opacity, transform: [{ scale }] }]}/>;
    })}
  </View>;
}

export function BrandLoader({ accessibilityLabel = 'Loading', size = 32, style }: {
  accessibilityLabel?: string; size?: number; style?: StyleProp<ViewStyle>;
}) {
  const [phase] = useState(() => new Animated.Value(0));
  const [motionAllowed, setMotionAllowed] = useState(false);

  useEffect(() => {
    let pending = true;
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', reduced => {
      pending = false;
      setMotionAllowed(!reduced);
    });
    AccessibilityInfo.isReduceMotionEnabled().then(reduced => {
      if (pending) setMotionAllowed(!reduced);
    }).catch(() => {});
    return () => { pending = false; subscription.remove(); };
  }, []);

  useEffect(() => {
    if (!motionAllowed) return;
    phase.setValue(0);
    const animation = Animated.loop(Animated.timing(phase, {
      toValue: 3, duration: 1200, easing: Easing.linear, isInteraction: false,
      useNativeDriver: Platform.OS !== 'web',
    }));
    animation.start();
    return () => animation.stop();
  }, [motionAllowed, phase]);

  return <View accessible accessibilityRole="progressbar" accessibilityLabel={accessibilityLabel}
    accessibilityState={{ busy: true }} style={[styles.loader, style]}>
    <BrandMark size={size} phase={motionAllowed ? phase : undefined}/>
  </View>;
}

export default function Brand({ compact = false, light = false }: { compact?: boolean; light?: boolean }) {
  return (
    <View accessible accessibilityLabel="Nukleus Members App" style={styles.row}>
      <BrandMark/>
      <View>
        <Text style={[styles.wordmark, light && styles.light]}>Nukleus</Text>
        {!compact && <Text style={[styles.subtitle, light && styles.light]}>Members App</Text>}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  loader: { alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  last: { position: 'absolute', bottom: 0, right: 0 },
  wordmark: { fontSize: 22, fontWeight: '800', color: '#101F34', letterSpacing: -0.8 },
  subtitle: { fontSize: 12, color: '#506577', fontWeight: '500' },
  light: { color: '#FFFFFF' },
});
