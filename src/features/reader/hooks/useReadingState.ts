import { useCallback, useRef, useEffect } from 'react';
import { BookRepository } from '@/repositories/BookRepository';
import type { ReadingStateUpdate } from '@/repositories/BookRepository';
import { useToast } from '@/hooks/useToast';

/** Debounce delay in milliseconds. */
const DEBOUNCE_MS = 500;

/**
 * Hook to manage persisted reading state for a book.
 *
 * Responsibilities:
 * - Queue debounced updates for currentPage (500ms)
 * - Immediately persist lastOpened when requested
 * - Flush pending updates on visibilitychange and beforeunload
 *
 * This hook does NOT own the state values — it only handles persistence.
 * The actual state lives in useReader and its sub-hooks.
 *
 * @param bookId - The UUID of the book being read
 */
export function useReadingState(bookId: string | undefined) {
  const pendingUpdateRef = useRef<ReadingStateUpdate | null>(null);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isFlushingRef = useRef(false);
  /** One message per run of failed saves, not one per page turn. */
  const warnedRef = useRef(false);
  const { showToast } = useToast();

  /**
   * Persist the given update to IndexedDB immediately.
   */
  const persistUpdate = useCallback(async (update: ReadingStateUpdate): Promise<void> => {
    if (!bookId) return;
    await BookRepository.updateReadingState(bookId, update);
  }, [bookId]);

  /**
   * Immediately persist lastOpened timestamp.
   * Call this when the book is first opened.
   */
  const touchLastOpened = useCallback(async (): Promise<void> => {
    await persistUpdate({ lastOpened: Date.now() });
  }, [persistUpdate]);

  /**
   * Flush any pending update immediately.
   *
   * Race-safe: If updates are queued during an active flush,
   * they are captured and a follow-up flush is scheduled automatically.
   * A failed update is kept, and tried again on the next page turn or on leaving.
   */
  const flush = useCallback(async (): Promise<void> => {
    // Clear any pending debounce timer
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }

    // If a flush is already in progress, don't proceed.
    // The active flush will capture any pending updates and schedule a follow-up.
    if (isFlushingRef.current) return;

    // Snapshot and clear pending updates
    const pending = pendingUpdateRef.current;
    if (!pending) return;

    pendingUpdateRef.current = null;
    isFlushingRef.current = true;

    try {
      await persistUpdate(pending);
      warnedRef.current = false;
    } catch (err) {
      console.error('Saving the reading place failed:', err);
      pendingUpdateRef.current = Object.assign({}, pending, pendingUpdateRef.current); // newer pages win
      if (!warnedRef.current) {
        warnedRef.current = true;
        showToast({ type: 'error', title: "Couldn't save your page", message: 'Your phone may be out of space. Free some up, then turn a page.' });
      }
      return; // no follow-up now: it would fail again at once
    } finally {
      isFlushingRef.current = false;
    }

    // If new updates arrived during the flush, schedule another flush
    // Use queueMicrotask to avoid recursive call stack
    if (pendingUpdateRef.current !== null) {
      queueMicrotask(() => {
        void flush();
      });
    }
  }, [persistUpdate, showToast]);

  /**
   * Queue an update to be persisted after the debounce delay.
   * Multiple calls within the debounce window are merged.
   */
  const queueUpdate = useCallback((update: ReadingStateUpdate): void => {
    // Merge with any existing pending update
    pendingUpdateRef.current = {
      ...pendingUpdateRef.current,
      ...update,
    };

    // Clear existing timer
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    // Set new timer
    debounceTimerRef.current = setTimeout(() => {
      debounceTimerRef.current = null;
      void flush();
    }, DEBOUNCE_MS);
  }, [flush]);

  /**
   * Flush pending updates on page hide/unload to prevent data loss.
   */
  useEffect(() => {
    const handleVisibilityChange = (): void => {
      if (document.visibilityState === 'hidden') {
        void flush();
      }
    };

    const handleBeforeUnload = (): void => {
      void flush();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      // Flush any pending updates when the hook unmounts
      void flush();
    };
  }, [flush]);

  return {
    touchLastOpened,
    queueUpdate,
  };
}
