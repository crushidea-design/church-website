import { deleteField, doc, runTransaction, serverTimestamp, type DocumentData } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { generateSortOrder } from '../../lib/sortUtils';
import { getFirstPdfAttachment, serializeMaterialAttachments, type MaterialAttachment } from '../../lib/attachments';
import { familyWorshipReady, readWeekPosts } from '../sunday-school/familyWorshipReview';
import { SUNDAY_SCHOOL_FLAG_DOC, SUNDAY_SCHOOL_FLAG_FIELD } from '../sunday-school/flags';
import { schoolDay } from '../sunday-school/home/useSchoolDay';
import { schoolUploadHold } from '../sunday-school/uploadPolicy';
import { materialMetadataPatch, materialWeekError, type MaterialFields, type MaterialSource } from './materialEdit';

export class MaterialEditError extends Error {}

export interface MaterialEdit {
  id: string;
  admin: boolean;
  source: MaterialSource;
  fields: MaterialFields;
  week: string;
  chosenTopic: string | null;
  title: string;
  content: string;
  youtubeUrl: string;
  attachments: MaterialAttachment[];
  filesChanged: boolean;
  oldChunkIds: string[];
}

function verifySource(data: DocumentData | undefined, source: MaterialSource) {
  const keys = ['nextGenerationTabSlug', 'subCategory', 'nextGenerationDepartmentSlug',
    'nextGenerationWeekKey', 'nextGenerationTopicId', 'isPublished', 'isArchived', 'updatedAt'] as const;
  if (data?.category !== 'next_generation' ||
      keys.some(key => JSON.stringify(data[key]) !== JSON.stringify(source[key]))) {
    throw new MaterialEditError('작성 중 자료가 변경됐습니다. 새로고침 후 주차와 공개 상태를 다시 확인해 주세요.');
  }
}

// Save metadata, restricted file references and text together. A failed write
// must not move a public post to a different week with only part of its content.
export async function saveMaterialEdit(edit: MaterialEdit) {
  const { id, source, fields, week, chosenTopic, content, attachments, filesChanged } = edit;
  const title = edit.title.trim();
  const video = edit.youtubeUrl.trim();
  const pdf = getFirstPdfAttachment(attachments);
  const weekError = materialWeekError(fields, source, week, schoolDay().today);
  if (weekError) throw new MaterialEditError(weekError);

  const changedWeek = fields.school && fields.weekly && week !== source.nextGenerationWeekKey && week >= '2027-01-03';
  if (fields.family && source.isPublished && week >= '2027-01-03' && !familyWorshipReady(pdf?.url, video)) {
    throw new MaterialEditError('공개된 가정예배지는 예배지 PDF와 찬송 유튜브 링크가 필요합니다.');
  }
  if (changedWeek) {
    const matches = await readWeekPosts(week, edit.admin);
    if (matches.some(post => post.id !== id && post.tab === fields.tab)) {
      throw new MaterialEditError('같은 주일에 이 자료가 이미 있습니다. 기존 글과 비공개·보관 자료를 확인해 주세요.');
    }
  }

  const chunks: string[] = [];
  if (new TextEncoder().encode(content).length > 1400) {
    for (let start = 0; start < content.length; start += 10000) chunks.push(content.slice(start, start + 10000));
  }
  const ref = doc(db, 'posts', id);
  await runTransaction(db, async tx => {
    verifySource((await tx.get(ref)).data(), source);
    if (changedWeek && source.isPublished) {
      const flags = fields.family ? null : await tx.get(doc(db, SUNDAY_SCHOOL_FLAG_DOC.collection, SUNDAY_SCHOOL_FLAG_DOC.id));
      const hold = schoolUploadHold({
        tab: fields.tab, elementary: true, hidden: fields.hidden,
        enabled: flags?.data()?.[SUNDAY_SCHOOL_FLAG_FIELD] === true, week, today: schoolDay().today,
      });
      if (hold) throw new MaterialEditError(hold + ' 현재 글을 먼저 비공개로 바꿔 주세요.');
    }
    const at = serverTimestamp();
    tx.update(ref, {
      title, sortOrder: generateSortOrder(title), updatedAt: at,
      content: chunks.length ? content.slice(0, 400) : content.trim(),
      isLongContent: chunks.length ? true : deleteField(),
      fullContentLength: chunks.length ? content.length : deleteField(),
      youtubeUrl: video || deleteField(), videoUrl: deleteField(),
      ...materialMetadataPatch(fields, source, week, chosenTopic),
      ...(filesChanged ? {
        pdfBase64: deleteField(), pdfUrl: deleteField(), pdfName: deleteField(),
        attachments: deleteField(), pdfChunkCount: deleteField(),
        attachmentCount: attachments.length || deleteField(),
      } : {}),
    });

    if (filesChanged) {
      const files = doc(db, 'next_generation_post_files', id);
      if (!attachments.length) tx.delete(files);
      else tx.set(files, {
        postId: id, updatedAt: at, pdfBase64: serializeMaterialAttachments(attachments),
        ...(pdf ? { pdfUrl: pdf.url, pdfName: pdf.name } : {}),
      });
    }

    const old = new Set(edit.oldChunkIds);
    chunks.forEach((text, index) => {
      const chunkId = id + '_' + index;
      old.delete(chunkId);
      tx.set(doc(db, 'post_contents', chunkId), { postId: id, index, content: text, createdAt: at });
    });
    for (const chunkId of old) tx.delete(doc(db, 'post_contents', chunkId));
  });
}
