import { createHash } from 'node:crypto';
import { fromBuffer, type Entry, type ZipFile } from 'yauzl';
import { SaxesParser, type SaxesTagNS } from 'saxes';
import { approvedLocation, hash, SyncError, type FileMeta, type Snapshot } from './mccheyne-sync-core.mjs';

export const MAX_DOCX_BYTES = 8 * 1024 * 1024;
const MAX_XML_BYTES = 2 * 1024 * 1024;
const MAIN_PART = 'word/document.xml';
const SETTINGS = 'word/settings.xml';
const OFFICE_RELS = '_rels/.rels';
const CONTENT_TYPES = '[Content_Types].xml';
const NEEDED = new Set([MAIN_PART, SETTINGS, OFFICE_RELS, CONTENT_TYPES]);
const WORD = new Set(['http://schemas.openxmlformats.org/wordprocessingml/2006/main', 'http://purl.oclc.org/ooxml/wordprocessingml/main']);
const PACKAGE_REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const PACKAGE_TYPES = 'http://schemas.openxmlformats.org/package/2006/content-types';
const OFFICE_REL = new Set(['http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument', 'http://purl.oclc.org/ooxml/officeDocument/relationships/officeDocument']);
const MAIN_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml';

const invalid = () => new SyncError('INVALID_DOCX');
const unsupported = () => new SyncError('UNSUPPORTED_STRUCTURE');

function extractParts(bytes: Buffer): Promise<Map<string, string>> {
  return new Promise((resolve, reject) => {
    if (bytes.length === 0 || bytes.length > MAX_DOCX_BYTES) { reject(invalid()); return; }
    fromBuffer(bytes, { lazyEntries: true, strictFileNames: true, validateEntrySizes: true }, (error, zip) => {
      if (error || !zip) { reject(invalid()); return; }
      const parts = new Map<string, string>();
      const names = new Set<string>();
      let ended = false;
      const fail = () => {
        if (ended) return;
        ended = true;
        zip.close();
        reject(invalid());
      };
      zip.on('error', fail);
      if (zip.entryCount > 512) { fail(); return; }
      zip.on('entry', (entry: Entry) => {
        if (ended) return;
        if (names.has(entry.fileName)) { fail(); return; }
        names.add(entry.fileName);
        if (!NEEDED.has(entry.fileName)) { zip.readEntry(); return; }
        if (entry.uncompressedSize > MAX_XML_BYTES || (entry.generalPurposeBitFlag & 1)) { fail(); return; }
        readXmlPart(zip, entry, (part) => {
          if (ended) return;
          if (part === null) { fail(); return; }
          parts.set(entry.fileName, part);
          zip.readEntry();
        });
      });
      zip.on('end', () => {
        if (ended) return;
        ended = true;
        zip.close();
        resolve(parts);
      });
      zip.readEntry();
    });
  });
}

function readXmlPart(zip: ZipFile, entry: Entry, done: (value: string | null) => void) {
  zip.openReadStream(entry, (error, stream) => {
    if (error || !stream) { done(null); return; }
    const chunks: Buffer[] = [];
    let length = 0;
    stream.on('data', (chunk: Buffer) => {
      length += chunk.length;
      if (length > MAX_XML_BYTES || length > entry.uncompressedSize) { stream.destroy(invalid()); return; }
      chunks.push(chunk);
    });
    stream.once('error', () => done(null));
    stream.once('end', () => {
      if (length !== entry.uncompressedSize) { done(null); return; }
      try { done(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, length))); }
      catch { done(null); }
    });
  });
}

function parseXml(xml: string, open: (tag: SaxesTagNS) => void, close?: (tag: SaxesTagNS) => void, text?: (value: string) => void) {
  const parser = new SaxesParser({ xmlns: true });
  parser.on('doctype', () => { throw invalid(); });
  parser.on('error', () => { throw invalid(); });
  parser.on('opentag', open);
  if (close) parser.on('closetag', close);
  if (text) {
    parser.on('text', text);
    parser.on('cdata', () => { throw unsupported(); });
  }
  parser.write(xml).close();
}

function checkPackage(parts: Map<string, string>) {
  const rel = parts.get(OFFICE_RELS);
  const types = parts.get(CONTENT_TYPES);
  if (!rel || !types || !parts.has(MAIN_PART)) throw invalid();
  let mainRels = 0;
  let mainTypes = 0;
  parseXml(rel, (tag) => {
    if (tag.uri !== PACKAGE_REL || !['Relationships', 'Relationship'].includes(tag.local)) throw invalid();
    if (tag.local === 'Relationship' && OFFICE_REL.has(tag.attributes.Type?.value ?? '')) {
      mainRels++;
      if (tag.attributes.TargetMode?.value === 'External' || ![MAIN_PART, '/' + MAIN_PART].includes(tag.attributes.Target?.value ?? '')) throw unsupported();
    }
  });
  parseXml(types, (tag) => {
    if (tag.uri !== PACKAGE_TYPES || !['Types', 'Default', 'Override'].includes(tag.local)) throw invalid();
    if (tag.local === 'Override' && tag.attributes.PartName?.value === '/' + MAIN_PART) {
      mainTypes++;
      if (tag.attributes.ContentType?.value !== MAIN_TYPE) throw unsupported();
    }
  });
  if (mainRels !== 1 || mainTypes !== 1) throw invalid();

  const settings = parts.get(SETTINGS);
  if (settings) parseXml(settings, (tag) => {
    if (WORD.has(tag.uri) && tag.local === 'trackRevisions') {
      const value = Object.values(tag.attributes).find(a => WORD.has(a.uri) && a.local === 'val')?.value;
      if (!['0', 'false', 'off'].includes(value ?? '')) throw new SyncError('UNRESOLVED_SUGGESTIONS');
    }
  });
}

