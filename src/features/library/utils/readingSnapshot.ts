import type { Book } from '@/types/book';
import type { Bookmark } from '@/features/reader/bookmarks/types';

/** What the reader did with a book; the rest comes back from the PDF itself. */
const FIELDS = [
  'title', 'fileTitle', 'author', 'series', 'genres', 'shelf', 'shelfRank',
  'intent', 'intentAt', 'currentPage', 'progress', 'openZoom', 'lastOpened',
] as const satisfies readonly (keyof Book)[];

export interface SavedReading {
  book: Partial<Pick<Book, (typeof FIELDS)[number]>>;
  bookmarks: Omit<Bookmark, 'id' | 'bookId'>[];
}

/** Every book's reading data by the PDF's hash, so re-importing that PDF finds it. */
export type ReadingSnapshot = Record<string, SavedReading>;

/**
 * The library's reading data over `saved`. Books missing from the library
 * keep their saved entry: missing may mean the phone cleared the app's storage.
 */
export function mergeSnapshot(saved: ReadingSnapshot, books: readonly Book[], bookmarks: readonly Bookmark[]): ReadingSnapshot {
  const next = { ...saved };
  for (const book of books) {
    next[book.hash] = {
      book: Object.fromEntries(FIELDS.filter((f) => book[f] !== undefined).map((f) => [f, book[f]])),
      bookmarks: bookmarks
        .filter((b) => b.bookId === book.id)
        .map(({ page, createdAt, label }) => ({ page, createdAt, label })),
    };
  }
  return next;
}
