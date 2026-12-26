import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { doc, getDoc, updateDoc, serverTimestamp, collection, query, orderBy, getDocs, deleteField, setDoc, deleteDoc, where } from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { db, storage, handleFirestoreError, OperationType } from '../lib/firebase';
import { useNextGenerationAuth } from '../lib/nextGenerationAuth';
import { useAuth } from '../lib/auth';
import { useStore } from '../store/useStore';
import { ArrowLeft, Loader2, FileText, X, Plus } from 'lucide-react';
import { generateSortOrder } from '../lib/sortUtils';
import { prepareMccheyneManualChange } from '../lib/mccheyneManualChange';
import { getDepartmentTopics, NEXT_GENERATION_UNASSIGNED_TOPIC_ID } from '../lib/nextGenerationTopics';
import { materialFields, materialWeekError, type MaterialSource } from '../features/next-generation/materialEdit';
import { MaterialEditError, saveMaterialEdit } from '../features/next-generation/saveMaterialEdit';
import { getAdminDepartmentTopics, uploadTopicOptions } from '../features/sunday-school/admin/uploadHelpers';
import { schoolDay } from '../features/sunday-school/home/useSchoolDay';
import { normalizeHymnUrl } from '../../firebase-functions/src/hymn-url';
import { useNextGenerationTopicCatalog } from '../lib/nextGenerationCms';
import {
  formatFileSize,
  getFirstPdfAttachment,
  getMaterialAttachmentLabel,
  getPostAttachments,
  MATERIAL_FILE_ACCEPT,
  MaterialAttachment,
  uploadMaterialFiles,
  validateMaterialFiles,
} from '../lib/attachments';

interface SermonCategory {
  id: string;
  name: string;
}

interface ResearchCategory {
  id: string;
  name: string;
}

const getLocalDateKey = (date = new Date()) => {
  const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return localDate.toISOString().split('T')[0];
};

