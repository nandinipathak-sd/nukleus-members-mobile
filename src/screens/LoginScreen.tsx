import {validEmail,validPhone} from '../lib/formValidation';
import { Link } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  Image, Keyboard, KeyboardAvoidingView, Platform,
  Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import Brand, { BrandLoader } from '../components/Brand';
import PasswordRecoveryDialog from '../components/PasswordRecoveryDialog';
import {
  loginWithCode, loginWithPassword, MemberApiError, requestLoginCode,
  type MemberProfile,
} from '../lib/memberApi';

type Method = 'password' | 'email';
type Field = 'contact' | 'password' | 'code';

const termsUrl = 'https://www.nukleus.work/terms-and-conditions/';
const privacyUrl = 'https://www.nukleus.work/privacy-policy-mobile-app/';

const colors = {
  ink: '#102437', muted: '#53677A', accent: '#007691', pale: '#EAF6F8',
  line: '#CFDBE2', navy: '#112D42', white: '#FFFFFF', error: '#A43134',
};

export default function LoginScreen({ onSignedIn }: { onSignedIn: (profile: MemberProfile) => void }) {
  const [method, setMethod] = useState<Method>('password');
  const [passwordFieldsHeight, setPasswordFieldsHeight] = useState(0);
  const [contact, setContact] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [focused, setFocused] = useState<Field | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [waitUntil, setWaitUntil] = useState(0);
  const [now, setNow] = useState(Date.now);
  const submitting = useRef(false);
  const passwordInput = useRef<ComponentRef<typeof TextInput>>(null);
  const codeInput = useRef<ComponentRef<typeof TextInput>>(null);
  const emailCode = method === 'email';
  const verifying = emailCode && Boolean(sentTo);
  const remaining = Math.max(0, Math.ceil((waitUntil - now) / 1000));

  useEffect(() => {
    if (!waitUntil) return;
    const timer = setInterval(() => {
      const time = Date.now();
      setNow(time);
      if (time >= waitUntil) setWaitUntil(0);
    }, 500);
    return () => clearInterval(timer);
  }, [waitUntil]);

  const validContact=validEmail(contact) || (!emailCode && validPhone(contact));
  const ready=validContact && (verifying ? /^\d{6}$/.test(code) : emailCode || !!password);
  const submitDisabled=busy || remaining>0 || !ready;
  function clearMessage() {
    setError('');
    setNotice('');
  }

  function changeMethod(next: Method) {
    if (submitting.current || next === method) return;
    Keyboard.dismiss();
    clearMessage();
    setMethod(next);
    setSentTo('');
    setCode('');
    setPassword('');
    setShowPassword(false);
    if (next === 'email' && !contact.includes('@')) setContact('');
  }

  async function submit(resend = false) {
    if (submitting.current || remaining) return;
    clearMessage();
    const id = contact.trim();
    if (!validContact) {
      setError(emailCode ? 'Enter a valid email address.' : 'Enter your email or mobile number.');
      return;
    }
    if (!emailCode && !password) {
      setError('Enter your password.');
      passwordInput.current?.focus();
      return;
    }
    if (verifying && !resend && !/^\d{6}$/.test(code)) {
      setError('Enter the six-digit code from your email.');
      codeInput.current?.focus();
      return;
    }

    Keyboard.dismiss();
    submitting.current = true;
    setBusy(true);
    try {
      if (emailCode && (!verifying || resend)) {
        const delivery = await requestLoginCode(id);
        setSentTo(delivery.sentTo || id);
        setCode('');
        if (resend) setNotice('A new code has been sent.');
        return;
      }
      const profile = emailCode
        ? await loginWithCode(id, code)
        : await loginWithPassword(id, password);
      setPassword('');
      setCode('');
      onSignedIn(profile);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Unable to sign in. Please try again.';
      if (cause instanceof MemberApiError) {
        setError(cause.triesLeft === undefined ? message : message + ' Attempts left: ' + cause.triesLeft + '.');
        if (cause.retryAfterSeconds && cause.retryAfterSeconds > 0) {
          const start = Date.now();
          setNow(start);
          setWaitUntil(start + cause.retryAfterSeconds * 1000);
        }
      } else {
        setError(message);
      }
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  const actionLabel = remaining ? 'Try again in ' + remaining + 's'
    : verifying ? 'Verify and sign in' : emailCode ? 'Send email code' : 'Sign in';

  return (
    <KeyboardAvoidingView style={styles.page} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag" showsVerticalScrollIndicator={false}>
        <View style={styles.column}>
          <Brand />
          <Image source={require('../../assets/login-lobby.jpg')} resizeMode="cover"
            accessible={false} style={styles.lobby} />
          <View style={styles.heading}>
            <Text accessibilityRole="header" style={styles.title}>{verifying ? 'Check your email' : 'Welcome back'}</Text>
            <Text style={styles.description} numberOfLines={verifying ? 1 : undefined} ellipsizeMode="middle">{verifying
              ? 'Code sent to ' + sentTo
              : 'Sign in to your Nukleus workspace.'}</Text>
          </View>
          <View style={styles.credentialsCard}>
            <View style={styles.methods} accessibilityRole="tablist">
              {(['password', 'email'] as const).map(item => (
                <Pressable key={item} accessibilityRole="tab" accessibilityState={{ selected: method === item, disabled: busy }}
                  disabled={busy} onPress={() => changeMethod(item)} style={[styles.method, method === item && styles.methodOn]}>
                  <Text style={[styles.methodText, method === item && styles.methodTextOn]}>{item === 'email' ? 'Email code' : 'Password'}</Text>
                </Pressable>
              ))}
            </View>
            <View style={emailCode ? { minHeight: passwordFieldsHeight } : undefined}
              onLayout={emailCode ? undefined : event => setPasswordFieldsHeight(event.nativeEvent.layout.height)}>
              {!verifying && <View style={styles.field}>
                <Text style={styles.label}>{emailCode ? 'Email address' : 'Email or mobile number'}</Text>
                <TextInput accessibilityLabel={emailCode ? 'Email address' : 'Email or mobile number'}
                  autoCorrect={false} autoCapitalize="none" autoComplete={emailCode ? 'email' : 'username'}
                  keyboardType="email-address" returnKeyType={emailCode ? 'send' : 'next'}
                  submitBehavior={emailCode ? 'blurAndSubmit' : 'submit'}
                  onSubmitEditing={() => { if (emailCode) void submit(); else passwordInput.current?.focus(); }}
                  editable={!busy} value={contact} onChangeText={value => { setContact(value); clearMessage(); }}
                  onFocus={() => setFocused('contact')} onBlur={() => setFocused(null)}
                  placeholder={emailCode ? 'you@company.com' : 'Enter email or mobile number'} placeholderTextColor="#758796"
                  maxLength={254} style={[styles.input, focused === 'contact' && styles.focused]} />
                {!!contact && !validContact && <Text style={styles.error}>{emailCode?"Enter a valid email address.":"Enter a valid email or mobile number."}</Text>}
              </View>}
              {!emailCode && <View style={styles.field}>
                <View style={styles.passwordLabelRow}>
                  <Text style={styles.label}>Password</Text>
                  <Pressable accessibilityRole="button" disabled={busy} hitSlop={8} onPress={() => {
                    Keyboard.dismiss(); clearMessage(); setPassword(''); setShowPassword(false); setRecoveryOpen(true);
                  }}>
                    <Text style={styles.textButton}>Forgot password?</Text>
                  </Pressable>
                </View>
                <View style={[styles.passwordBox, focused === 'password' && styles.focused]}>
                  <TextInput ref={passwordInput} accessibilityLabel="Password" value={password}
                    secureTextEntry={!showPassword} autoCorrect={false} autoCapitalize="none" autoComplete="current-password"
                    editable={!busy} onChangeText={value => { setPassword(value); clearMessage(); }}
                    returnKeyType="go" onSubmitEditing={() => void submit()}
                    onFocus={() => setFocused('password')} onBlur={() => setFocused(null)}
                    placeholder="Enter password" placeholderTextColor="#758796" style={styles.passwordInput} />
                  <Pressable accessibilityRole="button" accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
                    disabled={busy} onPress={() => setShowPassword(value => !value)} style={styles.passwordToggle}>
                    <Text style={styles.textButton}>{showPassword ? 'Hide' : 'Show'}</Text>
                  </Pressable>
                </View>
              </View>}
              {verifying && <View style={styles.field}>
                <Text style={styles.label}>Email code</Text>
                <TextInput ref={codeInput} accessibilityLabel="Six-digit email code" value={code}
                  keyboardType="number-pad" autoComplete="one-time-code" returnKeyType="go" maxLength={6} editable={!busy}
                  onSubmitEditing={() => void submit()} onChangeText={value => { setCode(value.replace(/\D/g, '')); clearMessage(); }}
                  onFocus={() => setFocused('code')} onBlur={() => setFocused(null)}
                  placeholder="6-digit code" placeholderTextColor="#758796"
                  style={[styles.input, focused === 'code' && styles.focused]} />
                {!!code && code.length!==6 && <Text style={styles.error}>Enter all six digits.</Text>}
              </View>}
              {emailCode && !verifying && <Text style={styles.hint}>Verifying a new email creates a member account.</Text>}
              {verifying && <View style={styles.codeTools}>
                <Pressable accessibilityRole="button" disabled={busy || remaining > 0}
                  onPress={() => void submit(true)} style={styles.secondary}><Text style={styles.textButton}>Resend code</Text></Pressable>
                <Pressable accessibilityRole="button" disabled={busy} onPress={() => {
                  Keyboard.dismiss(); setSentTo(''); setCode(''); clearMessage();
                }} style={styles.secondary}><Text style={styles.textButton}>Change email</Text></Pressable>
              </View>}
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel={actionLabel} accessibilityState={{ busy, disabled: submitDisabled }}
              disabled={submitDisabled} onPress={() => void submit()}
              style={({ pressed }) => [styles.primary, pressed && styles.pressed, submitDisabled && styles.inactive]}>
              {busy && <BrandLoader size={18} />}
              <Text style={styles.primaryText}>{busy ? 'Please wait…' : actionLabel}</Text>
            </Pressable>
          </View>
          {!!error && <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>}
          {!!notice && <Text accessibilityLiveRegion="polite" style={styles.notice}>{notice}</Text>}
        </View>
        <Text style={styles.footer}>
          {"By using this app you agree to Nukleus Coworking's "}
          <Link href={termsUrl} target="_blank" rel="noopener noreferrer" style={styles.footerLink}>Terms and Conditions</Link>
          {' and also the following '}
          <Link href={termsUrl} target="_blank" rel="noopener noreferrer" style={styles.footerLink}>Terms</Link>
          {' and '}
          <Link href={privacyUrl} target="_blank" rel="noopener noreferrer" style={styles.footerLink}>Privacy Policy</Link>
          {'.'}
        </Text>
      </ScrollView>
      {recoveryOpen && <PasswordRecoveryDialog initialEmail={contact.includes('@') ? contact.trim() : ''}
        onClose={() => setRecoveryOpen(false)} onDone={onSignedIn} />}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.white },
  scroll: { flexGrow: 1, alignItems: 'center', paddingHorizontal: 24, paddingTop: 18, paddingBottom: 32 },
  column: { width: '100%', maxWidth: 480 },
  footer: { width: '100%', maxWidth: 480, marginTop: 'auto', paddingTop: 24, textAlign: 'center', color: colors.muted, fontSize: 13, lineHeight: 19 },
  footerLink: { color: '#1155B6', textDecorationLine: 'underline' },
  lobby: { width: '100%', height: 146, borderRadius: 16, backgroundColor: '#E3EBEB', marginTop: 20 },
  heading: { marginTop: 22, gap: 4 },
  title: { color: colors.ink, fontSize: 32, lineHeight: 39, letterSpacing: -1.3, fontWeight: '700' },
  description: { color: colors.muted, fontSize: 15, lineHeight: 22 },
  credentialsCard: {
    marginTop: 18, padding: 18, backgroundColor: colors.white,
    borderWidth: 1, borderColor: '#ABC1CE', borderRadius: 22,
    boxShadow: '0px 8px 20px -5px rgba(22, 45, 74, 0.24)',
  },
  methods: { flexDirection: 'row', padding: 3, borderRadius: 13, backgroundColor: '#EFF3F5' },
  method: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6, borderRadius: 10 },
  methodOn: { backgroundColor: colors.white, borderColor: '#D6E3E8', borderWidth: 1 },
  methodText: { color: colors.muted, fontSize: 14, fontWeight: '600' },
  methodTextOn: { color: colors.accent },
  field: { marginTop: 16, gap: 6 },
  label: { color: colors.ink, fontSize: 14, fontWeight: '600' },
  passwordLabelRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', columnGap: 8 },
  input: { borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white, borderRadius: 12,
    minHeight: 50, paddingHorizontal: 14, paddingVertical: 11, color: colors.ink, fontSize: 16 },
  focused: { borderColor: colors.accent },
  passwordBox: { borderWidth: 1, borderColor: colors.line, borderRadius: 12, flexDirection: 'row', alignItems: 'center' },
  passwordInput: { flex: 1, minHeight: 48, paddingLeft: 14, paddingVertical: 11, color: colors.ink, fontSize: 16 },
  passwordToggle: { minHeight: 48, minWidth: 52, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 12 },
  textButton: { color: colors.accent, fontSize: 14, fontWeight: '600' },
  hint: { color: colors.muted, fontSize: 13, lineHeight: 19, marginTop: 10 },
  error: { color: colors.error, backgroundColor: '#FFF0F0', padding: 12, borderRadius: 10, marginTop: 12, lineHeight: 20 },
  notice: { color: colors.ink, backgroundColor: colors.pale, padding: 12, borderRadius: 10, marginTop: 12 },
  primary: { minHeight: 52, marginTop: 20, borderRadius: 12, backgroundColor: colors.navy, alignItems: 'center',
    justifyContent: 'center', flexDirection: 'row', gap: 8, paddingVertical: 12, paddingHorizontal: 16 },
  primaryText: { color: colors.white, fontWeight: '700', fontSize: 16 },
  pressed: { backgroundColor: '#224A63' },
  inactive: { opacity: 0.7 },
  codeTools: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8, marginTop: 4 },
  secondary: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 3 },
});
