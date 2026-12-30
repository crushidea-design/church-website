// Members tab body extracted from NextGenerationAdmin.tsx. Includes
// the per-member row card; all data and callbacks flow in via props.
import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BookOpen,
  CheckCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Users,
  XCircle,
} from 'lucide-react';
import { Department, NextGenerationMember, NEXT_GENERATION_DEPARTMENTS } from '../../lib/nextGenerationAuth';
import { getMemberDepartments, getPrimaryDepartment, hasDepartment } from '../../lib/nextGenerationRoles';
import {
  AdminTab,
  DEPT_COLORS,
  NEXT_NOTIFICATION_TARGETS,
  NOTIFICATION_DEPARTMENT_OPTIONS,
  StatusRow,
  formatAdminDate as formatDate,
} from './adminHelpers';
import type { WordFruitGroup } from '../word-fruit/types';
import IncompleteSignups from './IncompleteSignups';
import type { VirtualChildProfile } from './virtualChildren';
import { getVirtualChildrenForMember } from './virtualChildren';
import { GROUP_NAMES } from '../../lib/schoolHomerooms';
import { getRequestedSchoolClass } from '../sunday-school/signupClass';

export type SystemHealth = {
  ok: boolean;
  adminInitialized: boolean;
  messagingAvailable: boolean;
  firestoreReachable: boolean;
  activeTokenCount: number;
  error?: string;
};

type NotificationAudience = 'all' | Department[];

