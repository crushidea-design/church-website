// Post detail page extracted from NextGeneration.tsx.
import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { collection, doc, getDoc, getDocs, orderBy, query, where } from 'firebase/firestore';
import { ArrowLeft, Download, Edit3, ExternalLink, FileText, Loader2 } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import { useAuth } from '../../lib/auth';
import {
  STUDENT_ACCESSIBLE_TAB_SLUGS,
  useNextGenerationAuth,
} from '../../lib/nextGenerationAuth';
import { hasDepartment } from '../../lib/nextGenerationRoles';
import { withClassGuideTabs } from '../sunday-school/admin/preparationCatalog';
import { useNextGenerationCms } from '../../lib/nextGenerationCms';
import {
  NEXT_GENERATION_PATH,
  formatShortDate,
  getNextGenerationPostBackPath,
  getPostYouTubeVideoId,
  getResourceLabel,
} from '../../lib/nextGenerationResources';
import {
  getDepartmentTopics,
  getNextGenerationTopicLabel,
  inferNextGenerationTopicId,
  supportsNextGenerationTopic,
} from '../../lib/nextGenerationTopics';
import {
  formatFileSize,
  getMaterialAttachmentLabel,
  getPostAttachments,
  getInlinePreviewAttachments,
} from '../../lib/attachments';
import { formatDate } from '../../lib/utils';
import { useSundaySchool2027Flag } from '../sunday-school/flags';
import '../sunday-school/schoolTheme.css';
import { WEEKLY_TAB_NAMES } from '../sunday-school/home/weeklyMaterials';
import { canReadGuide, isGuidePost } from '../../lib/schoolGuideAccess';
import { lessonDate } from '../sunday-school/releaseDay';
import { schoolStudentTabIds } from '../sunday-school/home/libraryTabs';
import {
  DepartmentCardItem,
  NextGenerationPost,
  ResourceTabItem,
  allResourceTabs,
  elementaryImage,
  elementaryResourceTabs,
  iconMap,
  isElementaryWeeklyResource,
  sectionTabs,
  youngAdultResourceTabs,
} from './sharedConstants';

const PdfCanvasViewer = React.lazy(() => import('../../components/PdfCanvasViewer'));

const NEXT_GENERATION_CATEGORY = 'next_generation';