// These are only visible formatting properties. Numbering, hidden runs, alternate
// content, fields, content controls, notes other than footnotes, and pictures are
// intentionally not in the grammar. Ignore section layout and header/footer
// references, but still look for change-tracking elements inside that layout.
const PARA_PROPS = new Set('pStyle keepNext keepLines pageBreakBefore widowControl suppressLineNumbers pBdr shd tabs suppressAutoHyphens kinsoku wordWrap overflowPunct topLinePunct autoSpaceDE autoSpaceDN bidi adjustRightInd snapToGrid spacing ind contextualSpacing mirrorIndents suppressOverlap jc textDirection textAlignment textboxTightWrap outlineLvl divId cnfStyle rPr sectPr'.split(' '));
const RUN_PROPS = new Set('rStyle rFonts b bCs i iCs caps smallCaps strike dstrike outline shadow emboss imprint noProof snapToGrid color spacing w kern position sz szCs highlight u effect bdr shd fitText vertAlign rtl cs em lang eastAsianLayout oMath'.split(' '));
const PARA_NESTED = new Set('top left bottom right between bar start end tab'.split(' '));
const SECTION_PROPS = new Set('headerReference footerReference footnotePr endnotePr type pgSz pgMar paperSrc pgBorders lnNumType pgNumType cols formProt vAlign noEndnote titlePg textDirection bidi rtlGutter docGrid printerSettings col top left bottom right start end numFmt numStart numRestart pos'.split(' '));
const MARKERS = new Set('bookmarkStart bookmarkEnd proofErr commentRangeStart commentRangeEnd permStart permEnd'.split(' '));
const RUN_MARKERS = new Set('footnoteReference commentReference lastRenderedPageBreak'.split(' '));
const REVISION = /^(?:ins|del|delText|delInstrText|moveFrom|moveTo|move(?:From|To)Range(?:Start|End)|customXml(?:Ins|Del|MoveFrom|MoveTo)Range(?:Start|End)|cellIns|cellDel|cellMerge|.*Change)$/;

function readBody(xml: string): string {
  const stack: string[] = [];
  const paragraphs: string[] = [];
  let line = '';
  let headingSeen = false;
  let bodies = 0;
  let length = 0;
  parseXml(xml, (tag) => {
    const name = tag.local;
    const parent = stack.at(-1);
    if (WORD.has(tag.uri) && REVISION.test(name)) throw new SyncError('UNRESOLVED_SUGGESTIONS');
    if (!WORD.has(tag.uri) || stack.length >= 32) throw unsupported();
    const inSection = stack.includes('sectPr');
    const inRunProps = stack.includes('rPr');
    const inParaProps = stack.includes('pPr');
    if (inSection && !SECTION_PROPS.has(name)) throw unsupported();
    if (!inSection) {
      const allowed =
        parent === undefined ? name === 'document' :
        parent === 'document' ? name === 'body' :
        parent === 'body' ? name === 'p' || name === 'sectPr' :
        inRunProps ? parent === 'rPr' && RUN_PROPS.has(name) :
        inParaProps ? (parent === 'pPr' && PARA_PROPS.has(name)) ||
          ((parent === 'pBdr' || parent === 'tabs') && PARA_NESTED.has(name)) :
        parent === 'p' ? ['r', 'pPr', 'hyperlink'].includes(name) || MARKERS.has(name) :
        parent === 'hyperlink' ? name === 'r' || MARKERS.has(name) :
        parent === 'r' ? ['rPr', 't', 'tab', 'br', 'cr', 'noBreakHyphen', 'softHyphen'].includes(name) || RUN_MARKERS.has(name) :
        false;
      if (!allowed) throw unsupported();
      if (name === 'body' && ++bodies !== 1) throw invalid();
      if (parent === 'body' && name === 'p') line = '';
      if (parent === 'r') {
        if (name === 'tab') line += '\t';
        if (name === 'br' || name === 'cr') line += '\n';
        if (name === 'noBreakHyphen') line += '\u2011';
        if (name === 'softHyphen') line += '\u00ad';
      }
    }
    stack.push(name);
  }, (tag) => {
    stack.pop();
    if (stack.at(-1) !== 'body' || tag.local !== 'p') return;
    const paragraph = line.trim();
    if (!paragraph) return;
    if (!headingSeen && /[\r\n]/.test(paragraph)) throw new SyncError('INVALID_HEADING');
    headingSeen = true;
    length += paragraph.length + (paragraphs.length ? 2 : 0);
    if (length > 50_000) throw new SyncError('INVALID_CONTENT');
    paragraphs.push(paragraph);
  }, (value) => {
    if (stack.at(-1) === 't') line += value;
    else if (value.trim()) throw unsupported();
  });
  if (bodies !== 1) throw invalid();
  const text = paragraphs.join('\n\n').replace(/^\uFEFF/, '');
  if (!text) throw new SyncError('INVALID_CONTENT');
  return text;
}

export async function extractDocxSnapshot(meta: FileMeta, bytes: Buffer): Promise<Snapshot> {
  const checksum = meta.md5Checksum?.toLowerCase();
  if (!checksum || createHash('md5').update(bytes).digest('hex') !== checksum) throw new SyncError('SOURCE_CHANGED');
  const parts = await extractParts(bytes);
  checkPackage(parts);
  const text = readBody(parts.get(MAIN_PART)!);
  return {
    meta,
    text,
    sourceHash: hash(JSON.stringify([meta.id, meta.version, approvedLocation(meta), text, meta.modifiedTime, checksum])),
  };
}
