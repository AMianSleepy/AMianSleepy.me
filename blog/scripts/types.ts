export interface TocItem {
  level: number;
  text: string;
  id: string;
}

export interface RelatedPostRef {
  slug: string;
  title: string;
  url: string;
  dateDisplay: string;
  category: string;
}

export interface PostNavRef {
  slug: string;
  title: string;
  url: string;
}

export interface TaxonomyCount {
  name: string;
  count: number;
}

export interface FrontmatterData {
  title?: unknown;
  date?: unknown;
  updated?: unknown;
  slug?: unknown;
  category?: unknown;
  categories?: unknown;
  tags?: unknown;
  excerpt?: unknown;
  description?: unknown;
  summary?: unknown;
  cover?: unknown;
  image?: unknown;
  draft?: unknown;
  pinned?: unknown;
  pin?: unknown;
  featured?: unknown;
  unlisted?: unknown;
  hidden?: unknown;
  status?: unknown;
  series?: unknown;
  author?: unknown;
  comments?: unknown;
  [key: string]: unknown;
}

export interface PublicPostMeta {
  slug: string;
  title: string;
  url: string;
  dataUrl: string;
  rawUrl: string;
  date: string;
  dateDisplay: string;
  updated: string;
  updatedDisplay: string;
  category: string;
  tags: string[];
  excerpt: string;
  cover: string | null;
  pinned: boolean;
  featured: boolean;
  comments: boolean;
  status: string | null;
  series: string | null;
  author: string;
  wordCount: number;
  readingTimeMinutes: number;
  hasDemo: boolean;
  toc: TocItem[];
  related: RelatedPostRef[];
}

export interface PostRecord extends PublicPostMeta {
  relPath: string;
  postDir: string;
  isBundle: boolean;
  unlisted: boolean;
  html: string;
  rawMarkdown: string;
}

export interface PostDataPayload extends PublicPostMeta {
  unlisted: boolean;
  html: string;
  prev: PostNavRef | null;
  next: PostNavRef | null;
}

export interface PostsIndexPayload {
  generatedAt: string;
  site: {
    title: string;
    url: string;
    blogUrl: string;
    llmsUrl: string;
    feedUrl: string;
  };
  count: number;
  categories: TaxonomyCount[];
  tags: TaxonomyCount[];
  posts: PublicPostMeta[];
}

export interface WarningTracker {
  warn(message: string): void;
  count(): number;
}

export interface AssetResolver {
  resolve(rawUrl: string): string;
  hasDemo(): boolean;
}
