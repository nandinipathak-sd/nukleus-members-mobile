import LoginScreen from '../screens/LoginScreen';
import { useMemberSession } from '../lib/session';

export default function Login() {
  const { accept } = useMemberSession();
  return <LoginScreen onSignedIn={accept} />;
}
