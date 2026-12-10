import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Brand from './src/components/Brand';
import {ScreenLoader, ScreenLoaderHost} from './src/components/ScreenLoader';
import { getProfile, logout, MemberApiError, type MemberProfile } from './src/lib/memberApi';
import { SessionContext } from './src/lib/session';

export default function MemberApp() {
  const [profile, setProfile] = useState<MemberProfile | null>(null);
  const [checking, setChecking] = useState(true);
  const [error, setError] = useState('');
  const generation = useRef(0);

  const updateSession = useCallback((next: MemberProfile | null) => {
    generation.current++;
    setProfile(next);
    setError('');
    setChecking(false);
  }, []);
  const expire = useCallback(() => updateSession(null), [updateSession]);
  const signOut = useCallback(async () => {
    await logout();
    expire();
  }, [expire]);

  const restore = useCallback(async () => {
    const attempt = ++generation.current;
    setChecking(true);
    setError('');
    try {
      const member = await getProfile();
      if (attempt === generation.current) updateSession(member);
    } catch (cause) {
      if (attempt !== generation.current) return;
      if (cause instanceof MemberApiError && cause.code === 'NOT_SIGNED_IN') {
        expire();
      } else {
        setError(cause instanceof Error ? cause.message : 'Could not reach the member service.');
        setChecking(false);
      }
    }
  }, [expire, updateSession]);

  useEffect(() => {
    void restore();
    return () => { generation.current++; };
  }, [restore]);

  const needsSetup = !!profile && (!profile.member.name.trim() || profile.member.mustChangePassword);

  return (
    <ScreenLoaderHost><SafeAreaView style={styles.page}>
      <StatusBar style="dark" />
      {checking || error ? (
        <View style={styles.loading}>
          {checking ? <ScreenLoader label="Checking member session"/> : <>
            <Brand />
            <Text accessibilityRole="alert" style={styles.message}>{error}</Text>
            <Pressable accessibilityRole="button" style={styles.retry} onPress={() => void restore()}>
              <Text style={styles.retryText}>Try again</Text>
            </Pressable>
          </>}
        </View>
      ) : (
        <SessionContext.Provider value={{ profile, accept: updateSession, expire, signOut }}>
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: '#FFFFFF' } }}>
            <Stack.Protected guard={!!profile && !needsSetup}><Stack.Screen name="index" /></Stack.Protected>
            <Stack.Protected guard={!profile}><Stack.Screen name="login" /></Stack.Protected>
            <Stack.Protected guard={needsSetup}><Stack.Screen name="setup" /></Stack.Protected>
          </Stack>
        </SessionContext.Provider>
      )}
    </SafeAreaView></ScreenLoaderHost>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#FFFFFF' },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 24, padding: 24 },
  message: { color: '#344B61', textAlign: 'center', maxWidth: 350 },
  retry: { borderRadius: 12, paddingVertical: 14, paddingHorizontal: 24, backgroundColor: '#10283F' },
  retryText: { color: '#FFFFFF', fontWeight: '700' },
});
