import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  ArrowRight, BookOpen, CalendarDays, ChevronDown, CircleHelp, ClipboardCheck,
  HeartHandshake, Library, MessageCircle, Sprout, Users, UserRound, X, type LucideIcon,
} from 'lucide-react';
import { useNextGenerationAuth } from '../../lib/nextGenerationAuth';
import { hasDepartment } from '../../lib/nextGenerationRoles';
import { canUseClassScreen } from './classScreen';

type Topic = {
  icon: LucideIcon;
  title: string;
  steps: string[];
  links?: [string, string][];
};

const school = '/next/school';
const youth = '/next/young-adults';

const signup: Topic = {
  icon: UserRound, title: '가입 신청과 승인 확인',
  steps: [
    '“로그인”에서 “Google로 계속하기”를 누르세요. 이메일로 처음 가입하실 때는 “가입 신청”을 선택하세요.',
    '이름과 소속 교회를 적고 해당하는 역할을 모두 고르세요. “추가 정보 입력”이 보이면 같은 계정으로 이어서 작성하세요.',
    '“가입 신청하기”를 누르고 “가입 신청이 완료되었습니다!”가 뜨는지 확인하세요. 승인은 일주일 이내에 진행됩니다.',
    '이메일로 가입한 분은 “로그인”에서 “비밀번호 찾기”를 이용하세요.',
  ],
};

const youthTopics: Topic[] = [
  {
    icon: BookOpen, title: '맥체인 성경 읽기',
    steps: ['“청년부”에서 “맥체인 성경 읽기”를 펼치세요.', '“맥체인 묵상 가이드”에서 요일을 누르면 그날의 본문과 묵상 내용을 확인할 수 있어요.'],
    links: [['이번 주 본문 보기', youth + '?highlight=today#young-reading']],
  },
  {
    icon: Library, title: '강의와 모임 자료',
    steps: ['“함께 읽는 말씀” 아래의 “강의와 모임 자료 보기”를 누르세요.', '원하는 자료 종류를 고르세요. 새 강의가 없는 주에도 맥체인 묵상 가이드를 볼 수 있어요.'],
    links: [['강의와 모임 자료 보기', youth + '#young-resources']],
  },
  {
    icon: MessageCircle, title: '신앙에 관한 질문 남기기',
    steps: ['“질문 있습니다”를 열고 궁금한 내용을 적으세요. 개인적인 질문은 “비공개 질문”을 선택하세요.'],
    links: [['질문 있습니다', youth + '?highlight=qa#young-reading']],
  },
];

