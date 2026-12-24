/**
 * Self-check for the reading backup. Run: node src/features/library/utils/readingSnapshot.check.ts
 */
import assert from 'node:assert/strict';
import { mergeSnapshot } from './readingSnapshot.ts';
import type { Book } from '@/types/book';
import type { Bookmark } from '@/features/reader/bookmarks/types';

const book = (id: string, extra: Partial<Book> = {}) =>
  ({ id, hash: `h-${id}`, title: id, thumbnail: 'data:big', fileSize: 9, progress: 0, ...extra }) as Book;
const mark = (bookId: string, page: number, label?: string) => ({ id: `${bookId}${page}`, bookId, page, createdAt: page, label }) as Bookmark;

const first = mergeSnapshot({}, [book('a', { currentPage: 7, progress: 70, shelf: 'ToG', shelfRank: 2 }), book('b')], [mark('a', 3, 'duel'), mark('b', 1)]);
assert.deepEqual(first['h-a'], {
  book: { title: 'a', shelf: 'ToG', shelfRank: 2, currentPage: 7, progress: 70 },
  bookmarks: [{ page: 3, createdAt: 3, label: 'duel' }],
}, 'reading data and own bookmarks only: no cover, ids or file details');

assert.deepEqual(mergeSnapshot(first, [], []), first, 'an emptied library never wipes the backup');

const later = mergeSnapshot(first, [book('a', { currentPage: 8, progress: 80 })], []);
assert.deepEqual(later['h-a'], { book: { title: 'a', currentPage: 8, progress: 80 }, bookmarks: [] }, 'a book in the library replaces its old entry');
assert.deepEqual(later['h-b'], first['h-b'], 'books not in the library keep theirs');

console.log('readingSnapshot: ok');
