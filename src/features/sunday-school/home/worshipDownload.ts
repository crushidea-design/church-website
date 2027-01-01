import { doc, getDoc } from 'firebase/firestore';
import { db } from '../../../lib/firebase';
import { getFirstPdfAttachment, getPostAttachments } from '../../../lib/attachments';

// Fetch the attachment only on demand. A blob URL lets browsers respect
// the download filename even though the PDF itself lives on Cloud Storage.
export async function downloadWorshipPdf(id: string, week: string, signal: AbortSignal) {
  signal.throwIfAborted();
  const files = (await getDoc(doc(db, 'next_generation_post_files', id))).data();
  signal.throwIfAborted();
  const pdf = getFirstPdfAttachment(getPostAttachments(files));
  if (!pdf || (files?.postId && files.postId !== id)) throw Error('Missing worship sheet');
  const url = new URL(pdf.url);
  if (url.origin !== 'https://firebasestorage.googleapis.com') throw Error('Unknown PDF source');
  const response = await fetch(url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error' });
  if (!response.ok) throw Error('PDF unavailable');
  const blob = await response.blob();
  if (await blob.slice(0, 5).text() !== '%PDF-') throw Error('Invalid PDF');
  signal.throwIfAborted();

  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob.slice(0, blob.size, 'application/pdf'));
  link.download = '가정예배지-' + week + '.pdf';
  try {
    document.body.appendChild(link);
    link.click();
  } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  }
}
