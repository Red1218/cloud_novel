import { Preferences } from '@capacitor/preferences';
import { mergeSnapshot, type ReadingSnapshot, type SavedReading } from '@/features/library/utils/readingSnapshot';
import { getDB } from './db';

/**
 * A copy of the reading data (not the PDFs) in Android's own storage. The
 * library lives in the WebView's storage, which Android refuses to protect
 * from being cleared when the phone runs out of space.
 */
const KEY = 'reading-backup';

async function read(): Promise<ReadingSnapshot> {
  return JSON.parse((await Preferences.get({ key: KEY })).value ?? '{}') as ReadingSnapshot;
}

// One change at a time, so a save and a removal can't undo each other.
let queue: Promise<unknown> = Promise.resolve();
function update(change: (saved: ReadingSnapshot) => ReadingSnapshot | Promise<ReadingSnapshot>): Promise<void> {
  const run = queue.then(async () => {
    await Preferences.set({ key: KEY, value: JSON.stringify(await change(await read())) });
  });
  queue = run.catch((err) => console.error('Reading backup failed:', err));
  return queue as Promise<void>;
}

/** Saves every book's page, bookmarks and shelf. */
export const backUpReading = () =>
  update(async (saved) => {
    const db = await getDB();
    return mergeSnapshot(saved, await db.getAll('books'), await db.getAll('bookmarks'));
  });

/** The reader removed this book, so its reading data goes too. */
export const forgetReading = (hash: string) => update(({ [hash]: _, ...rest }) => rest);

/** What was saved for this PDF, if it was in the library before. */
export async function savedReading(hash: string): Promise<SavedReading | undefined> {
  try {
    return (await read())[hash];
  } catch (err) {
    console.error('Reading backup unreadable:', err); // the import still goes on
    return undefined;
  }
}
