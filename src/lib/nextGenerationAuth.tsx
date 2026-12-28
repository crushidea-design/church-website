import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import {
  onAuthStateChanged,
  User,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  updateProfile,
  fetchSignInMethodsForEmail,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  collection,
  query,
  where,
  onSnapshot,
  serverTimestamp,
  Timestamp,
} from 'firebase/firestore';
import { auth, db, googleProvider, signInWithGoogle as firebaseSignInWithGoogle } from './firebase';
import { buildMemberRoleFields } from './nextGenerationRoles';
import { noteSignup } from '../features/next-generation/signupStatus';
import { isSchoolClassId } from '../features/sunday-school/signupClass';

const ADMIN_EMAIL = 'crushidea@gmail.com';

export type MemberRole = 'pending' | 'member' | 'rejected';
export const NEXT_GENERATION_DEPARTMENTS = ['청년', '교사', '학부모', '학생'] as const;
export type Department = typeof NEXT_GENERATION_DEPARTMENTS[number];
export interface NextGenerationRoleProfiles {
  teacher?: { groupIds: string[] };
  parent?: { childIds: string[] };
  youngAdult?: { enabled: boolean };
  /** requestedGroupId: class picked at sign-up; the pastor confirms it on approval. */
  student?: { groupId?: string; requestedGroupId?: string };
}

/** Department members that can only access the workbook (공과) tab. */
export const RESTRICTED_DEPARTMENTS: Department[] = ['학생'];

/** Tab slugs accessible to RESTRICTED_DEPARTMENTS members. */
export const STUDENT_ACCESSIBLE_TAB_SLUGS = ['elementary_workbook'] as const;

export const isRestrictedDepartment = (department: Department | undefined | null) =>
  !!department && (RESTRICTED_DEPARTMENTS as Department[]).includes(department);

export interface NextGenerationMember {
  uid: string;
  email: string;
  displayName: string;
  role: MemberRole;
  department: Department;
  departments?: Department[];
  primaryDepartment?: Department;
  roleProfiles?: NextGenerationRoleProfiles;
  church: string;
  intro: string;
  provider: 'email' | 'google';
  createdAt: Timestamp;
  approvedAt?: Timestamp;
  rejectedAt?: Timestamp;
  rejectionReason?: string;
  isNextGenerationAdmin?: boolean;
  /** Child member uids linked to a parent account ('학부모' department). */
  childIds?: string[];
  /** Display names for linked children, cached on the parent document. */
  childNames?: string[];
  /** Student's word-fruit group (single). */
  groupId?: string;
  /** Groups a teacher is responsible for. */
  groupIds?: string[];
  /** True once the parent has completed the onboarding modal. */
  parentOnboardingCompleted?: boolean;
  /** Children that don't use a phone — managed entirely by the parent. */
  proxyChildren?: Array<{ id: string; name: string; grade?: string; usesPhone: boolean; groupId?: string }>;
  /** On a student doc: parent's email entered at signup, used to auto-link on approval. */
  parentEmail?: string;
}

/** Stores a student's requested class inside roleProfiles (allowed by the create rule). */
function applyRequestedGroup(
  payload: Record<string, unknown>,
  roleFields: ReturnType<typeof buildMemberRoleFields>,
  requestedGroupId: string | undefined,
) {
  if (!roleFields.departments.includes('학생') || !isSchoolClassId(requestedGroupId)) return;
  payload.roleProfiles = {
    ...roleFields.roleProfiles,
    student: { ...roleFields.roleProfiles.student, requestedGroupId },
  };
}

export interface NextGenerationNotification {
  id: string;
  uid: string;
  type: 'approved' | 'rejected' | 'answered' | 'announcement' | 'material';
  kind?: 'school' | 'family';
  week?: string;
  message: string;
  rejectionReason?: string;
  createdAt: Timestamp;
  isRead: boolean;
}

export interface SignUpData {
  displayName: string;
  department: Department;
  departments?: Department[];
  church: string;
  intro: string;
  /** Only set when department === '학생' — used to auto-link the parent on approval. */
  parentEmail?: string;
  /** Only for '학생': 2027 class picked at sign-up (a request, not an assignment). */
  requestedGroupId?: string;
}

export interface EmailSignUpData extends SignUpData {
  email: string;
  password: string;
}