export default function NextGenerationPostDetail({ id }: { id: string }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { role, loading: authLoading } = useAuth();
  const { hasAccess: ngAccess, user: ngUser, member, isPending, isRejected, isPastor, isMember, loading: memberLoading } = useNextGenerationAuth();
  const schoolFlag = useSundaySchool2027Flag();
  const isRestricted = hasDepartment(member, '학생') && !(isPastor && schoolFlag.enabled);
  const assignedClass = isMember ? member?.groupId : undefined;
  const { tabs: cmsTabs, departments: cmsDepartments, topics: cmsTopics } = useNextGenerationCms();
  const [post, setPost] = useState<NextGenerationPost | null>(null);
  const [loading, setLoading] = useState(true);
  const [contentLoading, setContentLoading] = useState(false);
  const [filesLoading, setFilesLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [accessNotice, setAccessNotice] = useState<string | null>(null);
  const isAdmin = role === 'admin';
  const downloadBlockedNotice = (ngUser && (isPending || isRejected))
    ? '\uB2E4\uC6B4\uB85C\uB4DC\uB294 \uC815\uD68C\uC6D0\uB9CC \uAC00\uB2A5\uD569\uB2C8\uB2E4. \uBAA9\uC0AC\uB2D8\uAED8 \uBB38\uC758\uB97C \uB0A8\uACA8\uC8FC\uC138\uC694.'
    : '\uB85C\uADF8\uC778\uD558\uC2DC\uBA74 \uB2E4\uC6B4\uB85C\uB4DC \uAE30\uB2A5\uC744 \uC774\uC6A9\uD558\uC2E4 \uC218 \uC788\uC2B5\uB2C8\uB2E4.';

  useEffect(() => {
    if (authLoading || memberLoading || schoolFlag.loading) return;
    let cancelled = false;
    const abort = new AbortController();
    const localUrls: string[] = [];
    const fetchPost = async () => {
      setLoading(true);
      setPost(null);
      setDetailError(null);
      setContentLoading(false);
      setFilesLoading(false);

      try {
        const postRef = doc(db, 'posts', id);
        const snapshot = await getDoc(postRef);
        if (cancelled) return;

        if (!snapshot.exists()) {
          navigate(`${NEXT_GENERATION_PATH}/elementary`, { replace: true });
          return;
        }

        const data = { id: snapshot.id, ...snapshot.data() } as NextGenerationPost;
        if (data.category !== NEXT_GENERATION_CATEGORY || (data.isPublished !== true && !isAdmin)) {
          navigate(`${NEXT_GENERATION_PATH}/elementary`, { replace: true });
          return;
        }

        if (isRestricted && !isAdmin) {
          const postTabSlug = data.nextGenerationTabSlug || data.subCategory || '';
          // After the 2027 switch, students may also open the class workbooks and the common script.
          const studentTabs: readonly string[] = schoolFlag.enabled ? schoolStudentTabIds(assignedClass) : STUDENT_ACCESSIBLE_TAB_SLUGS;
          if (!studentTabs.includes(postTabSlug)) {
            navigate(
              schoolFlag.enabled
                ? `${NEXT_GENERATION_PATH}/school`
                : `${NEXT_GENERATION_PATH}/elementary?resource=elementary_workbook`,
              { replace: true },
            );
            return;
          }
        }

        if (!canReadGuide(data, member, isAdmin || isPastor)) {
          setDetailError('담당 교사만 열 수 있는 자료입니다.');
          return;
        }

        setPost(data);
        setLoading(false);
        setContentLoading(!!data.isLongContent);
        setFilesLoading(true);

        // The article is visible now; remaining reads run independently.
        const loadContent = async () => {
          if (!data.isLongContent) return;
          try {
            const chunksSnap = await getDocs(query(
              collection(db, 'post_contents'),
              where('postId', '==', id),
              orderBy('index', 'asc'),
            ));
            if (cancelled) return;
            if (chunksSnap.empty) throw new Error('Missing content');
            const content = chunksSnap.docs.map((chunkDoc) => chunkDoc.data().content).join('');
            setPost((current) => current ? { ...current, content } : current);
          } catch {
            if (!cancelled) setDetailError('본문 전체를 불러오지 못했습니다. 새로고침해 주세요.');
          } finally {
            if (!cancelled) setContentLoading(false);
          }
        };
        const loadFiles = async () => {
          try {
            const fileSnap = await getDoc(doc(db, 'next_generation_post_files', id));
            if (cancelled || !fileSnap.exists()) return;
            const fileData = fileSnap.data();
            if (isGuidePost(data)) {
              if (!ngUser) throw Error('Login required');
              const token = await ngUser.getIdToken();
              const attachments = [];
              for (const [index, file] of getPostAttachments(fileData).entries()) {
                const query = new URLSearchParams({ post: id, index: String(index) });
                const res = await fetch('/api/school/guide-file?' + query, {
                  headers: { Authorization: 'Bearer ' + token }, cache: 'no-store', signal: abort.signal,
                });
                if (!res.ok) throw Error('Guide unavailable');
                const blob = await res.blob();
                if (cancelled) return;
                const url = URL.createObjectURL(blob);
                localUrls.push(url);
                attachments.push({ ...file, url });
              }
              if (!cancelled) setPost(current => current ? { ...current, attachments } : current);
              return;
            }
            const files: Partial<NextGenerationPost> = {};
            for (const key of ['pdfUrl', 'pdfName', 'pdfBase64', 'attachments'] as const) {
              if (fileData[key]) files[key] = fileData[key];
            }
            setPost((current) => current ? { ...current, ...files } : current);
          } catch {
            if (!cancelled) setDetailError((current) => current || '첨부 자료를 불러오지 못했습니다. 새로고침해 주세요.');
          } finally {
            if (!cancelled) setFilesLoading(false);
          }
        };
        await Promise.all([loadContent(), loadFiles()]);
      } catch (err: any) {
        if (cancelled) return;
        if (err?.code === 'permission-denied') {
          setDetailError('이 계정에서 열 수 없는 자료입니다. 로그인과 담당 반을 확인해 주세요.');
          return;
        }
        setDetailError('자료를 불러오지 못했습니다. 새로고침해 주세요.');
        console.error('Error fetching next generation post:', err);
        try {
          handleFirestoreError(err, OperationType.GET, `posts/${id}`);
        } catch (e) {}
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void fetchPost();
    return () => {
      cancelled = true;
      abort.abort();
      localUrls.forEach(url => URL.revokeObjectURL(url));
    };
  }, [id, ngUser, navigate, isRestricted, assignedClass, isAdmin, isPastor, isMember, member, authLoading, memberLoading, schoolFlag.loading, schoolFlag.enabled]);

  if (loading || authLoading || memberLoading || schoolFlag.loading || (post && post.id !== id)) {
    return (
      <div className="flex min-h-[70vh] items-center justify-center bg-sky-50">
        <Loader2 className="h-10 w-10 animate-spin text-emerald-700" />
      </div>
    );
  }

  if (post && !canReadGuide(post, member, isAdmin || isPastor)) return <p role="alert">담당 교사만 열 수 있는 자료입니다.</p>;
  if (!post || (post.isPublished !== true && !isAdmin)) return <p role="alert" className="p-8 text-center">{detailError}</p>;

  const mergedTabs: ResourceTabItem[] = withClassGuideTabs(cmsTabs.length > 0 ? cmsTabs : (allResourceTabs as any)).map((tab: any) => ({
    id: tab.slug || tab.id,
    slug: tab.slug || tab.id,
    name: tab.name,
    description: tab.description || '',
    icon: iconMap[tab.iconName] || tab.icon || FileText,
    departmentSlug: tab.departmentSlug || (youngAdultResourceTabs.some((item) => item.id === (tab.id || tab.slug)) ? 'young-adults' : 'elementary'),
    isGuestOpen: tab.isGuestOpen,
    isWeeklyGroup: tab.isWeeklyGroup || (tab.id === 'elementary_weekly'),
    useWeekKey: tab.useWeekKey || isElementaryWeeklyResource(tab.id || tab.slug),
    useTopic: tab.useTopic || supportsNextGenerationTopic(tab.id || tab.slug),
  }));
  const mergedDepartments: DepartmentCardItem[] = (cmsDepartments.length > 0 ? cmsDepartments : (sectionTabs as any)).map((department: any) => ({
    id: department.slug || department.id,
    slug: department.slug || department.id,
    name: department.name,
    path: `${NEXT_GENERATION_PATH}/${department.slug || department.id}`,
    image: department.image || elementaryImage,
    copy: department.description || department.copy || '',
    icon: iconMap.Sparkles,
  }));
  const postTabSlug = post.nextGenerationTabSlug || post.subCategory;
  const postDepartmentSlug =
    post.nextGenerationDepartmentSlug ||
    mergedTabs.find((tab) => tab.id === postTabSlug)?.departmentSlug;
  const postTopics = getDepartmentTopics(cmsTopics, postDepartmentSlug);
  const inferredTopicId = inferNextGenerationTopicId(post, postTopics);
  const backPath = getNextGenerationPostBackPath(
    postTabSlug,
    mergedTabs,
    mergedDepartments,
    mergedTabs[0]?.id || elementaryResourceTabs[0].id,
    {
      sourcePath: (location.state as { nextGenerationBackPath?: string } | null)?.nextGenerationBackPath,
      topicId: inferredTopicId,
      includeTopic: supportsNextGenerationTopic(postTabSlug),
    }
  );
  const fromSchool = backPath.split('?')[0] === NEXT_GENERATION_PATH + '/school';
  const schoolMode = postDepartmentSlug === 'elementary' && (schoolFlag.enabled || (isPastor && fromSchool));
  const attachments = getPostAttachments(post).filter(file => !isGuidePost(post) || file.url.startsWith('blob:'));
  const inlinePreviewAttachments = getInlinePreviewAttachments(attachments);
  const youtubeVideoId = getPostYouTubeVideoId(post);

  return (
    <main className={schoolMode ? 'school-theme pb-8 pt-2 text-emerald-950 sm:pt-8' : 'bg-sky-50 py-10'}>
      <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 sm:mb-6">
          <button
            onClick={() => navigate(backPath)}
            className="inline-flex min-h-11 items-center rounded-lg py-2 pr-2 text-sm font-bold text-emerald-800 transition hover:bg-emerald-50 sm:px-4"
          >
            <ArrowLeft size={16} className="mr-2" />
            자료 목록으로
          </button>

          {(isAdmin || (!isGuidePost(post) && isPastor && member?.role === 'member')) && (
            <Link
              to={`${NEXT_GENERATION_PATH}/edit/${post.id}`}
              className="inline-flex min-h-11 items-center rounded-lg px-3 py-2 text-sm font-bold text-emerald-800 transition hover:bg-emerald-100"
            >
              <Edit3 size={16} className="mr-2" />
              수정하기
            </Link>
          )}
        </div>

        <article className="bg-white pt-3 sm:rounded-lg sm:border sm:border-white sm:p-8 sm:shadow-sm lg:p-10">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 sm:mb-6">
            <div className="flex flex-wrap gap-2">
                <span className="inline-flex w-fit rounded-lg bg-amber-100 px-3 py-2 text-sm font-black text-emerald-950">
                  {(schoolMode && postTabSlug && WEEKLY_TAB_NAMES[postTabSlug]) || getResourceLabel(postTabSlug, mergedTabs)}
                </span>
              {supportsNextGenerationTopic(postTabSlug) && (
                <span className="inline-flex w-fit rounded-lg bg-sky-50 px-3 py-2 text-sm font-black text-emerald-950">
                  {getNextGenerationTopicLabel(inferredTopicId, postTopics)}
                </span>
              )}
            </div>
            <span className="text-sm font-bold text-slate-500">{(schoolMode && lessonDate(post.nextGenerationWeekKey)) || formatDate(post.createdAt, 'yyyy.MM.dd HH:mm')}</span>
          </div>

          <h1 className="text-2xl font-black leading-snug tracking-normal text-emerald-950 sm:text-4xl sm:leading-tight">
            {post.title}
          </h1>
          <p className="mt-3 text-sm font-bold text-slate-500">{post.authorName}</p>

          <>
          {youtubeVideoId && (
            <div className="mt-8 overflow-hidden rounded-lg border border-sky-100">
              <div className="relative aspect-video">
                <iframe
                  src={`https://www.youtube.com/embed/${youtubeVideoId}`}
                  title={post.title}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  allowFullScreen
                  className="absolute inset-0 h-full w-full"
                />
              </div>
              <div className="flex justify-end bg-white px-4 py-3">
                <a
                  href={`https://www.youtube.com/watch?v=${youtubeVideoId}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center text-sm font-bold text-emerald-800 transition hover:text-emerald-950"
                >
                  <ExternalLink className="mr-1.5 h-4 w-4" />
                  YouTube 앱에서 보기
                </a>
              </div>
            </div>
          )}

          <div className="mt-8 whitespace-pre-wrap text-base leading-8 text-slate-800">
            {post.content}
          </div>

          {contentLoading && <p role="status" className="mt-4 text-sm text-slate-500">본문 전체를 불러오는 중입니다.</p>}
          {filesLoading && <p role="status" className="mt-4 text-sm text-slate-500">첨부 자료를 불러오는 중입니다.</p>}
          {detailError && <p role="alert" className="mt-4 text-sm text-amber-800">{detailError}</p>}

          {attachments.length > 0 && (
            <div className="mt-10 border-t border-sky-100 pt-8">
              <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <h2 className="flex items-center text-xl font-black text-emerald-950">
                  <FileText className="mr-2 text-coral-700" />
                  첨부된 자료
                </h2>
              </div>

              {accessNotice && (
                <div className="mb-5 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm font-bold text-amber-800">
                  {accessNotice}
                </div>
              )}

              <div className="space-y-4">
                {attachments.map((attachment, index) => (
                  <div key={`${attachment.url}-${index}`} className="rounded-lg border border-sky-100 bg-white p-4">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <span className="mb-2 inline-flex rounded-lg bg-sky-50 px-2 py-1 text-xs font-black text-emerald-950">
                          {getMaterialAttachmentLabel(attachment)}
                        </span>
                        <p className="break-all text-sm font-bold text-emerald-950">{attachment.name}</p>
                        {attachment.size && (
                          <p className="mt-1 text-xs font-bold text-slate-500">{formatFileSize(attachment.size)}</p>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {ngAccess ? (
                          <>
                            <a
                              href={attachment.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex min-h-11 items-center justify-center rounded-lg bg-sky-50 px-3 py-2 text-sm max-sm:flex-1 font-bold text-emerald-950 transition hover:bg-sky-100"
                            >
                              새 창에서 열기
                            </a>
                            <a
                              href={attachment.url}
                              download={attachment.name}
                              className="inline-flex min-h-11 items-center justify-center rounded-lg bg-emerald-700 px-3 py-2 text-sm max-sm:flex-1 font-bold text-white transition hover:bg-emerald-800"
                            >
                              <Download size={14} className="mr-1" />
                              다운로드
                            </a>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              setAccessNotice(downloadBlockedNotice)
                            }
                            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-gray-100 px-3 py-2 text-sm font-bold text-gray-500 transition hover:bg-gray-200"
                            title={'\uB85C\uADF8\uC778 \uD6C4 \uB2E4\uC6B4\uB85C\uB4DC\uD560 \uC218 \uC788\uC2B5\uB2C8\uB2E4'}
                          >
                            <Download size={14} className="mr-1" />
                            {'\uB2E4\uC6B4\uB85C\uB4DC'}
                          </button>
                        )}
                      </div>
                    </div>

                    {inlinePreviewAttachments.some((preview) => preview.url === attachment.url) && (
                      attachment.type === 'pdf' ? (
                        <div className="mt-4 overflow-hidden rounded-lg border border-sky-100 bg-white">
                          <React.Suspense fallback={<p role="status" className="p-4 text-sm text-slate-500">PDF 미리보기를 준비하는 중입니다.</p>}>
                            <PdfCanvasViewer
                              url={attachment.url}
                              onDownload={
                                ngAccess
                                  ? () => window.open(attachment.url, '_blank', 'noopener,noreferrer')
                                  : () =>
                                      setAccessNotice(downloadBlockedNotice)
                              }
                            />
                          </React.Suspense>
                        </div>
                      ) : (
                        <figure className="mt-4 overflow-hidden rounded-lg border border-sky-100 bg-slate-50">
                          <img
                            src={attachment.url}
                            alt={attachment.name}
                            className="max-h-[80vh] w-full object-contain"
                            loading="lazy"
                          />
                          <figcaption className="border-t border-sky-100 bg-white px-3 py-2 text-xs font-bold text-slate-500">
                            {attachment.name}
                          </figcaption>
                        </figure>
                      )
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
          </>
        </article>
      </div>
    </main>
  );
}
