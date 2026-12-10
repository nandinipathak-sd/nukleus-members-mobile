import { useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput } from 'react-native';
import Brand from '../components/Brand';
import { changePassword, MemberApiError, setMemberName, setPassword } from '../lib/memberApi';
import { useMemberSession } from '../lib/session';

export default function AccountSetup() {
  const { profile, accept, expire, signOut } = useMemberSession();
  const [name, setName] = useState('');
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submitting = useRef(false);
  if (!profile) return null;
  const needsName = !profile.member.name.trim();
  const hasPassword = profile.member.hasPassword;
  const ready = needsName ? !!name.trim() : newPassword.length >= 10 && (!hasPassword || !!oldPassword);

  async function submit(leaving: boolean) {
    if (submitting.current || (!leaving && !ready)) return;
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      if (leaving) await signOut();
      else if (needsName) accept(await setMemberName(name.trim()));
      else if (hasPassword) accept(await changePassword(oldPassword, newPassword));
      else accept(await setPassword(newPassword));
    } catch (cause) {
      if (cause instanceof MemberApiError && cause.code === 'NOT_SIGNED_IN') expire();
      else setError(cause instanceof Error ? cause.message : 'Please try again.');
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView style={styles.page} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <Brand />
        <Text accessibilityRole="header" style={styles.title}>{needsName ? 'What’s your name?' : 'Update your password'}</Text>
        {needsName ? <>
          <Text style={styles.label}>Full name</Text>
          <TextInput accessibilityLabel="Full name" autoComplete="name" autoCapitalize="words" value={name} onChangeText={setName}
            maxLength={120} editable={!busy} style={styles.input} returnKeyType="done" onSubmitEditing={() => void submit(false)} />
        </> : <>
          {hasPassword && <>
            <Text style={styles.label}>Current password</Text>
            <TextInput accessibilityLabel="Current password" autoComplete="current-password" secureTextEntry autoCapitalize="none"
              autoCorrect={false} value={oldPassword} onChangeText={setOldPassword} editable={!busy} style={styles.input} />
          </>}
          <Text style={styles.label}>New password</Text>
          <TextInput accessibilityLabel="New password" autoComplete="new-password" secureTextEntry autoCapitalize="none"
            autoCorrect={false} value={newPassword} onChangeText={setNewPassword} editable={!busy} style={styles.input} />
          <Text style={styles.hint}>Use at least 10 characters.</Text>
        </>}
        {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
        <Pressable accessibilityRole="button" disabled={busy || !ready} onPress={() => void submit(false)}
          style={[styles.primary, (busy || !ready) && styles.disabled]}>
          <Text style={styles.primaryText}>{busy ? 'Please wait…' : 'Save and continue'}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" disabled={busy} onPress={() => void submit(true)} style={styles.secondary}>
          <Text style={styles.link}>Sign out</Text>
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#FFFFFF' },
  body: { padding: 24, paddingTop: 32, width: '100%', maxWidth: 540, alignSelf: 'center' },
  title: { color: '#10283F', fontSize: 28, fontWeight: '700', marginVertical: 24 },
  label: { fontWeight: '600', color: '#10283F', marginTop: 12, marginBottom: 6 },
  input: { borderColor: '#B8CBD4', borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, minHeight: 50, color: '#10283F' },
  hint: { color: '#526877', marginTop: 6 },
  error: { color: '#AA2535', marginTop: 12 },
  primary: { backgroundColor: '#10283F', alignItems: 'center', padding: 16, borderRadius: 12, marginTop: 24 },
  primaryText: { color: 'white', fontWeight: '700' }, disabled: { opacity: 0.55 },
  secondary: { alignItems: 'center', padding: 16 }, link: { color: '#006684', fontWeight: '600' },
});
