import { getDB } from '@/services/db';
import { forgetReading } from '@/services/readingBackup';
import type { SavedReading } from '@/features/library/utils/readingSnapshot';
import type { Book, BookIntent, BookSeries, StoredBook } from '@/types/book';

/**
 * Update payload for reading state persistence.
 * All fields are optional — only provided fields will be updated.
 */
export interface ReadingStateUpdate {
  currentPage?: number;
  /** The book's own zoom; null clears it so the book fits the whole page. */
  openZoom?: number | null;
  lastOpened?: number;
}

/**
 * Collection fields a reader can change on a book. Omitted fields stay as
 * they are; `series: null` takes the book out of its series, `shelf: null`
 * puts it back on the default shelf and an empty `author` clears it.
 */
export interface CollectionsUpdate {
  /** A new title; trimmed, at most 200 characters, ignored when empty. */
  title?: string;
  author?: string;
  series?: BookSeries | null;
  genres?: string[];
  shelf?: string | null;
  /** Place on the shelf; null drops it (the book goes after the ranked ones). */
  shelfRank?: number | null;
  /** Up next or Not now; null clears the plan. */
  intent?: BookIntent | null;
}

/**
 * Repository for interacting with the books collection in IndexedDB.
 * Decouples the UI and domain logic from the specific storage mechanism.
 */
export const BookRepository = {
  /**
   * Retrieves all books, stripping out the raw PDF blob to keep memory usage low.
   * Returns domain `Book` objects.
   */
  async getAll(): Promise<Book[]> {
    const db = await getDB();
    const storedBooks = await db.getAll('books');

    // Map StoredBook -> Book (omitting the pdf blob)
    return storedBooks.map((stored) => {
      const { pdf, ...domainBook } = stored;
      return domainBook;
    });
  },

  /**
   * Retrieves a specific book by its hash using the 'by-hash' index.
   * Note: This returns a domain `Book`, not the `StoredBook`.
   */
  async getByHash(hash: string): Promise<Book | undefined> {
    const db = await getDB();
    const storedBook = await db.getFromIndex('books', 'by-hash', hash);
    if (!storedBook) return undefined;

    const { pdf, ...domainBook } = storedBook;
    return domainBook;
  },

  /**
   * Retrieves the full StoredBook (including the PDF blob) for reading by UUID.
   */
  async getStoredBookById(id: string): Promise<StoredBook | undefined> {
    const db = await getDB();
    return db.get('books', id);
  },

  /**
   * Persists a new StoredBook, with any bookmarks restored from the backup.
   */
  async save(book: StoredBook, bookmarks: SavedReading['bookmarks'] = []): Promise<void> {
    const db = await getDB();
    const tx = db.transaction(['books', 'bookmarks'], 'readwrite');
    await Promise.all([
      tx.objectStore('books').put(book),
      ...bookmarks.map((b) => tx.objectStore('bookmarks').put({ ...b, id: crypto.randomUUID(), bookId: book.id })),
      tx.done,
    ]);
  },

  /**
   * Partially updates the reading state fields of a book.
   * Only updates the fields provided in the update object.
   *
   * IMPORTANT: progress is ALWAYS derived from currentPage / pageCount.
   * It must NEVER be written independently. When currentPage changes,
   * progress is automatically recalculated.
   *
   * currentPage is clamped to valid range: 1 <= currentPage <= pageCount.
   *
   * Only writes to IndexedDB if at least one field actually changed.
   *
   * @param id - The UUID of the book to update
   * @param update - Partial reading state to persist
   */
  async updateReadingState(id: string, update: ReadingStateUpdate): Promise<void> {
    const db = await getDB();
    // Read and write in one transaction, so a save landing at the same moment
    // (e.g. the page-progress save and "Use 140%") waits instead of overwriting.
    const tx = db.transaction('books', 'readwrite');

    // Get the existing book
    const book = await tx.store.get(id);
    if (!book) {
      // Book no longer exists — not an exceptional condition for persistence
      return;
    }

    // Protect against corrupted pageCount (must be at least 1)
    const safePageCount = Math.max(1, book.pageCount);

    let changed = false;

    // Apply updates with change detection
    if (update.currentPage !== undefined) {
      // Clamp currentPage to valid range: 1 <= currentPage <= safePageCount
      const clampedPage = Math.min(Math.max(1, update.currentPage), safePageCount);

      if (book.currentPage !== clampedPage) {
        book.currentPage = clampedPage;
        // Derive progress from currentPage / safePageCount
        // Ensure progress is between 0 and 100
        const rawProgress = (clampedPage / safePageCount) * 100;
        book.progress = Math.min(100, Math.max(0, rawProgress));
        changed = true;
        // A finished book is no longer up next.
        if (book.progress >= 100 && book.intent === 'next') {
          book.intent = undefined;
          book.intentAt = undefined;
        }
      }
    }

    if (update.openZoom !== undefined && book.openZoom !== (update.openZoom ?? undefined)) {
      book.openZoom = update.openZoom ?? undefined;
      changed = true;
    }

    if (update.lastOpened !== undefined && book.lastOpened !== update.lastOpened) {
      book.lastOpened = update.lastOpened;
      changed = true;
      // Opening a set-aside book brings it back.
      if (book.intent === 'later') {
        book.intent = undefined;
        book.intentAt = undefined;
      }
    }

    // Only write to IndexedDB if something actually changed
    if (changed) {
      await tx.store.put(book);
    }
    await tx.done;
  },

  /** Deletes a book, its PDF and its bookmarks from this device. */
  async remove(id: string): Promise<void> {
    const db = await getDB();
    const tx = db.transaction(['books', 'bookmarks'], 'readwrite');
    const hash = (await tx.objectStore('books').get(id))?.hash;
    const bookmarks = await tx.objectStore('bookmarks').index('by-bookId').getAllKeys(id);
    await Promise.all([
      tx.objectStore('books').delete(id),
      ...bookmarks.map((key) => tx.objectStore('bookmarks').delete(key)),
      tx.done,
    ]);
    if (hash) await forgetReading(hash);
  },

  /**
   * Sets a book's author, series, genres and shelf (the fields collections are
   * built from). Names are trimmed; genres are de-duplicated.
   */
  async updateCollections(id: string, update: CollectionsUpdate): Promise<void> {
    const db = await getDB();
    const tx = db.transaction('books', 'readwrite'); // one step: see updateReadingState
    const book = await tx.store.get(id);
    if (!book) return;

    const title = update.title?.trim().slice(0, 200);
    if (title && title !== book.title) {
      book.fileTitle ??= book.title;
      book.title = title;
    }
    if (update.author !== undefined) {
      book.author = update.author.trim() || undefined;
    }
    if (update.series !== undefined) {
      const name = update.series?.name.trim();
      book.series = update.series && name
        ? { name, number: Math.max(1, Math.round(update.series.number)) }
        : undefined;
    }
    if (update.genres !== undefined) {
      const genres = [...new Set(update.genres.map((g) => g.trim()).filter(Boolean))];
      book.genres = genres.length > 0 ? genres : undefined;
    }
    if (update.shelf !== undefined) {
      book.shelf = update.shelf?.trim() || undefined;
    }
    if (update.shelfRank !== undefined) {
      book.shelfRank = update.shelfRank ?? undefined;
    }
    if (update.intent !== undefined && update.intent !== (book.intent ?? null)) {
      book.intent = update.intent ?? undefined;
      book.intentAt = update.intent ? Date.now() : undefined;
    }

    await tx.store.put(book);
    await tx.done;
  },
};
