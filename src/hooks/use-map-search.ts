import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard } from 'react-native';

import {
  AREA_FILTER_ALL,
  DEFAULT_MAP_CENTER,
  INITIAL_USER_ZOOM,
  LOCATE_CENTER_ZOOM,
  SEARCH_FIT_MAX_ZOOM,
  SEARCH_FIT_PADDING,
  SPOT_FOCUS_ZOOM,
} from '@/constants/map';
import { useI18n } from '@/i18n';
import { resolveSearchTermToJa } from '@/i18n/catalog';
import { computeSpotsBounds } from '@/lib/geo';
import {
  filterSpotsByArea,
  findRegisteredPins,
  getAreaFilterOptions,
  matchPinFromExternalResult,
  searchExternalPlaces,
} from '@/lib/map-search';
import type {
  Coordinates,
  MapCameraFocusTarget,
  MapSpot,
  MapViewport,
} from '@/types/map';

export interface UseMapSearchParams {
  spots: readonly MapSpot[];
  isLoadingSpots: boolean;
  selectedSpotId: number | null;
  userLocation: Coordinates | null;
  getActiveViewport: () => Promise<MapViewport>;
  onSelectSpotId: (spotId: number | null) => void;
  onSetFocusTarget: (target: MapCameraFocusTarget) => void;
  onSearchMatched?: (primarySpot: MapSpot) => void;
  onClearRoute?: () => void;
}

export interface UseMapSearchResult {
  keyword: string;
  activeAreaFilter: string;
  areaCategories: string[];
  areaFilteredSpots: MapSpot[];
  listSpots: MapSpot[];
  matchedSpotIds: ReadonlySet<number> | null;
  isListOpen: boolean;
  isSearching: boolean;
  statusText: string;
  onChangeKeyword: (text: string) => void;
  onClearKeyword: () => void;
  onSubmitSearch: () => void;
  onSelectAreaFilter: (area: string) => void;
  onToggleListOpen: () => void;
  onSelectNearbySpot: (spot: MapSpot) => void;
  resetAreaFilterForExternalJump: () => void;
}

type NoResultState =
  | { kind: 'generic'; keyword: string }
  | { kind: 'category'; category: string; keyword: string }
  | null;

/**
 * Encapsulates all Web `.search-panel` search, area-filtering, Nominatim fallback,
 * return-view save/restore, and expand/collapse semantics strictly against the
 * client-held `spots` from `useMapSpots` (zero backend API calls).
 */
