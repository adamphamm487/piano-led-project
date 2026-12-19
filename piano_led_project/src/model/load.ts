import { parseMidi } from './fromMidi';
import { parseMusicXml } from './fromMusicXml';
import { extractMusicXmlFromMxl } from './fromMxl';
import type { Song } from './types';

export const SONG_EXTENSIONS = ['mid', 'midi', 'xml', 'musicxml', 'mxl'];
/** Audio recordings that can play alongside a song (browser support varies for some). */
export const AUDIO_EXTENSIONS = ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'flac', 'webm'];

export function fileKind(name: string): 'song' | 'audio' | 'unknown' {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  if (SONG_EXTENSIONS.includes(ext)) return 'song';
  if (AUDIO_EXTENSIONS.includes(ext)) return 'audio';
  return 'unknown';
}

export async function loadSongFile(file: File): Promise<Song> {
  const name = file.name.replace(/\.[^.]+$/, '');
  const ext = file.name.split('.').pop()?.toLowerCase();
  switch (ext) {
    case 'mid':
    case 'midi':
      return parseMidi(await file.arrayBuffer(), name);
    case 'xml':
    case 'musicxml':
      return parseMusicXml(await file.text(), name);
    case 'mxl':
      return parseMusicXml(extractMusicXmlFromMxl(await file.arrayBuffer()), name);
    default:
      throw new Error(`Unsupported file type: .${ext}`);
  }
}

export async function loadSongUrl(url: string): Promise<Song> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to fetch ${url}: ${res.status}`);
  const name = url.split('/').pop() ?? 'song';
  const blob = await res.blob();
  return loadSongFile(new File([blob], name));
}
