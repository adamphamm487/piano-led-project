import { unzipSync } from 'fflate';

/**
 * Compressed MusicXML (.mxl) is a zip archive. META-INF/container.xml names
 * the main score file ("rootfile"); everything else (images, other parts)
 * is ignored. Returns the score's MusicXML text.
 */
export function extractMusicXmlFromMxl(data: ArrayBuffer): string {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(new Uint8Array(data));
  } catch {
    throw new Error('This .mxl file could not be unzipped. It may be damaged.');
  }

  const path = rootfilePath(files) ?? fallbackScorePath(files);
  const bytes = path ? files[path] : undefined;
  if (!bytes) throw new Error('No MusicXML score was found inside this .mxl file.');
  return decodeXml(bytes);
}

/** The score named in META-INF/container.xml, if it exists in the archive. */
function rootfilePath(files: Record<string, Uint8Array>): string | undefined {
  const container = files['META-INF/container.xml'];
  if (!container) return undefined;
  const rootfiles = [...decodeXml(container).matchAll(/<rootfile\b[^>]*>/g)].map((m) => ({
    path: attr(m[0], 'full-path'),
    mediaType: attr(m[0], 'media-type'),
  }));
  // The first rootfile is the score unless it declares a non-MusicXML media type.
  const score =
    rootfiles.find((r) => !r.mediaType || r.mediaType.includes('musicxml')) ?? rootfiles[0];
  const path = score?.path?.replace(/^\/+/, '');
  return path && files[path] ? path : undefined;
}

/** Archives without a usable container.xml: take the first .xml/.musicxml file outside META-INF. */
function fallbackScorePath(files: Record<string, Uint8Array>): string | undefined {
  return Object.keys(files).find((p) => !p.startsWith('META-INF/') && /\.(xml|musicxml)$/i.test(p));
}

function attr(tag: string, name: string): string | undefined {
  return tag.match(new RegExp(`\b${name}\s*=\s*(?:"([^"]*)"|'([^']*)')`))?.slice(1).find((v) => v !== undefined);
}

/** Decode XML bytes using the BOM or the encoding in the XML declaration (default UTF-8). */
function decodeXml(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 200));
  const declared = head.match(/^\s*<\?xml[^>]*\bencoding\s*=\s*["']([^"']+)["']/)?.[1];
  try {
    return new TextDecoder(declared ?? 'utf-8').decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes); // unknown encoding label
  }
}