function schoolTopics({ teacher, parent, student, pastor, guest }: {
  teacher: boolean; parent: boolean; student: boolean; pastor: boolean; guest: boolean;
}): Topic[] {
  const topics: Topic[] = [{
    icon: BookOpen, title: '이번 주 자료와 지난 공과',
    steps: [
      '“주일학교”에서 “이번 주 강의자료”의 날짜를 확인하세요. 이번 주 자료가 없으면 “최근 강의자료”에 지난 수업 날짜가 표시됩니다.',
      student ? '“수업원고”와 배정된 반의 공과를 확인하세요. 반이 보이지 않으면 선생님께 알려 주세요.' :
        '“수업원고”와 반 이름이 적힌 공과를 눌러 보세요. 담당 반이나 자녀의 반이 배정되면 해당 공과가 보입니다.',
      '2027년부터의 자료는 “전체 자료실”에서 종류와 주제를 고르세요. 2026년까지의 자료는 옆에 있는 “지난 자료실”에서 볼 수 있어요.',
    ],
    links: [['이번 주 자료 보기', school + '#school-week'], ['전체 자료실', school + '#school-library']],
  }];
  if (teacher) topics.push({
    icon: ClipboardCheck, title: '교사 수업 준비와 출석',
    steps: [
      '수업 한 주 전부터 “다음 주일 준비”에서 수업원고, 담당 반 공과와 공과 가이드, “예배를 잇는 가정”을 확인하세요. 검수를 마친 자료부터 보입니다.',
      '“전체 자료실”에서도 “공과 가이드”를 볼 수 있어요. 답안이 있으니 학부모나 학생에게 공유하지 마세요.',
      '“반 관리” 또는 “출석과 약속”을 열고 담당 반과 주일 날짜를 확인하세요. 씨앗반은 출석만 기록해요.',
      '세움반과 디딤반은 1·2반의 출석을 따로 기록합니다. 공과와 교사용 가이드는 같은 학년부에서 함께 씁니다.',
      '담당 반이 보이지 않거나 자료 수정이 필요하면 담당 교역자에게 알려 주세요.',
    ],
    links: [['공과 가이드', school + '?resource=class_guides#school-library'], ['반 관리', school + '/class']],
  });
  if (parent || guest || pastor) topics.push({
    icon: Users, title: '우리 아이 등록과 반 배정',
    steps: [
      '학부모로 승인받은 뒤 상단의 역할 이름이나 종 모양을 누르세요. “우리 아이”에서 “추가/수정”을 눌러 자녀를 등록할 수 있어요.',
      '중학생은 세움반, 고등학생은 디딤반에서 남학생은 1반, 여학생은 2반을 고르세요.',
      '자녀가 직접 가입한다면 “학생”을 고르고 부모님의 가입 이메일을 적어 주세요. 승인 후 연결과 반 배정을 확인하세요.',
    ],
    links: [['학부모 이용 안내', '/next/demo']],
  });
  if (teacher || parent || guest) topics.push({
    icon: Sprout, title: '씨앗반 구연동화',
    steps: [
      '승인된 학부모와 교사는 “주일학교”에서 “씨앗반”을 선택한 뒤 “유치부 구연동화”를 누르세요.',
      '공개된 이야기를 고르고 “그림과 대본 함께 보기”를 누르세요. TV로 그림만 보여 줄 때는 “그림만 상영하기”를 선택하세요.',
      '그림이 일부 열리지 않으면 자동 재시도를 기다리세요. 계속 멈추면 “남은 그림만 다시 불러오기”를 누르세요.',
    ],
    links: [['씨앗반 보기', school + '?class=seed#school-class-picker']],
  });
  topics.push({
    icon: HeartHandshake, title: student ? '이번 주 약속과 실천' : '가정예배와 문답 여정',
    steps: student ? ['“이번 주 약속과 실천”을 열고 예배드린 날과 약속을 확인하세요.'] : [
      '주일학교 첫 화면 그림 아래에서 “예배지 열기”를 누르세요. PDF를 저장하려면 “다운로드”, 이전 자료를 찾으려면 “지난 예배지”를 누르세요.',
      '이번 주 예배지가 올라오기 전에는 “최근 가정예배지”와 해당 날짜가 표시됩니다. 부모 칼럼 “예배를 잇는 가정”은 강의자료에 있어요.',
      '자녀가 연결된 학부모는 “예배드린 날 기록하기”에서 날짜를 표시해요. 자녀 연결 전에는 “이번 주 문답 여정”으로 보일 수 있어요.',
      '“가정 이야기”는 선택 사항입니다. 새 글과 사진은 작성자, 교사, 관리자만 볼 수 있습니다. 승인된 다음세대 회원과 나누려면 “다른 가정에도 공개”를 선택하세요.',
    ],
    links: [
      ...(!student && !guest ? [['가정예배지 보기', school + '#school-worship'] as [string, string]] : []),
      ['문답 여정 열기', school + '?highlight=journey#school-journey'],
    ],
  }, {
    icon: CalendarDays, title: '반별 장소와 주일 시간표',
    steps: ['“소개”에서 “우리 아이 반·장소”로 반을 찾고 “주일 시간표”에서 모임 시간을 확인하세요.'],
    links: [['우리 아이 반·장소', school + '/intro#school-classes'], ['주일 시간표', school + '/intro#school-schedule']],
  }, {
    icon: MessageCircle, title: '질문과 이용 문의',
    steps: ['수업에 관한 질문은 “질문하기”에 남겨 주세요. 개인적인 내용은 “비공개 질문”을 선택하세요.', '가입이나 반 배정 등 홈페이지 이용에 도움이 필요하면 “문의하기”를 누르세요. 휴대폰에서는 “문의”로 보입니다.'],
    links: [['질문하기', school + '?highlight=qa#school-qa'], ['문의하기', '/next/contact']],
  });
  if (pastor) topics.push({
    icon: Users, title: '교사와 학생 반 편성',
    steps: [
      '“관리” → “반 편성”에서 반별 담임과 학생, 연결된 보호자를 확인하세요. “미연결만”을 누르면 승인된 보호자가 연결되지 않은 학생만 보여요.',
      '“배정 관리” → “미배정”을 누르면 아직 반이 없는 교사와 학생이 보여요.',
      '“교사 담당 반”에서 맡을 반을 모두 누르세요. 선택한 반을 다시 누르면 담당에서 해제됩니다.',
      '“자녀 등록 정보와 부모 연결”에서 가입 전 아이의 보호자를 여러 명 선택하고 “저장”을 누를 수 있습니다.',
      '아이가 가입하면 먼저 학생으로 승인하세요. 기존 명단에서 “학생 계정 연결”을 눌러 이름·이메일·반·보호자와 출석 건수를 확인한 뒤 “기록 이어받기”를 누르세요.',
      '“학생 반 배정”에서 이름 옆의 반을 고르세요. 선택하면 바로 저장됩니다. 명단에 없다면 “회원 관리”에서 승인과 역할을 확인하세요.',
    ],
  }, {
    icon: Users, title: '가입 미완료와 승인 대기',
    steps: ['“관리”에서 “회원 관리”를 열고 “가입 미완료”의 “새로고침”을 누르세요.', '가입을 마치지 못한 분께 같은 계정으로 “추가 정보 입력”을 마치도록 안내하세요. 신청서가 접수되면 “승인 대기”에서 검토할 수 있어요.'],
  });
  return topics;
}