export function useMapSearch({
  spots,
  isLoadingSpots,
  selectedSpotId,
  userLocation,
  getActiveViewport,
  onSelectSpotId,
  onSetFocusTarget,
  onSearchMatched,
  onClearRoute,
}: UseMapSearchParams): UseMapSearchResult {
  const { t, localizeTerm } = useI18n();

  const [keyword, setKeyword] = useState<string>('');
  const [activeAreaFilter, setActiveAreaFilter] = useState<string>(AREA_FILTER_ALL);
  // Default collapsed (`isSearchOnly = true` in map.js:3552).
  const [isListOpen, setIsListOpen] = useState<boolean>(false);
  const [matchedSpotIds, setMatchedSpotIds] = useState<ReadonlySet<number> | null>(null);
  const [submittedKeyword, setSubmittedKeyword] = useState<string>('');
  const [isSearching, setIsSearching] = useState<boolean>(false);
  const [searchingKeyword, setSearchingKeyword] = useState<string>('');
  const [noResultState, setNoResultState] = useState<NoResultState>(null);
  const [externalSearchError, setExternalSearchError] = useState<boolean>(false);

  const requestSeqRef = useRef<number>(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const searchReturnViewRef = useRef<MapViewport | null>(null);
  const focusSeqRef = useRef<number>(0);

  const nextFocusKey = useCallback((prefix: string) => {
    focusSeqRef.current += 1;
    return `${prefix}:${Date.now()}:${focusSeqRef.current}`;
  }, []);

  const cancelInFlightExternalSearch = useCallback(() => {
    requestSeqRef.current += 1;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setIsSearching(false);
    setSearchingKeyword('');
  }, []);

  useEffect(() => {
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }
    };
  }, []);

  const areaCategories = useMemo(() => getAreaFilterOptions(spots), [spots]);

  const areaFilteredSpots = useMemo(
    () => filterSpotsByArea(spots, activeAreaFilter),
    [spots, activeAreaFilter]
  );

  const listSpots = useMemo(() => {
    if (externalSearchError) return [];
    if (matchedSpotIds === null) return areaFilteredSpots;
    return areaFilteredSpots.filter((spot) => matchedSpotIds.has(spot.spotId));
  }, [areaFilteredSpots, externalSearchError, matchedSpotIds]);

  const fitCameraToSpots = useCallback(
    (targetSpots: readonly MapSpot[], keyPrefix: string) => {
      if (targetSpots.length === 0) return;
      if (targetSpots.length === 1) {
        const only = targetSpots[0];
        onSetFocusTarget({
          lat: only.latitude,
          lng: only.longitude,
          zoom: SEARCH_FIT_MAX_ZOOM,
          key: nextFocusKey(keyPrefix),
        });
        return;
      }
      const bounds = computeSpotsBounds(targetSpots);
      const first = targetSpots[0];
      if (bounds) {
        onSetFocusTarget({
          lat: first.latitude,
          lng: first.longitude,
          bounds,
          maxZoom: SEARCH_FIT_MAX_ZOOM,
          padding: SEARCH_FIT_PADDING,
          key: nextFocusKey(keyPrefix),
        });
      }
    },
    [nextFocusKey, onSetFocusTarget]
  );

  const restoreSearchReturnView = useCallback(() => {
    const saved = searchReturnViewRef.current;
    if (!saved) return;
    searchReturnViewRef.current = null;
    onSetFocusTarget({
      lat: saved.center[1],
      lng: saved.center[0],
      zoom: saved.zoom,
      key: nextFocusKey('search-return'),
    });
  }, [nextFocusKey, onSetFocusTarget]);

  const executeSearch = useCallback(
    async (rawKeyword: string, areaFilter: string, isSearchSubmit: boolean) => {
      const trimmed = rawKeyword.trim();
      if (!trimmed) return;

      cancelInFlightExternalSearch();
      const thisRequest = requestSeqRef.current;

      setNoResultState(null);
      setExternalSearchError(false);

      const candidateSpots = filterSpotsByArea(spots, areaFilter);
      const searchQ = resolveSearchTermToJa(trimmed);

      let matches = findRegisteredPins(trimmed, candidateSpots);
      if (matches.length === 0 && searchQ && searchQ !== trimmed) {
        matches = findRegisteredPins(searchQ, candidateSpots);
      }

      const matchedIdSet = new Set<number>(matches.map((s) => s.spotId));

      // Fallback to Nominatim external search matching Web map.js:2894-2916.
      if (matchedIdSet.size === 0) {
        const controller = new AbortController();
        abortControllerRef.current = controller;
        setIsSearching(true);
        setSearchingKeyword(trimmed);

        try {
          const externalResults = await searchExternalPlaces(
            searchQ || trimmed,
            controller.signal
          );
          if (thisRequest !== requestSeqRef.current) return;

          for (const extItem of externalResults) {
            const matchedPin = matchPinFromExternalResult(extItem, candidateSpots);
            if (matchedPin) {
              matchedIdSet.add(matchedPin.spotId);
            }
          }
        } catch (err) {
          if (
            thisRequest !== requestSeqRef.current ||
            (err instanceof Error && err.name === 'AbortError')
          ) {
            return;
          }
          setIsSearching(false);
          setSearchingKeyword('');
          setExternalSearchError(true);
          setMatchedSpotIds(new Set());
          setSubmittedKeyword(trimmed);
          setIsListOpen(true);
          return;
        } finally {
          if (thisRequest === requestSeqRef.current) {
            setIsSearching(false);
            setSearchingKeyword('');
            if (abortControllerRef.current === controller) {
              abortControllerRef.current = null;
            }
          }
        }
      }

      if (thisRequest !== requestSeqRef.current) return;

      const matchedSpots = candidateSpots.filter((s) => matchedIdSet.has(s.spotId));

      // 0-result handling reproducing Web map.js:2927-2989 (Issue #198 & Issue #269).
      if (matchedSpots.length === 0) {
        onSelectSpotId(null);
        onClearRoute?.();
        setMatchedSpotIds(null);
        setSubmittedKeyword('');

        const isCategoryFilteredZero = areaFilter !== AREA_FILTER_ALL;
        if (!isCategoryFilteredZero) {
          setKeyword('');
          searchReturnViewRef.current = null;
          if (userLocation) {
            onSetFocusTarget({
              lat: userLocation.lat,
              lng: userLocation.lng,
              zoom: LOCATE_CENTER_ZOOM,
              key: nextFocusKey('search-zero-user'),
            });
          } else {
            onSetFocusTarget({
              lat: DEFAULT_MAP_CENTER[1],
              lng: DEFAULT_MAP_CENTER[0],
              zoom: INITIAL_USER_ZOOM,
              key: nextFocusKey('search-zero-default'),
            });
          }
          setNoResultState({ kind: 'generic', keyword: trimmed });
        } else {
          setNoResultState({
            kind: 'category',
            category: areaFilter,
            keyword: trimmed,
          });
        }

        // Open list panel so the user can see the 0-result status message (Issue #198).
        setIsListOpen(true);
        return;
      }

      setMatchedSpotIds(matchedIdSet);
      setSubmittedKeyword(trimmed);

      if (isSearchSubmit) {
        const primaryMatch = matchedSpots[0];
        onSelectSpotId(primaryMatch.spotId);
        fitCameraToSpots(matchedSpots, 'search-match');
        onSearchMatched?.(primaryMatch);
      }
    },
    [
      cancelInFlightExternalSearch,
      fitCameraToSpots,
      nextFocusKey,
      onClearRoute,
      onSearchMatched,
      onSelectSpotId,
      onSetFocusTarget,
      spots,
      userLocation,
    ]
  );

  const onSubmitSearch = useCallback(() => {
    const trimmed = keyword.trim();
    if (!trimmed) return;
    Keyboard.dismiss();

    void (async () => {
      // Save return view once before first search submit (map.js:1650-1659, 3111).
      if (searchReturnViewRef.current === null) {
        try {
          searchReturnViewRef.current = await getActiveViewport();
        } catch {
          // Non-fatal if native map view is not ready yet.
        }
      }
      await executeSearch(trimmed, activeAreaFilter, true);
    })();
  }, [activeAreaFilter, executeSearch, getActiveViewport, keyword]);

  const clearActiveSearchState = useCallback(() => {
    cancelInFlightExternalSearch();
    setMatchedSpotIds(null);
    setSubmittedKeyword('');
    setExternalSearchError(false);
    onSelectSpotId(null);
    onClearRoute?.();
    restoreSearchReturnView();
  }, [cancelInFlightExternalSearch, onClearRoute, onSelectSpotId, restoreSearchReturnView]);

  const onChangeKeyword = useCallback(
    (nextText: string) => {
      setKeyword(nextText);
      if (nextText.trim() === '') {
        clearActiveSearchState();
      }
    },
    [clearActiveSearchState]
  );

  const onClearKeyword = useCallback(() => {
    setKeyword('');
    clearActiveSearchState();
  }, [clearActiveSearchState]);

  const onSelectAreaFilter = useCallback(
    (nextArea: string) => {
      cancelInFlightExternalSearch();
      setNoResultState(null);
      setExternalSearchError(false);
      setActiveAreaFilter(nextArea);

      const trimmed = keyword.trim();
      if (trimmed.length > 0) {
        void executeSearch(trimmed, nextArea, false);
        return;
      }

      setMatchedSpotIds(null);
      setSubmittedKeyword('');

      const nextAreaSpots = filterSpotsByArea(spots, nextArea);
      if (
        selectedSpotId !== null &&
        !nextAreaSpots.some((s) => s.spotId === selectedSpotId)
      ) {
        onSelectSpotId(null);
      }

      if (nextArea !== AREA_FILTER_ALL && nextAreaSpots.length > 0) {
        fitCameraToSpots(nextAreaSpots, 'area-fit');
      }
    },
    [
      cancelInFlightExternalSearch,
      executeSearch,
      fitCameraToSpots,
      keyword,
      onSelectSpotId,
      selectedSpotId,
      spots,
    ]
  );

  const onToggleListOpen = useCallback(() => {
    // Only toggles the list visibility; keeps any open SpotCard untouched (Issue #199).
    setIsListOpen((prev) => !prev);
  }, []);

  const onSelectNearbySpot = useCallback(
    (spot: MapSpot) => {
      Keyboard.dismiss();
      // Collapse list before opening SpotCard so the list does not cover it (Issue #199).
      setIsListOpen(false);
      // Reuse the exact same pin-selection + camera-focus path used for pin taps & jumps.
      onSelectSpotId(spot.spotId);
      onSetFocusTarget({
        lat: spot.latitude,
        lng: spot.longitude,
        zoom: SPOT_FOCUS_ZOOM,
        key: nextFocusKey(`nearby-${spot.spotId}`),
      });
    },
    [nextFocusKey, onSelectSpotId, onSetFocusTarget]
  );

  const resetAreaFilterForExternalJump = useCallback(() => {
    setActiveAreaFilter(AREA_FILTER_ALL);
    setMatchedSpotIds(null);
    setSubmittedKeyword('');
    setNoResultState(null);
    setExternalSearchError(false);
  }, []);

  const statusText = useMemo(() => {
    if (isSearching && searchingKeyword) {
      return t('mapSearch.statusSearching', { keyword: searchingKeyword });
    }
    if (externalSearchError) {
      return t('mapSearch.statusExternalError');
    }
    if (noResultState) {
      if (noResultState.kind === 'category') {
        return t('mapSearch.statusNoResultInCategory', {
          category: localizeTerm(noResultState.category),
          keyword: noResultState.keyword,
        });
      }
      return t('mapSearch.statusNoResult', { keyword: noResultState.keyword });
    }
    if (matchedSpotIds !== null && submittedKeyword) {
      return t('mapSearch.statusMatched', {
        keyword: submittedKeyword,
        count: listSpots.length,
      });
    }
    if (isLoadingSpots && spots.length === 0) {
      return t('mapSearch.statusLoading');
    }
    if (areaFilteredSpots.length > 0) {
      return t('mapSearch.statusShowingCount', { count: areaFilteredSpots.length });
    }
    return t('mapSearch.statusEmpty');
  }, [
    areaFilteredSpots.length,
    externalSearchError,
    isLoadingSpots,
    isSearching,
    listSpots.length,
    localizeTerm,
    matchedSpotIds,
    noResultState,
    searchingKeyword,
    spots.length,
    submittedKeyword,
    t,
  ]);

  return {
    keyword,
    activeAreaFilter,
    areaCategories,
    areaFilteredSpots,
    listSpots,
    matchedSpotIds,
    isListOpen,
    isSearching,
    statusText,
    onChangeKeyword,
    onClearKeyword,
    onSubmitSearch,
    onSelectAreaFilter,
    onToggleListOpen,
    onSelectNearbySpot,
    resetAreaFilterForExternalJump,
  };
}