interface NextGenerationAuthContextType {
  user: User | null;
  member: NextGenerationMember | null;
  loading: boolean;
  isPastor: boolean;
  isMember: boolean;
  isPending: boolean;
  isRejected: boolean;
  hasAccess: boolean;
  needsSignUp: boolean;
  notifications: NextGenerationNotification[];
  unreadCount: number;
  materialInbox: boolean;
  inboxStatus: 'loading' | 'ready' | 'error';
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signUpWithEmail: (data: EmailSignUpData) => Promise<void>;
  signInWithGoogle: () => Promise<{ needsSignUp: boolean }>;
  completeGoogleSignUp: (data: SignUpData) => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  checkEmailExists: (email: string) => Promise<boolean>;
  markNotificationRead: (notificationId: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const NextGenerationAuthContext = createContext<NextGenerationAuthContextType>({
  user: null,
  member: null,
  loading: true,
  isPastor: false,
  isMember: false,
  isPending: false,
  isRejected: false,
  hasAccess: false,
  needsSignUp: false,
  notifications: [],
  unreadCount: 0,
  materialInbox: false,
  inboxStatus: 'loading',
  signInWithEmail: async () => {},
  signUpWithEmail: async () => {},
  signInWithGoogle: async () => ({ needsSignUp: false }),
  completeGoogleSignUp: async () => {},
  sendPasswordReset: async () => {},
  checkEmailExists: async () => false,
  markNotificationRead: async () => {},
  signOut: async () => {},
});

export const NextGenerationAuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [member, setMember] = useState<NextGenerationMember | null>(null);
  const [loading, setLoading] = useState(true);
  // Prevents false-positive "no member doc" detection during email sign-up
  const signingUp = useRef(false);
  const [needsSignUp, setNeedsSignUp] = useState(false);
  const [inbox, setInbox] = useState<{
    uid: string;
    items: NextGenerationNotification[];
    status: 'ready' | 'error';
  } | null>(null);
  const currentInbox = user && inbox?.uid === user.uid ? inbox : null;
  const notifications = React.useMemo(() => currentInbox?.items ?? [], [currentInbox]);
  const inboxStatus = currentInbox?.status ?? 'loading';

  const isRootNextGenerationAdmin = user?.email === ADMIN_EMAIL && user.emailVerified;
  const isPastor = isRootNextGenerationAdmin || !!member?.isNextGenerationAdmin;
  const isMember = !isPastor && member?.role === 'member';
  const isPending = !isPastor && member?.role === 'pending';
  const isRejected = !isPastor && member?.role === 'rejected';
  const hasAccess = isPastor || isMember;

  const unreadCount = notifications.filter(n => !n.isRead).length;

  // Fetch member doc and subscribe to changes
  useEffect(() => {
    if (!user || isRootNextGenerationAdmin) {
      setMember(null);
      setNeedsSignUp(false);
      return;
    }

    const memberRef = doc(db, 'next_generation_members', user.uid);
    const unsubscribe = onSnapshot(memberRef, (snap) => {
      if (snap.exists()) {
        const data = snap.data() as NextGenerationMember;
        setMember(data);
        setNeedsSignUp(false);
      } else {
        setMember(null);
        // Main-site members can legitimately have no next-generation profile.
        // Missing membership must never delete the shared Firebase account.
        if (!signingUp.current) setNeedsSignUp(true);
      }
      setLoading(false);
    }, () => {
      setMember(null);
      setLoading(false);
    });

    return () => unsubscribe();
  }, [user, isRootNextGenerationAdmin]);

  // The root account sees only its own automated material notices. Its old
  // announcements were never shown and should not become unread retroactively.
  useEffect(() => {
    if (!user) {
      setInbox(null);
      return;
    }
    const uid = user.uid;
    const own = query(collection(db, 'next_generation_notifications'), where('uid', '==', uid));
    const q = isRootNextGenerationAdmin ? query(own, where('type', '==', 'material')) : own;
    return onSnapshot(q, { includeMetadataChanges: isRootNextGenerationAdmin }, (snap) => {
      // An empty cache on launch must not clear the number set by a background push.
      if (isRootNextGenerationAdmin && snap.metadata.fromCache && !snap.metadata.hasPendingWrites) return;
      const items = snap.docs.map(d => ({ ...d.data(), id: d.id } as NextGenerationNotification));
      items.sort((a, b) => b.createdAt?.toMillis() - a.createdAt?.toMillis());
      setInbox({ uid, items, status: 'ready' });
    }, () => {
      setInbox({ uid, items: [], status: 'error' });
    });
  }, [user, isRootNextGenerationAdmin]);

  // Auth state listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);
      if (!currentUser) {
        setMember(null);
        setNeedsSignUp(false);
        setLoading(false);
      } else if (currentUser.email === ADMIN_EMAIL && currentUser.emailVerified) {
        setMember(null);
        setNeedsSignUp(false);
        setLoading(false);
      }
      // Member loading is handled by the member useEffect above
    });
    return () => unsubscribe();
  }, []);

  const signInWithEmail = useCallback(async (email: string, password: string) => {
    await signInWithEmailAndPassword(auth, email, password);
  }, []);

  const signUpWithEmail = useCallback(async (data: EmailSignUpData) => {
    const credential = await createUserWithEmailAndPassword(auth, data.email, data.password);
    signingUp.current = true;
    noteSignup(credential.user);
    try {
      await updateProfile(credential.user, { displayName: data.displayName });
      const memberRef = doc(db, 'next_generation_members', credential.user.uid);
      const roleFields = buildMemberRoleFields(data.departments || [data.department]);
      const payload: Record<string, unknown> = {
        uid: credential.user.uid,
        email: data.email,
        displayName: data.displayName,
        role: 'pending',
        ...roleFields,
        church: data.church,
        intro: data.intro,
        provider: 'email',
        createdAt: serverTimestamp(),
      };
      if (roleFields.departments.includes('학생') && data.parentEmail && data.parentEmail.trim()) {
        payload.parentEmail = data.parentEmail.trim().toLowerCase();
      }
      applyRequestedGroup(payload, roleFields, data.requestedGroupId);
      await setDoc(memberRef, payload);
      noteSignup(credential.user);
    } catch (err) {
      // Roll back the Auth account if Firestore write fails
      await credential.user.delete().catch(() => {});
      throw err;
    } finally {
      signingUp.current = false;
    }
  }, []);

  const signInWithGoogle = useCallback(async (): Promise<{ needsSignUp: boolean }> => {
    const googleUser = await firebaseSignInWithGoogle();
    // Check if member doc exists
    const memberRef = doc(db, 'next_generation_members', googleUser.uid);
    const snap = await getDoc(memberRef);
    if (!snap.exists()) {
      noteSignup(googleUser);
      setNeedsSignUp(true);
      return { needsSignUp: true };
    }
    return { needsSignUp: false };
  }, []);

  const completeGoogleSignUp = useCallback(async (data: SignUpData) => {
    if (!user) throw new Error('로그인 상태가 아닙니다.');
    const memberRef = doc(db, 'next_generation_members', user.uid);
    const roleFields = buildMemberRoleFields(data.departments || [data.department]);
    const payload: Record<string, unknown> = {
      uid: user.uid,
      email: user.email,
      displayName: data.displayName,
      role: 'pending',
      ...roleFields,
      church: data.church,
      intro: data.intro,
      provider: user.providerData.some(p => p.providerId === 'google.com') ? 'google' : 'email',
      createdAt: serverTimestamp(),
    };
    if (roleFields.departments.includes('학생') && data.parentEmail && data.parentEmail.trim()) {
      payload.parentEmail = data.parentEmail.trim().toLowerCase();
    }
    applyRequestedGroup(payload, roleFields, data.requestedGroupId);
    await setDoc(memberRef, payload);
    noteSignup(user);
    setNeedsSignUp(false);
  }, [user]);

  const sendPasswordReset = useCallback(async (email: string) => {
    await sendPasswordResetEmail(auth, email);
  }, []);

  const checkEmailExists = useCallback(async (email: string): Promise<boolean> => {
    const methods = await fetchSignInMethodsForEmail(auth, email);
    return methods.length > 0;
  }, []);

  const markNotificationRead = useCallback(async (notificationId: string) => {
    const ref = doc(db, 'next_generation_notifications', notificationId);
    await updateDoc(ref, { isRead: true });
  }, []);

  const signOut = useCallback(async () => {
    setMember(null);
    setNeedsSignUp(false);
    setInbox(null);
    await auth.signOut();
  }, []);

  const value = React.useMemo<NextGenerationAuthContextType>(() => ({
    user,
    member,
    loading,
    isPastor,
    isMember,
    isPending,
    isRejected,
    hasAccess,
    needsSignUp,
    notifications,
    unreadCount,
    materialInbox: isRootNextGenerationAdmin,
    inboxStatus,
    signInWithEmail,
    signUpWithEmail,
    signInWithGoogle,
    completeGoogleSignUp,
    sendPasswordReset,
    checkEmailExists,
    markNotificationRead,
    signOut,
  }), [
    user, member, loading, isPastor, isMember, isPending, isRejected,
    hasAccess, needsSignUp, notifications, unreadCount, isRootNextGenerationAdmin, inboxStatus,
    signInWithEmail, signUpWithEmail, signInWithGoogle, completeGoogleSignUp,
    sendPasswordReset, checkEmailExists, markNotificationRead, signOut,
  ]);

  return (
    <NextGenerationAuthContext.Provider value={value}>
      {children}
    </NextGenerationAuthContext.Provider>
  );
};

export const useNextGenerationAuth = () => useContext(NextGenerationAuthContext);