export default function SchoolGuide({ onClose }: { onClose: () => void }) {
  const { pathname } = useLocation();
  const { user, member, isMember, isPastor, isPending, needsSignUp } = useNextGenerationAuth();
  const [young, setYoung] = useState(pathname.startsWith(youth));
  const [open, setOpen] = useState<number | null>(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const teacher = canUseClassScreen({ isPastor, isMember, isTeacher: hasDepartment(member, '교사') });
  const guest = !isMember && !isPastor;
  const topics = young ? [...youthTopics] : schoolTopics({
    guest, teacher, parent: isMember && hasDepartment(member, '학부모'),
    student: isMember && hasDepartment(member, '학생'), pastor: isPastor,
  });
  if (guest) topics.unshift(signup);
  else topics.push(signup);

  useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    return () => modal.close();
  }, []);

  return (
    <dialog ref={dialog} aria-labelledby="school-guide-title" onCancel={onClose}
      className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-1.5rem)] max-w-xl overflow-hidden rounded-3xl bg-white p-0 text-left text-emerald-950 shadow-2xl backdrop:bg-slate-950/40">
      <div className="flex max-h-[90dvh] flex-col">
        <header className="shrink-0 bg-emerald-50 px-5 pb-3 pt-4">
          <div className="flex items-center justify-between gap-3">
            <h2 id="school-guide-title" className="flex items-center gap-2 text-xl font-black">
              <CircleHelp className="text-emerald-700" size={23} aria-hidden /> 이용 안내
            </h2>
            <button type="button" className="grid size-11 place-items-center rounded-full bg-white hover:bg-emerald-100" aria-label="이용 안내 닫기" onClick={onClose}><X size={20} /></button>
          </div>
          <div role="group" aria-label="부서 선택" className="mt-3 grid grid-cols-2 gap-1 rounded-2xl bg-white p-1">
            {['주일학교', '청년부'].map((label, i) => (
              <button key={label} type="button" aria-pressed={young === !!i} onClick={() => {
                setYoung(!!i); setOpen(0); body.current?.scrollTo(0, 0);
              }} className="min-h-11 rounded-xl text-sm font-bold text-emerald-800 aria-pressed:bg-emerald-800 aria-pressed:text-white">{label}</button>
            ))}
          </div>
        </header>
        <div ref={body} className="min-h-0 overflow-y-auto overscroll-contain px-5 pb-4">
          {isPending && <p className="mt-3 rounded-xl bg-amber-50 p-3 text-sm">가입 신청을 받았습니다. 승인 전에는 공개 자료만 볼 수 있어요.</p>}
          {topics.map(({ title, icon: Icon, steps, links }, index) => (
            <section key={title} className="border-b border-emerald-900/10 last:border-b-0">
              <h3>
                <button type="button" aria-expanded={index === open} aria-controls={'guide-' + index}
                  onClick={event => {
                    const button = event.currentTarget;
                    setOpen(index === open ? null : index);
                    if (index !== open) requestAnimationFrame(() => button.scrollIntoView({ block: 'nearest' }));
                  }}
                  className="flex min-h-14 w-full items-center gap-3 py-3 text-left text-[15px] font-bold aria-expanded:text-emerald-700">
                  <Icon className="shrink-0 text-emerald-700" size={19} aria-hidden />
                  {title}<ChevronDown size={17} className={'ml-auto shrink-0 ' + (index === open ? 'rotate-180' : '')} aria-hidden />
                </button>
              </h3>
              <div hidden={open !== index} id={'guide-' + index} className="pb-4">
                <ol className="space-y-2.5 text-sm leading-6 text-slate-700">
                  {steps.map((text, n) => (
                    <li className="flex gap-2.5 break-keep" key={text}>
                      <span aria-hidden className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-amber-100 text-xs font-bold text-amber-950">{n+1}</span>
                      <span>{text}</span>
                    </li>
                  ))}
                </ol>
                <div className="mt-3 flex flex-wrap gap-2">
                  {links?.map(([label, to]) => <Link key={to} to={to} onClick={onClose}
                    className="inline-flex min-h-11 items-center gap-1 rounded-xl bg-emerald-50 px-3 text-sm font-bold text-emerald-800 hover:bg-emerald-100">
                    {label}<ArrowRight size={15} aria-hidden />
                  </Link>)}
                  {title === signup.title && (!user || needsSignUp) && (
                    <button type="button" className="min-h-11 rounded-xl bg-emerald-800 px-4 text-sm font-bold text-white" onClick={() => {
                      onClose();
                      window.dispatchEvent(new Event('next-generation-open-login'));
                    }}>{user ? '추가 정보 입력' : '로그인'}</button>
                  )}
                </div>
              </div>
            </section>
          ))}
        </div>
      </div>
    </dialog>
  );
}
