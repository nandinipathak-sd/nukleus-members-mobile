import { createContext, useContext } from 'react';
import type { MemberProfile } from './memberApi';

type Session = {
  profile: MemberProfile | null;
  accept: (profile: MemberProfile) => void;
  expire: () => void;
  signOut: () => Promise<void>;
};

export const SessionContext = createContext<Session | null>(null);

export function useMemberSession() {
  const session = useContext(SessionContext);
  if (!session) throw new Error('Member session provider is missing.');
  return session;
}