const getDateFromFirestoreValue = (value: any) => {
  if (!value) return null;
  if (typeof value.toDate === 'function') return value.toDate();
  if (value instanceof Date) return value;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const getYouTubeVideoId = (url: string): string | null => {
  const match = url.match(/(?:youtube\.com\/(?:watch\?(?:[^#]*&)?v=|shorts\/|live\/|embed\/)|youtu\.be\/)([^&\n?#]+)/);
  return match ? match[1] : null;
};

interface EditPostProps {
  postId?: string;
  nextGenerationMode?: boolean;
}

export default function EditPost({ postId, nextGenerationMode = false }: EditPostProps = {}) {
  const { id: routeId } = useParams();
  const id = postId || routeId;
  const navigate = useNavigate();
  const { user, role, loading: authLoading } = useAuth();
  const { member, isPastor, loading: schoolAuthLoading } = useNextGenerationAuth();
  const canEditSchool = role === 'admin' || (isPastor && member?.role === 'member');
  
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [type, setType] = useState('');
  const [wasTodayWord, setWasTodayWord] = useState(false);
  const isNextGeneration = type === 'next_generation';
  const [dateKey, setDateKey] = useState('');
  const [subCategory, setSubCategory] = useState('general');
  const [material, setMaterial] = useState<{ id: string; source: MaterialSource; oldChunkIds: string[] } | null>(null);
  const [filesChanged, setFilesChanged] = useState(false);
  const [chosenTopic, setChosenTopic] = useState<string | null>(null);
  const [loadProblem, setLoadProblem] = useState('');
  const [nextGenerationWeekKey, setNextGenerationWeekKey] = useState('');
  const [sermonCategoryId, setSermonCategoryId] = useState('');
  const [sermonCategories, setSermonCategories] = useState<SermonCategory[]>([]);
  const [researchCategoryId, setResearchCategoryId] = useState('');
  const [researchCategories, setResearchCategories] = useState<ResearchCategory[]>([]);
  const [existingPdfUrl, setExistingPdfUrl] = useState('');
  const [existingPdfName, setExistingPdfName] = useState('');
  const [existingPdfBase64, setExistingPdfBase64] = useState('');
  const [existingPdfChunkCount, setExistingPdfChunkCount] = useState(0);
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [existingAttachments, setExistingAttachments] = useState<MaterialAttachment[]>([]);
  const [materialFiles, setMaterialFiles] = useState<File[]>([]);
  const [removeExistingPdf, setRemoveExistingPdf] = useState(false);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const errorRef = React.useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (isNextGeneration && error) errorRef.current?.focus();
  }, [error, isNextGeneration]);

  const { topics: cmsTopics, tabs: cmsTabs } = useNextGenerationTopicCatalog();
  const fields = materialFields(material?.source ?? {}, cmsTabs);
  const nextGenerationTopicId = chosenTopic ?? material?.source.nextGenerationTopicId ?? '';
  const departmentTopics = useMemo(() => {
    const topics = role === 'admin' && fields.school
      ? getAdminDepartmentTopics(cmsTopics, fields.department)
      : getDepartmentTopics(cmsTopics, fields.department);
    return uploadTopicOptions(topics, fields.department, nextGenerationWeekKey);
  }, [role, cmsTopics, fields.school, fields.department, nextGenerationWeekKey]);
  const familyGuide = fields.family && nextGenerationWeekKey >= '2027-01-03';
  const weekError = material && materialWeekError(fields, material.source, nextGenerationWeekKey, schoolDay().today);
  const validVideo = familyGuide ? normalizeHymnUrl(youtubeUrl) : getYouTubeVideoId(youtubeUrl);

  useEffect(() => {
    let cancelled = false;
    const fetchPost = async () => {
      if (!id) return;
      setLoading(true);
      setLoadProblem('');
      try {
        const docRef = doc(db, 'posts', id);
        const docSnap = await getDoc(docRef);

        if (cancelled) return;
        if (docSnap.exists()) {
          const data = docSnap.data();
          const next = data.category === 'next_generation';
          if (next && (authLoading || schoolAuthLoading || !canEditSchool)) {
            setLoadProblem('공식 자료는 관리자와 관리 교역자만 수정할 수 있습니다.');
            return;
          }
          if (nextGenerationMode && !next) {
            setLoadProblem('다음세대 자료가 아닙니다. 원래 게시판에서 수정해 주세요.');
            return;
          }
          let fullContent = data.content ?? '';
          let oldChunkIds: string[] = [];

          // Handle long content reassembly for editing
          if (data.isLongContent) {
            console.info('Long content detected in edit. Fetching chunks...');
            try {
              const chunksQuery = query(
                collection(db, 'post_contents'),
                where('postId', '==', id),
                orderBy('index', 'asc')
              );
              const chunksSnap = await getDocs(chunksQuery);
              if (cancelled) return;
              if (next && (chunksSnap.empty || chunksSnap.docs.some((part, index) => part.data().index !== index))) {
                setLoadProblem('본문을 모두 불러오지 못했습니다. 새로고침 후 다시 시도해 주세요.');
                return;
              }
              oldChunkIds = chunksSnap.docs.map(chunk => chunk.id);
              if (!chunksSnap.empty) {
                fullContent = chunksSnap.docs.map(doc => doc.data().content).join('');
                if (next && data.fullContentLength != null && fullContent.length !== data.fullContentLength) {
                  setLoadProblem('원문과 불러온 본문 길이가 다릅니다. 원문을 확인해 주세요.');
                  return;
                }
              }
            } catch (e) {
              if (cancelled) return;
              if (next) {
                setLoadProblem('긴 본문을 불러오지 못했습니다. 새로고침 후 다시 시도해 주세요.');
                return;
              }
              console.error('Error reassembling long content for editing:', e);
            }
          }

          setTitle(data.title);
          setContent(fullContent);
          setYoutubeUrl(data.youtubeUrl || data.videoUrl || '');
          setType(data.category);
          setWasTodayWord(data.category === 'today_word');
          setDateKey(data.dateKey || getLocalDateKey(getDateFromFirestoreValue(data.createdAt) || new Date()));
          setSubCategory(data.subCategory || 'general');
          setMaterial(next ? { id, source: data, oldChunkIds } : null);
          setChosenTopic(null);
          setMaterialFiles([]);
          setFilesChanged(next && !!(data.pdfUrl || data.pdfBase64 || data.attachments?.length));
          setNextGenerationWeekKey(data.nextGenerationWeekKey || '');
          setSermonCategoryId(data.sermonCategoryId || '');
          setResearchCategoryId(data.researchCategoryId || '');
          // File metadata follows the post's visibility. Older posts may still
          // have inline attachments instead of a separate file document.
          let effectiveData: any = data;
          if (data.category === 'next_generation') {
            try {
              const fileSnap = await getDoc(doc(db, 'next_generation_post_files', id));
              if (cancelled) return;
              if (fileSnap.exists()) {
                const fileData = fileSnap.data();
                effectiveData = { ...data, ...fileData };
              }
            } catch {
              if (!cancelled) setLoadProblem('첨부 정보를 읽을 수 없습니다. 새로고침 후 다시 시도해 주세요.');
              return;
            }
          }
          setExistingPdfUrl(effectiveData.pdfUrl || '');
          setExistingPdfName(effectiveData.pdfName || '');
          setExistingPdfBase64(effectiveData.pdfBase64 || '');
          setExistingPdfChunkCount(effectiveData.pdfChunkCount || 0);
          const attachments = getPostAttachments(effectiveData);
          if (next && (data.attachmentCount > attachments.length ||
            (effectiveData.pdfBase64 && !attachments.length))) {
            setLoadProblem('첨부 목록을 모두 불러오지 못했습니다. 파일을 확인해 주세요.');
            return;
          }
          setExistingAttachments(attachments);
          
          // Check permission: only author or admin can edit
          if (!authLoading && user) {
            if (!next && user.uid !== data.authorId && role !== 'admin') {
              alert('수정 권한이 없습니다.');
              navigate(-1);
            }
          }
        } else {
          alert('게시글을 찾을 수 없습니다.');
          navigate(-1);
        }
      } catch (error) {
        if (cancelled) return;
        setLoadProblem('게시글을 불러오지 못했습니다. 새로고침 후 다시 시도해 주세요.');
        console.error('Error fetching post:', error);
        handleFirestoreError(error, OperationType.GET, `posts/${id}`);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    if (!authLoading) void fetchPost();
    return () => { cancelled = true; };
  }, [id, user, role, authLoading, navigate, nextGenerationMode, canEditSchool, schoolAuthLoading]);

  useEffect(() => {
    if (type === 'sermon') {
      const fetchCategories = async () => {
        try {
          const q = query(collection(db, 'sermon_categories'), orderBy('order', 'asc'));
          const snapshot = await getDocs(q);
          const cats = snapshot.docs.map(doc => ({ id: doc.id, name: doc.data().name }));
          setSermonCategories(cats);
        } catch (error) {
          console.error('Error fetching sermon categories:', error);
        }
      };
      fetchCategories();
    } else if (type === 'research') {
      const fetchCategories = async () => {
        try {
          const q = query(collection(db, 'research_categories'), orderBy('order', 'asc'));
          const snapshot = await getDocs(q);
          const cats = snapshot.docs.map(doc => ({ id: doc.id, name: doc.data().name }));
          setResearchCategories(cats);
        } catch (error) {
          console.error('Error fetching research categories:', error);
        }
      };
      fetchCategories();
    }
  }, [type]);

  useEffect(() => {
    if (type === 'sermon' && sermonCategories.length > 0 && !sermonCategoryId) {
      setSermonCategoryId(sermonCategories[0].id);
    } else if (type === 'research' && researchCategories.length > 0 && !researchCategoryId) {
      setResearchCategoryId(researchCategories[0].id);
    }
  }, [type, sermonCategories, sermonCategoryId, researchCategories, researchCategoryId]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (isNextGeneration) {
      const files = Array.from(e.target.files || []);
      if (files.length === 0) return;

      const validationError = validateMaterialFiles(files, existingAttachments.length + materialFiles.length);
      if (validationError) {
        alert(validationError);
        e.target.value = '';
        return;
      }

      setMaterialFiles((currentFiles) => [...currentFiles, ...files]);
      setError(null);
      e.target.value = '';
      return;
    }

    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      if (file.type !== 'application/pdf') {
        alert('PDF 파일만 업로드 가능합니다.');
        return;
      }
      if (file.size > 2 * 1024 * 1024) { // 2MB limit
        alert('파일 크기는 2MB를 초과할 수 없습니다.');
        return;
      }
      setPdfFile(file);
      setRemoveExistingPdf(true); // If new file selected, we'll replace existing
    }
  };

  const removeExistingAttachment = (indexToRemove: number) => {
    setFilesChanged(true);
    setExistingAttachments((currentAttachments) => (
      currentAttachments.filter((_, index) => index !== indexToRemove)
    ));
  };

  const removeMaterialFile = (indexToRemove: number) => {
    setMaterialFiles((currentFiles) => currentFiles.filter((_, index) => index !== indexToRemove));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((isNextGeneration && !canEditSchool) || !id || !title.trim() || !content.trim() || submitting || loadProblem) return;

    setError(null);
    setSubmitting(true);
    setUploadProgress(0);

    try {
      if (isNextGeneration) {
        if (!material || material.id !== id) return;
        if (weekError) throw new MaterialEditError(weekError);
        if (familyGuide && material.source.isPublished) {
          if (!validVideo || (!getFirstPdfAttachment(existingAttachments) && !materialFiles.some(file => /\.pdf$/i.test(file.name)))) {
            throw new MaterialEditError('공개된 가정예배지에는 예배지 PDF와 찬송 유튜브 링크가 필요합니다.');
          }
          if (material.source.nextGenerationWeekKey !== nextGenerationWeekKey &&
            !window.confirm(nextGenerationWeekKey + ' 말씀 선포와 예배지 검수를 마치셨나요? 공개 주일을 변경합니다.')) return;
        }
        const uploaded = materialFiles.length ? await uploadMaterialFiles(storage, materialFiles, setUploadProgress, fields.tab) : [];
        await saveMaterialEdit({
          ...material, fields, admin: role === 'admin', week: nextGenerationWeekKey, chosenTopic,
          title, content, youtubeUrl, attachments: [...existingAttachments, ...uploaded],
          filesChanged: filesChanged || uploaded.length > 0,
        });
        useStore.getState().invalidateCache('home');
        localStorage.removeItem('home_latest_posts_cache');
        navigate('/next/post/' + id);
        return;
      }

      let pdfUrl = existingPdfUrl;
      let pdfName = existingPdfName;
      if (removeExistingPdf) {
        pdfUrl = '';
        pdfName = '';
      }

      if (pdfFile) {
        console.info('--- PDF PROCESSING (UPDATE) ---');
        console.info('File:', { name: pdfFile.name, size: pdfFile.size });

        if (pdfFile.size > 2 * 1024 * 1024) {
          throw new Error('파일 크기는 2MB를 초과할 수 없습니다.');
        }

        console.info('Uploading PDF to Storage...');
        setUploadProgress(20);

        const fileRef = ref(storage, `pdfs/${Date.now()}_${pdfFile.name}`);
        await uploadBytes(fileRef, pdfFile, { customMetadata: { ownerUid: user.uid } });
        setUploadProgress(60);

        pdfUrl = await getDownloadURL(fileRef);
        pdfName = pdfFile.name;
        setUploadProgress(80);
        console.info('PDF upload complete.');
      }

      const postRef = doc(db, 'posts', id);
      const updateData: any = {
        title: title.trim(),
        content: content.trim(),
        sortOrder: generateSortOrder(title.trim()),
        updatedAt: serverTimestamp(),
      };

      if (type === 'today_word') {
        updateData.dateKey = dateKey || getLocalDateKey();
      }

      // Handle long content for Datastore mode
      const isLongContent = new TextEncoder().encode(content).length > 1400;
      if (isLongContent) {
        console.info('Content is long in edit, splitting into chunks...');
        updateData.content = content.substring(0, 400); // Snippet
        updateData.isLongContent = true;
        updateData.fullContentLength = content.length;
      } else {
        updateData.isLongContent = deleteField();
        updateData.fullContentLength = deleteField();
      }

      if (pdfFile) {
        updateData.pdfName = pdfName;
        updateData.pdfUrl = pdfUrl;
        updateData.pdfBase64 = deleteField();
        updateData.pdfChunkCount = deleteField();
      } else if (removeExistingPdf) {
        updateData.pdfUrl = deleteField();
        updateData.pdfName = deleteField();
        updateData.pdfBase64 = deleteField();
        updateData.pdfChunkCount = deleteField();
      }

      if (type === 'sermon') {
        const finalCategoryId = sermonCategoryId || (sermonCategories.length > 0 ? sermonCategories[0].id : '');
        if (finalCategoryId) {
          updateData.sermonCategoryId = finalCategoryId;
          updateData.subCategory = deleteField();
        }
      }

      if (type === 'research') {
        const finalCategoryId = researchCategoryId || (researchCategories.length > 0 ? researchCategories[0].id : '');
        if (finalCategoryId) {
          updateData.researchCategoryId = finalCategoryId;
          updateData.subCategory = deleteField();
        }
      }

      if (wasTodayWord) await prepareMccheyneManualChange(user, id, 'edit');
      console.info('Updating document in Firestore');
      
      const runUpdate = async (payload: any) => {
        const updatePromise = updateDoc(postRef, payload);
        const timeoutPromise = new Promise((_, reject) =>
          setTimeout(() => reject(new Error('게시글 수정 시간이 초과되었습니다. 네트워크 상태를 확인해 주세요.')), 30000)
        );

        await Promise.race([updatePromise, timeoutPromise]);
      };

      await runUpdate(updateData);

      // Handle long content chunks update
      if (isLongContent) {
        // Delete old chunks first
        const oldChunksQuery = query(collection(db, 'post_contents'), where('postId', '==', id));
        const oldChunksSnap = await getDocs(oldChunksQuery);
        await Promise.all(oldChunksSnap.docs.map(d => deleteDoc(d.ref)));

        console.info('Uploading new full content chunks...');
        const FULL_CHUNK_SIZE = 10000;
        const chunks = [];
        for (let i = 0; i < content.length; i += FULL_CHUNK_SIZE) {
          chunks.push(content.substring(i, i + FULL_CHUNK_SIZE));
        }

        for (let i = 0; i < chunks.length; i++) {
          await setDoc(doc(db, 'post_contents', `${id}_${i}`), {
            postId: id,
            index: i,
            content: chunks[i],
            createdAt: serverTimestamp()
          });
        }
        console.info('Full content chunks updated.');
      } else {
        // If not long anymore, delete any existing chunks
        const oldChunksQuery = query(collection(db, 'post_contents'), where('postId', '==', id));
        const oldChunksSnap = await getDocs(oldChunksQuery);
        if (!oldChunksSnap.empty) {
          await Promise.all(oldChunksSnap.docs.map(d => deleteDoc(d.ref)));
        }
      }

      // Update latest posts summary for Home page optimization
      try {
        const summaryRef = doc(db, 'settings', 'latest_posts_summary');
        const summarySnap = await getDoc(summaryRef);
        if (summarySnap.exists()) {
          const summaryData = summarySnap.data();
          // Only update if this post IS the one currently in the summary for its category
          if (summaryData[type]?.id === id) {
            const postSummary = {
              id: id,
              title: title.trim(),
              content: content.trim().substring(0, 500),
              category: type,
              subCategory: subCategory,
              sermonCategoryId: updateData.sermonCategoryId || sermonCategoryId || null,
              researchCategoryId: updateData.researchCategoryId || researchCategoryId || null,
              createdAt: summaryData[type].createdAt, // Keep original creation date
              authorName: user?.displayName || '익명'
            };
            await updateDoc(summaryRef, {
              [type]: postSummary,
              updatedAt: serverTimestamp()
            });
            console.info('Latest posts summary updated (edited post was the latest).');
          }
        }
      } catch (summaryErr) {
        console.error('Error updating latest posts summary on edit:', summaryErr);
      }

      if (pdfFile || removeExistingPdf) {
        const oldChunksQuery = query(collection(db, 'post_pdfs'), where('postId', '==', id));
        const oldChunksSnap = await getDocs(oldChunksQuery);
        await Promise.all(oldChunksSnap.docs.map(d => deleteDoc(d.ref)));
      }

      const { invalidateCache } = useStore.getState();
      if (type === 'journal' || type === 'community' || type === 'sermon' || type === 'research' || type === 'today_word') {
        const cacheKey = type === 'sermon' ? 'sermons' : type;
        invalidateCache(cacheKey as any);
      }
      invalidateCache('home');
      localStorage.removeItem('home_latest_posts_cache');

      navigate(`/post/${id}`);
    } catch (err: any) {
      if (err instanceof MaterialEditError) {
        setError(err.message);
        return;
      }
      console.error('Error updating post:', err);
      const errorMessage = err.message || '게시글 수정 중 오류가 발생했습니다.';
      setError(errorMessage);
      alert(errorMessage);
      handleFirestoreError(err, OperationType.UPDATE, `posts/${id}`);
    } finally {
      setSubmitting(false);
    }
  };

  if (authLoading || loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-wood-50">
        <Loader2 className="animate-spin h-12 w-12 text-wood-900" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-wood-50">
        <div className="text-center">
          <h2 className="text-2xl font-bold text-wood-900 mb-4">로그인이 필요합니다</h2>
          <button onClick={() => navigate(-1)} className="text-wood-600 hover:underline">돌아가기</button>
        </div>
      </div>
    );
  }

  if (loadProblem) {
    return <div className="mx-auto max-w-xl p-8">
      <p role="alert" className="text-red-700">{loadProblem}</p>
      <button type="button" className="mt-4 min-h-11 font-bold underline" onClick={() => navigate(-1)}>돌아가기</button>
    </div>;
  }

  const getTitle = () => {
    switch (type) {
      case 'research': return '연구글 수정';
      case 'sermon': return '말씀 서재 수정';
      case 'journal': return '개척 일지 수정';
      case 'today_word': return '묵상 가이드 수정';
      case 'next_generation': return '다음세대 자료 수정';
      default: return '게시글 수정';
    }
  };

  return (
    <div className="bg-wood-100 min-h-screen py-12">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8">
        <button
          onClick={() => navigate(-1)}
          className="inline-flex items-center text-sm font-medium text-wood-600 hover:text-wood-900 mb-8 transition"
        >
          <ArrowLeft size={16} className="mr-2" />
          돌아가기
        </button>

        <div className="bg-white rounded-md shadow-sm border border-wood-200 p-8 md:p-12">
          <div className="flex justify-between items-center mb-8">
            <h1 className="text-3xl font-serif font-bold text-wood-900">
              {getTitle()}
            </h1>
            <button
              type="submit"
              form="edit-post-form"
              disabled={submitting || !title.trim() || !content.trim()}
              className="inline-flex items-center px-8 py-2.5 border border-transparent text-sm font-medium rounded-sm shadow-sm text-white bg-wood-900 hover:bg-wood-800 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-wood-500 transition disabled:opacity-50"
            >
              {submitting ? (
                <div className="flex items-center">
                  <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2"></div>
                  {uploadProgress > 0 && uploadProgress < 100 ? `${uploadProgress}%` : '...'}
                </div>
              ) : '수정하기'}
            </button>
          </div>

          <form id="edit-post-form" onSubmit={handleSubmit} className="space-y-6">
            {error && (
              <div ref={errorRef} tabIndex={-1} role="alert" className="scroll-mt-28 p-4 bg-red-50 border border-red-200 text-red-700 rounded-md text-sm">
                {error}
              </div>
            )}
            {type === 'research' && (
              <div>
                <label htmlFor="researchCategoryId" className="block text-sm font-medium text-wood-700 mb-2">
                  연구 분야 (카테고리)
                </label>
                <div className="flex gap-2">
                  <select
                    id="researchCategoryId"
                    value={researchCategoryId}
                    onChange={(e) => setResearchCategoryId(e.target.value)}
                    className="block w-full rounded-md border-wood-300 shadow-sm focus:border-wood-500 focus:ring-wood-500 sm:text-sm p-3 bg-wood-50"
                  >
                    {researchCategories.length === 0 ? (
                      <option value="">등록된 카테고리가 없습니다</option>
                    ) : (
                      researchCategories.map(cat => (
                        <option key={cat.id} value={cat.id}>{cat.name}</option>
                      ))
                    )}
                  </select>
                  <button
                    type="button"
                    onClick={() => navigate('/admin/research-categories')}
                    className="p-3 bg-wood-100 text-wood-600 rounded-md hover:bg-wood-200 transition"
                    title="카테고리 관리"
                  >
                    <Plus size={20} />
                  </button>
                </div>
              </div>
            )}

            {type === 'sermon' && (
              <div>
                <label htmlFor="sermonCategoryId" className="block text-sm font-medium text-wood-700 mb-2">
                  재생목록 (카테고리)
                </label>
                <div className="flex gap-2">
                  <select
                    id="sermonCategoryId"
                    value={sermonCategoryId}
                    onChange={(e) => setSermonCategoryId(e.target.value)}
                    className="block w-full rounded-md border-wood-300 shadow-sm focus:border-wood-500 focus:ring-wood-500 sm:text-sm p-3 bg-wood-50"
                  >
                    {sermonCategories.length === 0 ? (
                      <option value="">등록된 카테고리가 없습니다</option>
                    ) : (
                      sermonCategories.map(cat => (
                        <option key={cat.id} value={cat.id}>{cat.name}</option>
                      ))
                    )}
                  </select>
                  <button
                    type="button"
                    onClick={() => navigate('/admin/sermon-categories')}
                    className="p-3 bg-wood-100 text-wood-600 rounded-md hover:bg-wood-200 transition"
                    title="카테고리 관리"
                  >
                    <Plus size={20} />
                  </button>
                </div>
              </div>
            )}

            {isNextGeneration && (
              <div>
                <label htmlFor="nextGenerationYoutubeUrl" className="block text-sm font-medium text-wood-700 mb-2">
                  {familyGuide ? '찬송 유튜브 링크' : '유튜브 링크'}
                </label>
                <input
                  id="nextGenerationYoutubeUrl"
                  type="url"
                  value={youtubeUrl}
                  onChange={(e) => { setYoutubeUrl(e.target.value); setError(null); }}
                  className="block w-full rounded-md border-wood-300 shadow-sm focus:border-wood-500 focus:ring-wood-500 sm:text-sm p-3 bg-wood-50"
                  placeholder="https://www.youtube.com/watch?v=..."
                  maxLength={500}
                />
                {familyGuide && (
                  <p className="mt-2 text-sm text-wood-600">가정예배지를 공개하려면 예배지 PDF와 찬송 링크가 모두 필요합니다.</p>
                )}
                {youtubeUrl && !validVideo && (
                  <p className="mt-2 text-xs text-red-600">유효한 유튜브 링크를 입력하세요.</p>
                )}
              </div>
            )}

            <div>
              <label htmlFor="title" className="block text-sm font-medium text-wood-700 mb-2">
                제목
              </label>
              <input
                type="text"
                id="title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="block w-full rounded-md border-wood-300 shadow-sm focus:border-wood-500 focus:ring-wood-500 sm:text-sm p-3 bg-wood-50"
                placeholder="제목을 입력하세요"
                required
                maxLength={200}
              />
            </div>

            {type === 'today_word' && (
              <div>
                <label htmlFor="dateKey" className="block text-sm font-medium text-wood-700 mb-2">
                  묵상 날짜
                </label>
                <input
                  type="date"
                  id="dateKey"
                  value={dateKey}
                  onChange={(e) => setDateKey(e.target.value)}
                  className="block w-full rounded-md border-wood-300 shadow-sm focus:border-wood-500 focus:ring-wood-500 sm:text-sm p-3 bg-wood-50"
                  required
                />
              </div>
            )}

            {(type === 'research' || type === 'sermon' || isNextGeneration) && (
              <div>
                <label className="block text-sm font-medium text-wood-700 mb-2">
                  {isNextGeneration ? '자료 파일 첨부' : 'PDF 파일 첨부'}
                </label>
                <div className="mt-1 rounded-md border-2 border-dashed border-wood-300 bg-wood-50 px-6 pt-5 pb-6 transition-colors hover:bg-wood-100">
                  {isNextGeneration ? (
                    <div>
                      <div className="space-y-1 text-center">
                        <FileText className="mx-auto h-12 w-12 text-wood-400" />
                        <div className="flex justify-center text-sm text-wood-600">
                          <label
                            htmlFor="file-upload"
                            className="relative cursor-pointer rounded-md font-medium text-wood-900 hover:text-wood-700 focus-within:outline-none"
                          >
                            <span>PDF·PPT·이미지 추가</span>
                            <input
                              id="file-upload"
                              name="file-upload"
                              type="file"
                              className="sr-only"
                              accept={MATERIAL_FILE_ACCEPT}
                              multiple
                              onChange={handleFileChange}
                            />
                          </label>
                        </div>
                        <p className="text-xs text-wood-500">여러 파일 선택 가능, 파일당 최대 20MB</p>
                      </div>

                      {(existingAttachments.length > 0 || materialFiles.length > 0) && (
                        <ul className="mt-5 space-y-2">
                          {existingAttachments.map((attachment, index) => (
                            <li
                              key={`${attachment.url}-${index}`}
                              className="flex flex-col gap-3 rounded-md bg-white p-3 sm:flex-row sm:items-center sm:justify-between"
                            >
                              <span className="flex items-center gap-3 text-sm font-medium text-wood-900">
                                <FileText className="h-5 w-5 shrink-0 text-wood-600" />
                                <span>
                                  <span className="mr-2 rounded-md bg-wood-100 px-2 py-1 text-xs font-bold">
                                    {getMaterialAttachmentLabel(attachment)}
                                  </span>
                                  <span className="break-all">{attachment.name}</span>
                                  {attachment.size && (
                                    <span className="ml-2 text-xs text-wood-500">{formatFileSize(attachment.size)}</span>
                                  )}
                                </span>
                              </span>
                              <button
                                type="button"
                                onClick={() => removeExistingAttachment(index)}
                                className="inline-flex w-fit items-center rounded-lg px-3 py-2 text-xs font-bold text-wood-600 transition hover:bg-red-50 hover:text-red-700"
                              >
                                <X className="mr-1 h-4 w-4" />
                                제거
                              </button>
                            </li>
                          ))}
                          {materialFiles.map((file, index) => (
                            <li
                              key={`${file.name}-${file.lastModified}-${index}`}
                              className="flex flex-col gap-3 rounded-md bg-white p-3 sm:flex-row sm:items-center sm:justify-between"
                            >
                              <span className="flex items-center gap-3 text-sm font-medium text-wood-900">
                                <FileText className="h-5 w-5 shrink-0 text-wood-600" />
                                <span>
                                  <span className="break-all">{file.name}</span>
                                  <span className="ml-2 text-xs text-wood-500">{formatFileSize(file.size)}</span>
                                </span>
                              </span>
                              <button
                                type="button"
                                onClick={() => removeMaterialFile(index)}
                                className="inline-flex w-fit items-center rounded-lg px-3 py-2 text-xs font-bold text-wood-600 transition hover:bg-red-50 hover:text-red-700"
                              >
                                <X className="mr-1 h-4 w-4" />
                                제거
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ) : (
                    <div className="relative flex justify-center">
                      <div className="space-y-1 text-center">
                        {((existingPdfUrl || existingPdfBase64 || existingPdfChunkCount > 0) && !removeExistingPdf) ? (
                          <div className="flex items-center justify-center space-x-2">
                            <FileText className="h-8 w-8 text-wood-600" />
                            <span className="text-sm text-wood-900 font-medium">{existingPdfName}</span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setRemoveExistingPdf(true);
                              }}
                              className="p-1 hover:bg-wood-200 rounded-sm transition"
                            >
                              <X className="h-4 w-4 text-wood-500" />
                            </button>
                          </div>
                        ) : pdfFile ? (
                          <div className="flex items-center justify-center space-x-2">
                            <FileText className="h-8 w-8 text-wood-600" />
                            <span className="text-sm text-wood-900 font-medium">{pdfFile.name}</span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setPdfFile(null);
                                if (existingPdfUrl) setRemoveExistingPdf(false);
                              }}
                              className="p-1 hover:bg-wood-200 rounded-sm transition"
                            >
                              <X className="h-4 w-4 text-wood-500" />
                            </button>
                          </div>
                        ) : (
                          <>
                            <FileText className="mx-auto h-12 w-12 text-wood-400" />
                            <div className="flex text-sm text-wood-600">
                              <label
                                htmlFor="file-upload"
                                className="relative cursor-pointer rounded-md font-medium text-wood-900 hover:text-wood-700 focus-within:outline-none"
                              >
                                <span>파일 업로드</span>
                                <input id="file-upload" name="file-upload" type="file" className="sr-only" accept=".pdf" onChange={handleFileChange} />
                              </label>
                              <p className="pl-1">또는 드래그 앤 드롭</p>
                            </div>
                            <p className="text-xs text-wood-500">PDF up to 2MB</p>
                          </>
                        )}
                      </div>
                      {(!pdfFile && (!existingPdfUrl && !existingPdfBase64 || removeExistingPdf)) && (
                        <input
                          type="file"
                          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                          accept=".pdf"
                          onChange={handleFileChange}
                        />
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {isNextGeneration && fields.weekly && (
              <div>
                <label htmlFor="nextGenerationWeekKey" className="block text-sm font-medium text-wood-700 mb-2">
                  {fields.family ? '말씀이 선포된 주일' : '해당 주일'}
                </label>
                <input
                  type="date"
                  id="nextGenerationWeekKey"
                  value={nextGenerationWeekKey}
                  aria-describedby="week-help"
                  aria-invalid={!!weekError}
                  onChange={(e) => { setNextGenerationWeekKey(e.target.value); setError(null); }}
                  className="block w-full rounded-md border-wood-300 shadow-sm focus:border-wood-500 focus:ring-wood-500 sm:text-sm p-3 bg-wood-50"
                />
                <p id="week-help" className={'mt-2 text-sm ' + (weekError ? 'text-red-700' : 'text-wood-600')}>
                  {weekError || (fields.family
                    ? '평일에 수정해도 말씀을 선포한 주일을 유지하세요.'
                    : '날짜를 변경하면 해당 주차의 자료 목록이 바뀝니다.')}
                </p>
              </div>
            )}

            {isNextGeneration && fields.topic && (
              <div>
                <label htmlFor="nextGenerationTopicId" className="block text-sm font-medium text-wood-700 mb-2">
                  주제 폴더
                </label>
                <select
                  id="nextGenerationTopicId"
                  value={nextGenerationTopicId}
                  onChange={(e) => setChosenTopic(e.target.value)}
                  className="block w-full rounded-md border-wood-300 shadow-sm focus:border-wood-500 focus:ring-wood-500 sm:text-sm p-3 bg-wood-50"
                >
                  {!departmentTopics.some(topic => topic.id === nextGenerationTopicId) && (
                    <option value={nextGenerationTopicId}>{nextGenerationTopicId ? '기존 주제 유지' : '기존 분류 유지'}</option>
                  )}
                  {nextGenerationTopicId !== NEXT_GENERATION_UNASSIGNED_TOPIC_ID &&
                    !departmentTopics.some(topic => topic.id === NEXT_GENERATION_UNASSIGNED_TOPIC_ID) && (
                      <option value={NEXT_GENERATION_UNASSIGNED_TOPIC_ID}>기타</option>
                    )}
                  {departmentTopics.map(topic => <option key={topic.id} value={topic.id}>{topic.name}</option>)}
                </select>
              </div>
            )}

            <div>
              <div className="mb-2">
                <label htmlFor="content" className="block text-sm font-medium text-wood-700">
                  내용
                </label>
              </div>
              <textarea
                id="content"
                rows={15}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                className="block w-full rounded-md border-wood-300 shadow-sm focus:border-wood-500 focus:ring-wood-500 sm:text-sm p-4 bg-wood-50"
                placeholder="내용을 입력하세요. 유튜브 링크를 포함하면 영상이 자동 삽입됩니다."
                required
                maxLength={50000}
              />
            </div>

            <div className="flex justify-end pt-6 border-t border-wood-100">
              <button
                type="button"
                onClick={() => navigate(-1)}
                className="mr-4 px-6 py-2.5 border border-wood-300 shadow-sm text-sm font-medium rounded-sm text-wood-700 bg-white hover:bg-wood-50 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-wood-500 transition"
              >
                취소
              </button>
              <button
                type="submit"
                disabled={submitting || !title.trim() || !content.trim()}
                className="inline-flex items-center px-8 py-2.5 border border-transparent text-sm font-medium rounded-sm shadow-sm text-white bg-wood-900 hover:bg-wood-800 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-wood-500 disabled:opacity-50 transition"
              >
                {submitting ? (
                  <div className="flex items-center">
                    <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2"></div>
                    {uploadProgress > 0 && uploadProgress < 100 ? `업로드 중 (${uploadProgress}%)` : '수정 중...'}
                  </div>
                ) : '수정하기'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
