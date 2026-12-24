/**
 * YouTube title / description / tags: YouTube's limits, checked before upload
 * so nothing is rejected half-way. Pure, tested in metadata.test.ts.
 */

export const YT_CATEGORIES: Record<string, string> = {
  film: '1',
  autos: '2',
  music: '10',
  pets: '15',
  sports: '17',
  travel: '19',
  gaming: '20',
  people: '22',
  comedy: '23',
  entertainment: '24',
  news: '25',
  howto: '26',
  education: '27',
  science: '28',
};
export const YT_CATEGORY_NAMES = Object.keys(YT_CATEGORIES) as [string, ...string[]];
export const YT_PRIVACY = ['private', 'unlisted', 'public'] as const;
export type YtPrivacy = (typeof YT_PRIVACY)[number];

export const TITLE_MAX = 100;
export const DESCRIPTION_MAX_BYTES = 5000;
export const TAGS_MAX_CHARS = 500;

export interface MetadataInput {
  title: string;
  description?: string;
  tags?: string[];
  category?: string;
  privacy?: YtPrivacy;
  madeForKids: boolean;
  /** Credits for free music/footage, appended to the description. */
  credits?: string;
  /** ISO time to publish a private video automatically (YouTube needs privacy "private" for that). */
  publishAt?: string;
  language?: string;
}

export interface CleanMetadata {
  snippet: {
    title: string;
    description: string;
    tags: string[];
    categoryId: string;
    defaultLanguage: string;
    defaultAudioLanguage: string;
  };
  status: {
    privacyStatus: YtPrivacy;
    selfDeclaredMadeForKids: boolean;
    publishAt?: string;
    embeddable: boolean;
  };
}

/** YouTube rejects angle brackets in titles, descriptions and tags. */
function noBrackets(s: string): string {
  return s.replace(/[<>]/g, '');
}

function utf8Bytes(s: string): number {
  return Buffer.byteLength(s, 'utf8');
}

/** Cuts a string to a byte budget without splitting a character. */
function cutToBytes(s: string, max: number): string {
  if (utf8Bytes(s) <= max) return s;
  const chars = Array.from(s);
  let out = '';
  for (const c of chars) {
    if (utf8Bytes(out + c) > max) break;
    out += c;
  }
  return out;
}

/** How YouTube counts the tag budget: tags with spaces get quotes, plus a comma between tags. */
export function tagsLength(tags: string[]): number {
  return tags.reduce((n, t, i) => n + t.length + (/\s/.test(t) ? 2 : 0) + (i > 0 ? 1 : 0), 0);
}

export function cleanTags(raw: string[] = []): { tags: string[]; dropped: string[] } {
  const seen = new Set<string>();
  const tags: string[] = [];
  const dropped: string[] = [];
  for (const r of raw) {
    const t = noBrackets(r).replace(/^#/, '').replace(/[,"]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!t) continue;
    const key = t.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    if (t.length > 100 || tagsLength([...tags, t]) > TAGS_MAX_CHARS) {
      dropped.push(t);
      continue;
    }
    tags.push(t);
  }
  return { tags, dropped };
}

/** Checks and tidies the details for videos.insert. Throws on what cannot be fixed (empty title). */
export function buildMetadata(input: MetadataInput): { metadata: CleanMetadata; warnings: string[] } {
  const warnings: string[] = [];
  let title = noBrackets(input.title).replace(/\s+/g, ' ').trim();
  if (!title) throw new Error('The title is empty.');
  if (Array.from(title).length > TITLE_MAX) {
    title = Array.from(title).slice(0, TITLE_MAX).join('').trim();
    warnings.push(`Title cut to ${TITLE_MAX} characters.`);
  }
  if (input.title !== title && /[<>]/.test(input.title)) warnings.push('Removed < and > (YouTube does not allow them).');

  let description = noBrackets(input.description ?? '').trim();
  const credits = noBrackets(input.credits ?? '').trim();
  if (credits) description = description ? `${description}\n\n${credits}` : credits;
  if (utf8Bytes(description) > DESCRIPTION_MAX_BYTES) {
    description = cutToBytes(description, DESCRIPTION_MAX_BYTES).trimEnd();
    warnings.push('Description cut to YouTube\'s 5000-byte limit.');
  }

  const { tags, dropped } = cleanTags(input.tags);
  if (dropped.length) warnings.push(`Tags left out to stay in YouTube's 500-character budget: ${dropped.join(', ')}.`);

  const categoryId = YT_CATEGORIES[input.category ?? 'people'] ?? '22';
  let privacy: YtPrivacy = input.privacy ?? 'private';
  let publishAt: string | undefined;
  if (input.publishAt) {
    const when = new Date(input.publishAt);
    if (Number.isNaN(when.getTime())) throw new Error(`publishAt "${input.publishAt}" is not a date and time.`);
    if (when.getTime() < Date.now() + 15 * 60_000) throw new Error('publishAt must be at least 15 minutes from now.');
    publishAt = when.toISOString();
    if (privacy !== 'private') warnings.push('A scheduled video is uploaded as private and goes public at publishAt.');
    privacy = 'private';
  }
  const lang = input.language ?? 'en';
  return {
    metadata: {
      snippet: { title, description, tags, categoryId, defaultLanguage: lang, defaultAudioLanguage: lang },
      status: { privacyStatus: privacy, selfDeclaredMadeForKids: input.madeForKids, embeddable: true, ...(publishAt ? { publishAt } : {}) },
    },
    warnings,
  };
}

export function watchUrl(videoId: string, short: boolean): string {
  return short ? `https://www.youtube.com/shorts/${videoId}` : `https://youtu.be/${videoId}`;
}
