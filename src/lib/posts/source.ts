/**
 * Data access for Nearby. Screens only call `postsSource`; a backend implementation can replace `mockSource`
 * without changing them. See docs/nearby-posts.md for what the server must enforce.
 *
 * MOCK: demo posts are generated on the phone; your own posts are stored on this phone and nobody else sees them.
 */
import { File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { DEMO_ALLOWED } from '@/lib/appConfig';
import { buildDemoPosts } from '@/data/demoPosts';
import type { Area, LatLng } from '@/data/types';
import { isDiscoverable, type CloseReason, type Draft, type NearbyPost, type PostAuthor, type RadiusMi } from './model';
import { addMine, closeMine, deleteMine, getPosts } from './store';

export class OfflineError extends Error {
  constructor() {
    super('You’re offline.');
  }
}

export interface PostsSource {
  /** Posts this viewer may discover around their area. Never widens the area on its own. */
  list(viewer: { center: LatLng; radiusMi: number }, now: number): Promise<NearbyPost[]>;
  /** One post by id, or null when it was deleted or never existed. Expiry is decided by the caller. */
  get(id: string): Promise<NearbyPost | null>;
  publish(draft: Draft, author: PostAuthor, area: Area, onProgress: (p: number) => void): Promise<NearbyPost>;
  close(id: string, reason: CloseReason | null): Promise<void>;
  remove(id: string): Promise<void>;
}

const started = Date.now();
let demoCache: NearbyPost[] | null = null;
/** Sample posts only in demo builds or the on-phone demo preview; never in real builds. */
const demo = (): NearbyPost[] => (DEMO_ALLOWED ? (demoCache ??= buildDemoPosts(started)) : []);

/** Re-encodes the photo: strips EXIF (camera details and GPS), caps the size, keeps proportions. */
async function prepareImage(uri: string): Promise<{ uri: string; width: number; height: number }> {
  const src = await ImageManipulator.manipulate(uri).renderAsync();
  const width = Math.min(1600, src.width);
  const out = await ImageManipulator.manipulate(src).resize({ width }).renderAsync();
  try {
    const saved = await out.saveAsync({ format: SaveFormat.JPEG, compress: 0.82 });
    const target = new File(Paths.document, `nearby-${Date.now()}.jpg`);
    await new File(saved.uri).copy(target, { overwrite: true });
    return { uri: target.uri, width: saved.width, height: saved.height };
  } finally {
    src.release();
    out.release();
  }
}

export const mockSource: PostsSource = {
  async list(viewer, now) {
    const { mine, hidden } = getPosts();
    return [...mine, ...demo()].filter((p) => !hidden.includes(p.id) && isDiscoverable(p, viewer, now)).sort((a, b) => b.createdAt - a.createdAt);
  },
  async get(id) {
    const p = getPosts().mine.find((x) => x.id === id) ?? demo().find((x) => x.id === id);
    return p && !p.deleted ? p : null;
  },
  async publish(draft, author, area, onProgress) {
    if (!draft.image) throw new Error('A photo is required.');
    onProgress(0.15);
    const img = await prepareImage(draft.image.uri);
    onProgress(0.7);
    const now = Date.now();
    const post: NearbyPost = {
      id: `mine-${now}`,
      author,
      image: { ...img, description: draft.image.description?.trim() || undefined },
      caption: draft.caption.trim(),
      intent: draft.intent,
      area,
      radiusMi: draft.radiusMi as RadiusMi,
      createdAt: now,
      expiresAt: now + draft.expiresH * 3_600_000,
      closed: null,
      isDemo: false,
    };
    addMine(post);
    onProgress(1);
    return post;
  },
  async close(id, reason) {
    closeMine(id, reason);
  },
  async remove(id) {
    deleteMine(id);
  },
};

export const postsSource: PostsSource = mockSource;

/** False until a posts backend exists: your posts are saved on this phone and members can't see them yet. */
export const POSTS_SHARED = false;
