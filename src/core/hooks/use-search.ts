'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import type { SearchSuggestions } from 'brainerce';
import { getClient } from '@/core/lib/brainerce';
import { clampSearchQuery } from '@/core/lib/search-query';

const DEBOUNCE_MS = 300;
const MIN_QUERY_LENGTH = 2;
const SUGGESTION_LIMIT = 5;

interface UseSearchResult {
  suggestions: SearchSuggestions | null;
  loading: boolean;
}

export function useSearch(query: string): UseSearchResult {
  const [suggestions, setSuggestions] = useState<SearchSuggestions | null>(null);
  const [loading, setLoading] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Which request the panel is waiting for. `getSearchSuggestions` takes no AbortSignal, so an
  // in-flight request cannot be cancelled; instead only the NEWEST one may write its answer (S4-07:
  // typing "sh" then "shoe" on a slow connection showed the "sh" result after the "shoe" one).
  const latestRequest = useRef(0);

  const fetchSuggestions = useCallback(async (searchQuery: string) => {
    const requestId = ++latestRequest.current;

    try {
      setLoading(true);
      const client = getClient();
      const result = await client.getSearchSuggestions(searchQuery, SUGGESTION_LIMIT);
      if (requestId === latestRequest.current) setSuggestions(result);
    } catch {
      // Silently ignore errors (network issue); a newer request owns the panel now
      if (requestId === latestRequest.current) setSuggestions(null);
    } finally {
      if (requestId === latestRequest.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Clear previous debounce
    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }

    // Clear suggestions if query is too short
    if (!query || query.trim().length < MIN_QUERY_LENGTH) {
      // An answer still on its way belongs to a query that is gone
      latestRequest.current++;
      setSuggestions(null);
      setLoading(false);
      return;
    }

    // Debounce the search. The text is cut before it leaves the browser (CF-084): the API ran a
    // multi-column match over whatever it was sent, 4000 characters included.
    debounceRef.current = setTimeout(() => {
      fetchSuggestions(clampSearchQuery(query.trim()));
    }, DEBOUNCE_MS);

    return () => {
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
      }
    };
  }, [query, fetchSuggestions]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      latestRequest.current++;
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
      }
    };
  }, []);

  return { suggestions, loading };
}
