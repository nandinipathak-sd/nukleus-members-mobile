import {validEmail} from '../lib/formValidation';
import { useEffect, useRef, useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { loginWithCode, logout, MemberApiError, requestLoginCode, resetPassword, type MemberProfile } from '../lib/memberApi';

type Props = {
  initialEmail: string;
  onClose: () => void;
  onDone: (profile: MemberProfile) => void;
};

export default function PasswordRecoveryDialog({ initialEmail, onClose, onDone }: Props) {
  const [email, setEmail] = useState(initialEmail);
  const [sentTo, setSentTo] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [retryAt, setRetryAt] = useState(0);
  const [verified, setVerified] = useState(false);
  const pending = useRef(false);
  const ownsSession = useRef(false);

  useEffect(() => {
    if (!retryAt) return;
    const timer = setTimeout(() => setRetryAt(0), Math.max(0, retryAt - Date.now()));
    return () => clearTimeout(timer);
  }, [retryAt]);

  async function run(action: 'send' | 'save' | 'close') {
    if (pending.current || (retryAt > Date.now() && action !== 'close')) return;
    const contact = email.trim();
    if (action === 'send' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact)) {
      setMessage('Enter a valid email address.');
      return;
    }
    if (action === 'save' && !verified && !/^\d{6}$/.test(code)) {
      setMessage('Enter the six-digit code from your email.');
      return;
    }
    if (action === 'save' && password.length < 10) {
      setMessage('Use at least 10 characters for your new password.');
      return;
    }
    pending.current = true;
    setBusy(true);
    setMessage('');
    Keyboard.dismiss();
    try {
      if (action === 'close') {
        if (ownsSession.current) await logout();
        onClose();
      } else if (action === 'send') {
        const delivery = await requestLoginCode(contact);
        if (sentTo) setMessage('A new code has been sent.');
        setSentTo(delivery.sentTo);
        setCode('');
        setVerified(false);
      } else {
        if (!verified) {
          await loginWithCode(contact, code);
          ownsSession.current = true;
          setVerified(true);
          setCode('');
        }
        const member = await resetPassword(password);
        ownsSession.current = false;
        setPassword('');
        onDone(member);
      }
    } catch (error) {
      if (error instanceof MemberApiError && (error.code === 'CODE_NEEDED' || error.code === 'NOT_SIGNED_IN')) {
        if (error.code === 'NOT_SIGNED_IN') {
          ownsSession.current = false;
          if (action === 'close') { onClose(); return; }
        }
        setVerified(false);
        setCode('');
        setPassword('');
        setSentTo('');
        setMessage('Request a fresh email code to reset your password.');
      } else {
        setMessage(error instanceof Error ? error.message : 'Please try again.');
      }
      if (error instanceof MemberApiError && error.retryAfterSeconds && error.retryAfterSeconds > 0) {
        setRetryAt(Date.now() + error.retryAfterSeconds * 1000);
      }
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  const disabled = busy || retryAt !== 0;
  const formDisabled=disabled || (sentTo ? ((!verified && !/^\d{6}$/.test(code)) || password.length<10) : !validEmail(email));
  const actionLabel = sentTo ? 'Save password' : 'Send reset code';
  return (
    <Modal transparent animationType="fade" visible onRequestClose={() => void run('close')}>
      <KeyboardAvoidingView style={styles.overlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.center}>
          <View style={styles.card} accessibilityViewIsModal>
            <Text accessibilityRole="header" style={styles.title}>{sentTo ? 'Choose a new password' : 'Reset password'}</Text>
            <Text style={styles.description}>{sentTo ? 'Code sent to ' + sentTo : 'Enter your member email to receive a six-digit code.'}</Text>
            {sentTo ? <>
              {!verified && <>
                <Text style={styles.label}>Email code</Text>
                <TextInput accessibilityLabel="Six-digit email code" keyboardType="number-pad" autoComplete="one-time-code"
                  value={code} maxLength={6} onChangeText={value => setCode(value.replace(/\D/g, ''))}
                  editable={!busy} style={styles.input} />
                {!!code && code.length<6 && <Text style={styles.message}>Enter all six digits.</Text>}
              </>}
              <Text style={styles.label}>New password</Text>
              <TextInput accessibilityLabel="New password" autoComplete="new-password" secureTextEntry autoCapitalize="none"
                autoCorrect={false} editable={!busy} value={password} onChangeText={setPassword} style={styles.input}
                returnKeyType="go" onSubmitEditing={() => void run('save')} />
              <Text style={password && password.length<10 ? styles.message : styles.hint}>Use at least 10 characters.</Text>
            </> : <>
              <Text style={styles.label}>Email address</Text>
              <TextInput accessibilityLabel="Email address" keyboardType="email-address" autoComplete="email" autoCorrect={false}
                autoCapitalize="none" editable={!busy} value={email} onChangeText={setEmail} maxLength={254} style={styles.input}
                returnKeyType="send" onSubmitEditing={() => void run('send')} />
              {!!email && !validEmail(email) && <Text style={styles.message}>Enter a valid email address.</Text>}
            </>}
            {!!message && <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.message}>{message}</Text>}
            <Pressable accessibilityRole="button" accessibilityLabel={actionLabel} disabled={formDisabled}
              onPress={() => void run(sentTo ? 'save' : 'send')} style={[styles.primary, formDisabled && styles.disabled]}>
              <Text style={styles.primaryText}>{busy ? 'Please wait…' : actionLabel}</Text>
            </Pressable>
            <View style={styles.links}>
              <Pressable accessibilityRole="button" disabled={busy} onPress={() => void run('close')} style={styles.linkButton}>
                <Text style={styles.link}>Back to sign in</Text>
              </Pressable>
              {!!sentTo && !verified && <Pressable accessibilityRole="button" disabled={disabled} onPress={() => void run('send')} style={styles.linkButton}>
                <Text style={styles.link}>Resend code</Text>
              </Pressable>}
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(15, 33, 52, 0.45)' },
  center: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', padding: 22 },
  card: { width: '100%', maxWidth: 430, backgroundColor: 'white', borderWidth: 1, borderColor: '#B6C9D5', borderRadius: 22, padding: 22 },
  title: { fontSize: 25, lineHeight: 32, fontWeight: '700', color: '#102437' },
  description: { marginTop: 6, fontSize: 15, lineHeight: 21, color: '#53677A' },
  label: { marginTop: 16, marginBottom: 6, fontSize: 14, fontWeight: '600', color: '#102437' },
  input: { minHeight: 48, borderWidth: 1, borderColor: '#B6C9D5', borderRadius: 12, paddingHorizontal: 12, color: '#102437', fontSize: 16 },
  hint: { marginTop: 6, color: '#53677A' }, message: { marginTop: 10, color: '#344C61', lineHeight: 20 },
  primary: { marginTop: 20, borderRadius: 12, minHeight: 48, alignItems: 'center', justifyContent: 'center', backgroundColor: '#112D42' },
  primaryText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' }, disabled: { opacity: 0.65 },
  links: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', marginTop: 4 },
  linkButton: { minHeight: 44, justifyContent: 'center' }, link: { color: '#006E86', fontWeight: '600' },
});