function MemberRow({
  m,
  members,
  virtualChildren,
  wordFruitGroups,
  expandedId,
  submitting,
  onToggleExpand,
  onApprove,
  onOpenReject,
  onToggleAdmin,
  onUpdateRoles,
  onLinkParentChild,
  onCreateTeacherAssignedChild,
  onDelete,
}: {
  m: NextGenerationMember;
  members: NextGenerationMember[];
  virtualChildren: VirtualChildProfile[];
  wordFruitGroups: WordFruitGroup[];
  expandedId: string | null;
  submitting: boolean;
  onToggleExpand: (id: string | null) => void;
  onApprove: (uid: string) => void;
  onOpenReject: (uid: string) => void;
  onToggleAdmin: (m: NextGenerationMember) => void;
  onUpdateRoles: (member: NextGenerationMember, departments: Department[], primaryDepartment: Department) => void;
  onLinkParentChild: (parent: NextGenerationMember, student: NextGenerationMember) => void;
  onCreateTeacherAssignedChild: (teacher: NextGenerationMember, child: { name: string; grade: string; groupId: string }) => void;
  onDelete: (uid: string) => void;
}) {
  const isExpanded = expandedId === m.uid;
  const primaryDepartment = getPrimaryDepartment(m);
  const departments = getMemberDepartments(m);
  const [draftDepartments, setDraftDepartments] = useState<Department[]>(departments);
  const [draftPrimaryDepartment, setDraftPrimaryDepartment] = useState<Department>(primaryDepartment);
  const [linkTargetUid, setLinkTargetUid] = useState('');
  const [assignedChildName, setAssignedChildName] = useState('');
  const [assignedChildGrade, setAssignedChildGrade] = useState('');
  const [assignedChildGroupId, setAssignedChildGroupId] = useState(m.groupIds?.[0] ?? '');
  const requestedClass = getRequestedSchoolClass(m);
  const parentDepartment = NEXT_GENERATION_DEPARTMENTS[2];
  const studentDepartment = NEXT_GENERATION_DEPARTMENTS[3];
  const isParent = hasDepartment(m, parentDepartment);
  const isStudent = hasDepartment(m, studentDepartment);
  const isTeacher = hasDepartment(m, NEXT_GENERATION_DEPARTMENTS[1]);
  const assignedVirtualChildren = getVirtualChildrenForMember(virtualChildren, m);
  const groupNameById = new Map(wordFruitGroups.map((group) => [group.id, group.name]));
  const parentOptions = members.filter((member) => member.role === 'member' && hasDepartment(member, parentDepartment));
  const studentOptions = members.filter((member) => member.role === 'member' && hasDepartment(member, studentDepartment));
  const linkOptions = isParent
    ? studentOptions.filter((student) => student.uid !== m.uid && !(m.childIds ?? []).includes(student.uid))
    : isStudent
      ? parentOptions.filter((parent) => parent.uid !== m.uid && !(parent.childIds ?? []).includes(m.uid))
      : [];

  useEffect(() => {
    setDraftDepartments(departments);
    setDraftPrimaryDepartment(primaryDepartment);
    setLinkTargetUid('');
    setAssignedChildName('');
    setAssignedChildGrade('');
    setAssignedChildGroupId(m.groupIds?.[0] ?? '');
  }, [m.uid, departments.join('|'), primaryDepartment, m.groupIds?.join('|')]);

  const toggleDraftDepartment = (department: Department) => {
    setDraftDepartments((current) => {
      if (current.includes(department)) {
        if (current.length === 1) return current;
        const next = current.filter((item) => item !== department);
        if (!next.includes(draftPrimaryDepartment)) {
          setDraftPrimaryDepartment(next[0]);
        }
        return next;
      }
      return [...current, department];
    });
  };

  const roleChanged =
    draftPrimaryDepartment !== primaryDepartment ||
    draftDepartments.length !== departments.length ||
    draftDepartments.some((department) => !departments.includes(department));

  return (
    <div className="border border-gray-200 rounded-lg overflow-hidden mb-2">
      <button
        onClick={() => onToggleExpand(isExpanded ? null : m.uid)}
        className="w-full flex items-center gap-3 p-3 text-left hover:bg-gray-50 transition-colors"
      >
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-medium text-gray-900 text-sm">{m.displayName}</span>
            {departments.map((department) => (
              <span
                key={department}
                className={`text-xs px-2 py-0.5 rounded-full font-medium ${DEPT_COLORS[department]} ${
                  department === primaryDepartment ? 'ring-2 ring-offset-1 ring-amber-300' : ''
                }`}
                title={department === primaryDepartment ? '대표 역할' : undefined}
              >
                {department}
              </span>
            ))}
            {m.role === 'pending' && (
              <span className="text-xs px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 font-medium">대기중</span>
            )}
            {m.role === 'member' && (
              <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 font-medium">승인</span>
            )}
            {m.isNextGenerationAdmin && (
              <span className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full bg-slate-900 text-white font-medium">
                <ShieldCheck size={11} /> 관리자
              </span>
            )}
            {m.role === 'rejected' && (
              <span className="text-xs px-2 py-0.5 rounded-full bg-red-100 text-red-700 font-medium">반려</span>
            )}
          </div>
          <p className="text-xs text-gray-500 mt-0.5">
            {m.email} · {m.church} · {formatDate(m.createdAt)}
          </p>
        </div>
        {isExpanded ? (
          <ChevronUp size={16} className="text-gray-400 flex-shrink-0" />
        ) : (
          <ChevronDown size={16} className="text-gray-400 flex-shrink-0" />
        )}
      </button>

      {isExpanded && (
        <div className="border-t border-gray-100 p-3 bg-gray-50 space-y-3">
          {requestedClass && (
            <div>
              <p className="text-xs font-medium text-gray-500 mb-1">희망 주일학교 반</p>
              <p className="text-sm text-gray-700">
                {GROUP_NAMES[requestedClass]}
                {m.role === 'pending' && !m.groupId && (
                  <span className="ml-1 text-xs text-gray-500">(승인하면 이 반으로 배정됩니다)</span>
                )}
              </p>
            </div>
          )}
          {m.intro && (
            <div>
              <p className="text-xs font-medium text-gray-500 mb-1">자기소개</p>
              <p className="text-sm text-gray-700">{m.intro}</p>
            </div>
          )}
          {m.role === 'rejected' && m.rejectionReason && (
            <div>
              <p className="text-xs font-medium text-gray-500 mb-1">반려 사유</p>
              <p className="text-sm text-red-600">{m.rejectionReason}</p>
            </div>
          )}
          <div className="rounded-lg border border-amber-200 bg-white p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-bold text-amber-800">역할 수정</p>
                <p className="mt-0.5 text-[11px] leading-4 text-gray-500">
                  기존 회원도 여러 역할을 가질 수 있습니다. 대표 역할은 화면에서 가장 먼저 보입니다.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onUpdateRoles(m, draftDepartments, draftPrimaryDepartment)}
                disabled={submitting || !roleChanged}
                className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-white transition-colors hover:bg-amber-600 disabled:cursor-not-allowed disabled:opacity-50"
              >
                저장
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {NEXT_GENERATION_DEPARTMENTS.map((department) => (
                <label
                  key={department}
                  className={`flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold ${
                    draftDepartments.includes(department)
                      ? 'border-amber-300 bg-amber-50 text-amber-900'
                      : 'border-gray-200 bg-gray-50 text-gray-500'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={draftDepartments.includes(department)}
                    onChange={() => toggleDraftDepartment(department)}
                    className="h-3.5 w-3.5 rounded border-amber-300 text-amber-600 focus:ring-amber-400"
                  />
                  {department}
                </label>
              ))}
            </div>
            <label className="mt-3 block text-xs font-bold text-gray-600">
              대표 역할
              <select
                value={draftPrimaryDepartment}
                onChange={(e) => setDraftPrimaryDepartment(e.target.value as Department)}
                className="mt-1 w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-amber-400"
              >
                {draftDepartments.map((department) => (
                  <option key={department} value={department}>
                    {department}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {(isParent || isStudent) && (
            <div className="rounded-lg border border-emerald-200 bg-white p-3">
              <div className="mb-2">
                <p className="text-xs font-bold text-emerald-800">부모-학생 계정 연결</p>
                <p className="mt-0.5 text-[11px] leading-4 text-gray-500">
                  이미 가입한 학생 아이디와 부모 계정을 관리자가 직접 연결할 수 있습니다.
                </p>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row">
                <select
                  value={linkTargetUid}
                  onChange={(e) => setLinkTargetUid(e.target.value)}
                  className="min-w-0 flex-1 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-emerald-400"
                >
                  <option value="">{isParent ? '연결할 학생 선택' : '연결할 부모 선택'}</option>
                  {linkOptions.map((member) => (
                    <option key={member.uid} value={member.uid}>
                      {member.displayName} ({member.email})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={submitting || !linkTargetUid}
                  onClick={() => {
                    const target = members.find((member) => member.uid === linkTargetUid);
                    if (!target) return;
                    if (isParent) onLinkParentChild(m, target);
                    if (isStudent) onLinkParentChild(target, m);
                    setLinkTargetUid('');
                  }}
                  className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  연결하기
                </button>
              </div>
              {linkOptions.length === 0 && (
                <p className="mt-2 text-[11px] font-bold text-gray-400">
                  연결할 수 있는 승인된 {isParent ? '학생' : '부모'} 계정이 없습니다.
                </p>
              )}
            </div>
          )}

          {(isParent || isTeacher) && (
            <div className="rounded-lg border border-sky-200 bg-white p-3">
              <div className="mb-2">
                <p className="text-xs font-bold text-sky-800">배정된 가상/전담 아이</p>
                <p className="mt-0.5 text-[11px] leading-4 text-gray-500">
                  부모가 등록한 폰 없는 아이와 관리자가 교사에게 붙인 아이가 여기에 표시됩니다.
                </p>
              </div>
              {assignedVirtualChildren.length === 0 ? (
                <p className="rounded-lg border border-dashed border-sky-100 bg-sky-50/60 p-2 text-[11px] font-bold text-gray-400">
                  아직 배정된 아이가 없습니다.
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {assignedVirtualChildren.map((child) => {
                    const isTeacherAssigned = (child.assignedTeacherUids ?? []).includes(m.uid);
                    const groupLabel = groupNameById.get(child.groupId ?? '') ?? child.groupId ?? '반 미배정';
                    return (
                      <span
                        key={child.id}
                        className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-bold text-sky-900"
                      >
                        {child.displayName} · {isTeacherAssigned ? '교사 전담' : '부모 관리'} · {groupLabel}
                      </span>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {isTeacher && (
            <div className="rounded-lg border border-sky-200 bg-white p-3">
              <div className="mb-2">
                <p className="text-xs font-bold text-sky-800">교사 전담 아이 추가</p>
                <p className="mt-0.5 text-[11px] leading-4 text-gray-500">
                  부모가 교회에 다니지 않는 특별한 경우, 관리자가 이 교사에게 직접 아이를 붙일 수 있습니다.
                </p>
              </div>
              <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_120px_150px_auto]">
                <input
                  value={assignedChildName}
                  onChange={(e) => setAssignedChildName(e.target.value)}
                  placeholder="아이 이름"
                  className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-sky-400"
                />
                <input
                  value={assignedChildGrade}
                  onChange={(e) => setAssignedChildGrade(e.target.value)}
                  placeholder="학년"
                  className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-sky-400"
                />
                <select
                  value={assignedChildGroupId}
                  onChange={(e) => setAssignedChildGroupId(e.target.value)}
                  className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-sky-400"
                >
                  <option value="">담당 반 선택</option>
                  {(m.groupIds ?? []).map((groupId) => (
                    <option key={groupId} value={groupId}>
                      {groupNameById.get(groupId) ?? groupId}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={submitting || !assignedChildName.trim() || !assignedChildGroupId.trim()}
                  onClick={() => {
                    onCreateTeacherAssignedChild(m, {
                      name: assignedChildName.trim(),
                      grade: assignedChildGrade.trim(),
                      groupId: assignedChildGroupId.trim(),
                    });
                    setAssignedChildName('');
                    setAssignedChildGrade('');
                  }}
                  className="rounded-lg bg-sky-600 px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  추가
                </button>
              </div>
              {(m.groupIds ?? []).length === 0 && (
                <p className="mt-2 text-[11px] font-bold text-rose-500">
                  이 교사에게 담당 반을 먼저 배정해야 전담 아이를 추가할 수 있습니다.
                </p>
              )}
            </div>
          )}

          <div className="flex gap-2 flex-wrap">
            {m.role === 'pending' && (
              <>
                <button
                  onClick={() => onApprove(m.uid)}
                  disabled={submitting}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-500 hover:bg-emerald-600 text-white text-sm rounded-lg transition-colors disabled:opacity-60"
                >
                  <CheckCircle size={14} /> 승인
                </button>
                <button
                  onClick={() => onOpenReject(m.uid)}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-red-500 hover:bg-red-600 text-white text-sm rounded-lg transition-colors"
                >
                  <XCircle size={14} /> 반려
                </button>
              </>
            )}
            {m.role === 'rejected' && (
              <button
                onClick={() => onApprove(m.uid)}
                disabled={submitting}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-500 hover:bg-emerald-600 text-white text-sm rounded-lg transition-colors disabled:opacity-60"
              >
                <CheckCircle size={14} /> 승인으로 변경
              </button>
            )}
            {m.role === 'member' && (
              <button
                onClick={() => onToggleAdmin(m)}
                disabled={submitting}
                className={`flex items-center gap-1.5 px-3 py-1.5 text-sm rounded-lg transition-colors disabled:opacity-60 ${
                  m.isNextGenerationAdmin
                    ? 'bg-slate-200 hover:bg-slate-300 text-slate-700'
                    : 'bg-slate-900 hover:bg-slate-800 text-white'
                }`}
              >
                <ShieldCheck size={14} />
                {m.isNextGenerationAdmin ? '관리자 해제' : '관리자 부여'}
              </button>
            )}
            <button
              onClick={() => onDelete(m.uid)}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-gray-200 hover:bg-gray-300 text-gray-700 text-sm rounded-lg transition-colors ml-auto"
            >
              <Trash2 size={14} /> 삭제
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function AdminMembersTab({
  search,
  onSearchChange,
  systemHealth,
  checkingHealth,
  onCheckHealth,
  notificationAudience,
  notificationAudienceCount,
  onSetAudienceAll,
  onToggleAudienceDepartment,
  notificationTitle,
  onNotificationTitleChange,
  notificationBody,
  onNotificationBodyChange,
  notificationTargetUrl,
  onNotificationTargetUrlChange,
  sendingNotification,
  onSendNotification,
  pendingMembers,
  approvedMembers,
  rejectedMembers,
  filteredMembers,
  members,
  virtualChildren,
  wordFruitGroups,
  expandedId,
  submitting,
  onTabChange,
  onToggleExpand,
  onApproveMember,
  onOpenReject,
  onToggleAdmin,
  onUpdateMemberRoles,
  onLinkParentChild,
  onCreateTeacherAssignedChild,
  onDeleteMember,
}: {
  search: string;
  onSearchChange: (value: string) => void;
  systemHealth: SystemHealth | null;
  checkingHealth: boolean;
  onCheckHealth: () => void;
  notificationAudience: NotificationAudience;
  notificationAudienceCount: number;
  onSetAudienceAll: (all: boolean) => void;
  onToggleAudienceDepartment: (dept: Department) => void;
  notificationTitle: string;
  onNotificationTitleChange: (value: string) => void;
  notificationBody: string;
  onNotificationBodyChange: (value: string) => void;
  notificationTargetUrl: string;
  onNotificationTargetUrlChange: (value: string) => void;
  sendingNotification: boolean;
  onSendNotification: () => void;
  pendingMembers: NextGenerationMember[];
  approvedMembers: NextGenerationMember[];
  rejectedMembers: NextGenerationMember[];
  filteredMembers: NextGenerationMember[];
  members: NextGenerationMember[];
  virtualChildren: VirtualChildProfile[];
  wordFruitGroups: WordFruitGroup[];
  expandedId: string | null;
  submitting: boolean;
  onTabChange: (tab: AdminTab) => void;
  onToggleExpand: (id: string | null) => void;
  onApproveMember: (uid: string) => void;
  onOpenReject: (uid: string) => void;
  onToggleAdmin: (m: NextGenerationMember) => void;
  onUpdateMemberRoles: (member: NextGenerationMember, departments: Department[], primaryDepartment: Department) => void;
  onLinkParentChild: (parent: NextGenerationMember, student: NextGenerationMember) => void;
  onCreateTeacherAssignedChild: (teacher: NextGenerationMember, child: { name: string; grade: string; groupId: string }) => void;
  onDeleteMember: (uid: string) => void;
}) {
  const memberRowProps = {
    members,
    virtualChildren,
    wordFruitGroups,
    expandedId,
    submitting,
    onToggleExpand,
    onApprove: onApproveMember,
    onOpenReject,
    onToggleAdmin,
    onUpdateRoles: onUpdateMemberRoles,
    onLinkParentChild,
    onCreateTeacherAssignedChild,
    onDelete: onDeleteMember,
  };

  return (
    <div>
      <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="pr-2">
            <p className="text-sm font-semibold text-amber-900">학생 성경 읽기 기록표</p>
            <p className="mt-1 text-xs leading-5 text-amber-800">
              학생별 성경 읽기 기록표를 열어 읽은 책을 바로 색칠하거나 해제할 수 있습니다.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onTabChange('bibleReading')}
            className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-amber-500 px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-amber-600"
          >
            <BookOpen size={14} />
            기록표 열기
          </button>
        </div>
      </div>

      <div className="flex items-center gap-2 mb-3">
        <div className="relative flex-1">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="이름, 이메일, 교회 검색"
            className="w-full pl-8 pr-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-amber-400"
          />
        </div>
      </div>

      {pendingMembers.length > 0 && (
        <div className="mb-4">
          <p className="text-xs font-semibold text-amber-600 uppercase tracking-wide mb-2 flex items-center gap-1">
            <Clock size={12} /> 승인 대기 ({pendingMembers.length})
          </p>
          {(search ? filteredMembers.filter((m) => m.role === 'pending') : pendingMembers).map((m) => (
            <MemberRow key={m.uid} m={m} {...memberRowProps} />
          ))}
        </div>
      )}

      <IncompleteSignups members={members} search={search} />

      {/* 알림 시스템 상태 */}
      <div className="mb-3 rounded-lg border border-gray-200 bg-gray-50 p-3">
        <div className="flex items-center justify-between">
          <p className="text-xs font-semibold text-gray-700 flex items-center gap-1.5">
            <ShieldCheck size={13} />
            알림 시스템 상태
          </p>
          <button
            type="button"
            onClick={onCheckHealth}
            disabled={checkingHealth}
            className="flex items-center gap-1 text-xs text-gray-500 hover:text-gray-700 disabled:opacity-50 transition-colors"
          >
            <RefreshCw size={11} className={checkingHealth ? 'animate-spin' : ''} />
            {checkingHealth ? '확인 중...' : '상태 확인'}
          </button>
        </div>
        {!systemHealth && !checkingHealth && (
          <p className="mt-2 text-xs text-gray-400">"상태 확인" 버튼을 눌러 Firebase 연결 상태를 확인하세요.</p>
        )}
        {systemHealth && (
          <div className="mt-2 space-y-1">
            <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
              <StatusRow ok={systemHealth.adminInitialized} label="Firebase Admin" />
              <StatusRow ok={systemHealth.messagingAvailable} label="FCM 메시징" />
              <StatusRow ok={systemHealth.firestoreReachable} label="Firestore" />
              <span className="text-gray-600">
                활성 토큰 <strong>{systemHealth.activeTokenCount}</strong>개 (최근 30일)
              </span>
            </div>
            {systemHealth.error && (
              <p className="text-xs text-red-600 flex items-center gap-1">
                <AlertTriangle size={11} /> {systemHealth.error}
              </p>
            )}
            {systemHealth.ok && (
              <p className="text-xs text-green-600 flex items-center gap-1">
                <CheckCircle2 size={11} /> 모든 시스템 정상
              </p>
            )}
          </div>
        )}
      </div>

      <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-4">
        <div className="mb-3 flex items-start gap-2">
          <Bell size={16} className="mt-0.5 text-amber-600" />
          <div>
            <p className="text-sm font-semibold text-amber-900">다음세대 푸시 알림 보내기</p>
            <p className="mt-1 text-xs leading-5 text-amber-800">
              여기서 보낸 알림은 다음세대 앱에서 알림을 허용한 사용자에게만 전달되고, 누르면 아래에서 정한 `/next` 경로로 이동합니다.
            </p>
          </div>
        </div>
        <div className="space-y-3">
          <div className="rounded-lg border border-amber-200 bg-white px-3 py-2.5 text-sm text-gray-800">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={notificationAudience === 'all'}
                  onChange={(e) => onSetAudienceAll(e.target.checked)}
                  className="h-4 w-4 rounded border-amber-300 text-amber-600 focus:ring-amber-400"
                />
                <span className="font-medium">전체 회원</span>
              </label>
              <span className="text-amber-300">|</span>
              {NOTIFICATION_DEPARTMENT_OPTIONS.map((dept) => {
                const checked =
                  notificationAudience !== 'all' && notificationAudience.includes(dept);
                return (
                  <label key={dept} className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={notificationAudience === 'all'}
                      onChange={() => onToggleAudienceDepartment(dept)}
                      className="h-4 w-4 rounded border-amber-300 text-amber-600 focus:ring-amber-400 disabled:opacity-40"
                    />
                    <span className={notificationAudience === 'all' ? 'text-gray-400' : ''}>{dept}</span>
                  </label>
                );
              })}
              <span className="ml-auto text-xs text-gray-600">
                현재 대상 {notificationAudienceCount}명
              </span>
            </div>
          </div>
          <input
            type="text"
            value={notificationTitle}
            onChange={(e) => onNotificationTitleChange(e.target.value)}
            placeholder="알림 제목"
            className="w-full rounded-lg border border-amber-200 bg-white px-3 py-2 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-amber-400"
          />
          <textarea
            value={notificationBody}
            onChange={(e) => onNotificationBodyChange(e.target.value)}
            rows={3}
            placeholder="알림 내용"
            className="w-full rounded-lg border border-amber-200 bg-white px-3 py-2 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-amber-400 resize-none"
          />
          <div className="grid gap-3 sm:grid-cols-[180px_minmax(0,1fr)]">
            <select
              value={
                NEXT_NOTIFICATION_TARGETS.some((entry) => entry.value === notificationTargetUrl)
                  ? notificationTargetUrl
                  : '__custom__'
              }
              onChange={(e) => {
                if (e.target.value !== '__custom__') {
                  onNotificationTargetUrlChange(e.target.value);
                }
              }}
              className="rounded-lg border border-amber-200 bg-white px-3 py-2 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-amber-400"
            >
              {NEXT_NOTIFICATION_TARGETS.map((entry) => (
                <option key={entry.value} value={entry.value}>
                  {entry.label}
                </option>
              ))}
              <option value="__custom__">직접 입력</option>
            </select>
            <input
              type="text"
              value={notificationTargetUrl}
              onChange={(e) => onNotificationTargetUrlChange(e.target.value)}
              placeholder="/next/elementary"
              className="w-full rounded-lg border border-amber-200 bg-white px-3 py-2 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-amber-400"
            />
          </div>
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-amber-700">예: `/next`, `/next/young-adults`, `/next/post/문서ID`</p>
            <button
              type="button"
              onClick={onSendNotification}
              disabled={sendingNotification}
              className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-amber-600 disabled:opacity-60"
            >
              <Bell size={14} />
              {sendingNotification ? '보내는 중...' : '다음세대 알림 보내기'}
            </button>
          </div>
        </div>
      </div>

      {approvedMembers.length > 0 && (
        <div className="mb-4">
          <p className="text-xs font-semibold text-emerald-600 uppercase tracking-wide mb-2 flex items-center gap-1">
            <CheckCircle size={12} /> 승인된 회원 ({approvedMembers.length})
          </p>
          {(search ? filteredMembers.filter((m) => m.role === 'member') : approvedMembers).map((m) => (
            <MemberRow key={m.uid} m={m} {...memberRowProps} />
          ))}
        </div>
      )}

      {rejectedMembers.length > 0 && (
        <div className="mb-4">
          <p className="text-xs font-semibold text-red-500 uppercase tracking-wide mb-2 flex items-center gap-1">
            <XCircle size={12} /> 반려된 신청 ({rejectedMembers.length})
          </p>
          {(search ? filteredMembers.filter((m) => m.role === 'rejected') : rejectedMembers).map((m) => (
            <MemberRow key={m.uid} m={m} {...memberRowProps} />
          ))}
        </div>
      )}

      {members.length === 0 && (
        <div className="text-center py-12 text-gray-400">
          <Users size={32} className="mx-auto mb-2 opacity-40" />
          <p className="text-sm">접수된 가입 신청이 없습니다.</p>
        </div>
      )}
    </div>
  );
}
