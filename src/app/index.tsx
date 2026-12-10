import HomeScreen from '../screens/HomeScreen';
import { useMemberSession } from '../lib/session';

export default function Home() {
  const { profile, signOut, expire, accept } = useMemberSession();
  if (!profile) return null;
  return <HomeScreen profile={profile} onSignOut={signOut} onExpired={expire} onProfileChanged={accept} />;
}
