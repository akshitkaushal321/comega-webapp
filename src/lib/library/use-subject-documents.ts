"use client";

/**
 * lib/library/use-subject-documents.ts
 *
 * Reads the Subject Library documents for ONE subject and re-reads them when
 * the Library announces a change (`comega_documents_updated` /
 * `comega_subjects_updated`).
 *
 * Implemented with useSyncExternalStore instead of an effect + setState so the
 * server render (empty list) and the client render stay consistent, and a fresh
 * upload becomes visible without a page reload.
 */

import { useCallback, useSyncExternalStore } from "react";
import type { StudyDocument } from "@/types";
import { getStoredDocuments } from "@/lib/subject-store";

const EMPTY_DOCUMENTS: StudyDocument[] = [];

// Last read, keyed by subject. React calls getSnapshot repeatedly and expects a
// stable reference until the store actually changes.
let cache: { subjectId: string; documents: StudyDocument[] } | null = null;

function readDocuments(subjectId: string): StudyDocument[] {
  if (cache?.subjectId === subjectId) return cache.documents;
  const documents = getStoredDocuments(subjectId);
  cache = { subjectId, documents };
  return documents;
}

export function useSubjectDocuments(subjectId: string): StudyDocument[] {
  const subscribe = useCallback((onStoreChange: () => void) => {
    if (typeof window === "undefined") return () => {};

    const handleChange = () => {
      cache = null;
      onStoreChange();
    };

    window.addEventListener("comega_documents_updated", handleChange);
    window.addEventListener("comega_subjects_updated", handleChange);

    return () => {
      window.removeEventListener("comega_documents_updated", handleChange);
      window.removeEventListener("comega_subjects_updated", handleChange);
    };
  }, []);

  const getSnapshot = useCallback(() => readDocuments(subjectId), [subjectId]);

  return useSyncExternalStore(subscribe, getSnapshot, () => EMPTY_DOCUMENTS);
}
