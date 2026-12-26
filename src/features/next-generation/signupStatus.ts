import type { User } from 'firebase/auth';

export interface IncompleteSignup {
  uid: string;
  name: string;
  email: string;
  provider: string;
  at: number;
  source: 'school' | 'unknown';
}
export interface SignupReport {
  rows: IncompleteSignup[];
  truncated: boolean;
  unknownUnavailable: boolean;
}

const path = '/api/school/signup-status';

// The server derives the caller and whether a form is still outstanding.
// Never send form fields or delay signup if the status service is unavailable.
export function noteSignup(user: User) {
  void user.getIdToken().then(token => fetch(path, {
    method: 'POST', headers: { Authorization: 'Bearer ' + token },
    cache: 'no-store', keepalive: true,
  })).catch(() => {});
}

export async function loadSignupReport(user: User, signal: AbortSignal): Promise<SignupReport> {
  const token = await user.getIdToken();
  const res = await fetch(path, {
    cache: 'no-store', signal, headers: { Authorization: 'Bearer ' + token },
  });
  if (!res.ok) throw Error('Report unavailable');
  const data: SignupReport = await res.json();
  if (!Array.isArray(data?.rows)) throw Error('Report unavailable');
  return data;
}
