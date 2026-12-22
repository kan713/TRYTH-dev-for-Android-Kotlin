import { useRouter } from 'expo-router';
import { memo, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  useColorScheme,
  View,
} from 'react-native';

import {
  useDebugAvatarList,
  useDebugChangeNickname,
  useDebugClearMockLocation,
  useDebugGrantAllParts,
  useDebugGrantAllStamps,
  useDebugGrantCoinDelta,
  useDebugGrantItem,
  useDebugGrantPart,
  useDebugGrantStamp,
  useDebugGrantXpDelta,
  useDebugItemsList,
  useDebugResetAchievements,
  useDebugResetFirstClear,
  useDebugResetPlayData,
  useDebugResetQuizHistory,
  useDebugSetMockLocation,
  useDebugSetXpLevel,
  useDebugStampMaster,
} from '@/hooks/use-debug';
import { useI18n } from '@/i18n';
import { AVATAR_SLOT_DEFINITIONS, getAvatarSlotLabel } from '@/lib/avatar-api';
import { isStoreBuild } from '@/lib/build-channel';
import {
  DEBUG_PLAY_DATA_RESET_CONFIRM,
  type DebugActionFailure,
  type DebugGrantAction,
  type DebugStateRegisteredResponse,
} from '@/lib/debug-api';
import { normalizeSearchText } from '@/lib/stamps-api';
import type { AvatarPartItem, AvatarSlotKey } from '@/types/avatar';
import type { StampMasterApiItem } from '@/types/stamps';

export interface DebugPanelSectionProps {
  state: DebugStateRegisteredResponse;
}

type SectionKey = 'location' | 'stamps' | 'xpCoin' | 'items' | 'parts' | 'account' | 'reset';

interface FeedbackState {
  kind: 'success' | 'error';
  message: string;
}

type ResetConfirmKind = 'quiz_spot' | 'quiz_all' | 'first_clear' | 'achievements';

const LIST_PAGE_SIZE = 15;
const MAX_XP_COIN_STEP = 1_000_000_000;
const MAX_ITEM_QTY = 9_999;

function parsePositiveInt(raw: string, max: number): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const num = Number(trimmed);
  if (!Number.isSafeInteger(num) || num < 1 || num > max) return null;
  return num;
}

function parseFiniteCoord(raw: string, min: number, max: number): number | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num < min || num > max) return null;
  return num;
}

function tokenizeQuery(query: string): string[] {
  const normalized = normalizeSearchText(query).trim();
  return normalized ? normalized.split(/[\s\u3000]+/).filter(Boolean) : [];
}

function filterSpotMasterList(
  spots: readonly StampMasterApiItem[],
  query: string
): StampMasterApiItem[] {
  const tokens = tokenizeQuery(query);
  if (tokens.length === 0) return [...spots];
  return spots.filter((spot) => {
    const haystack = normalizeSearchText(
      [
        String(spot.id),
        spot.name,
        spot.prefecture,
        spot.city,
        spot.short_area,
        spot.stamp_category ?? '',
        spot.tags,
      ].join(' ')
    );
    return tokens.every((token) => haystack.includes(token));
  });
}

function formatErrorOutcome(
  outcome: DebugActionFailure | undefined,
  fallback: string
): string {
  return outcome?.message?.trim() ? outcome.message : fallback;
}

/**
 * Staging-only My Page debug operation panels (Slice 2):
 * Rendered only when `state.registered && state.on && !isStoreBuild()`.
 */
export const DebugPanelSection = memo(function DebugPanelSection({
  state,
}: DebugPanelSectionProps) {
  const router = useRouter();
  const isDark = useColorScheme() === 'dark';
  const { t, lang, localeTag } = useI18n();
  const storeBuild = isStoreBuild();
  const panelEnabled = !storeBuild && state.registered && state.on;

  const palette = useMemo(
    () => ({
      cardBg: isDark ? '#1E293B' : '#FFFFFF',
      cardBorder: isDark ? '#334155' : '#F1F5F9',
      subCardBg: isDark ? '#0F172A' : '#F8FAFC',
      borderLight: isDark ? '#334155' : '#E2E8F0',
      textMain: isDark ? '#F1F5F9' : '#0B1C30',
      textSub: isDark ? '#94A3B8' : '#45464E',
      inputBg: isDark ? '#0F172A' : '#F8FAFC',
      inputBorder: isDark ? '#475569' : '#CBD5E1',
      placeholderText: isDark ? '#94A3B8' : '#64748B',
      primary: isDark ? '#3B82F6' : '#0051D5',
      primarySoftBg: isDark ? 'rgba(59, 130, 246, 0.16)' : '#EFF6FF',
      primarySoftBorder: isDark ? '#2563EB' : '#BFDBFE',
      primarySoftText: isDark ? '#93C5FD' : '#1D4ED8',
      successBg: isDark ? 'rgba(16, 185, 129, 0.15)' : '#ECFDF5',
      successBorder: isDark ? '#059669' : '#A7F3D0',
      successText: isDark ? '#6EE7B7' : '#047857',
      warnBg: isDark ? 'rgba(245, 158, 11, 0.16)' : '#FFFBEB',
      warnBorder: isDark ? '#D97706' : '#FDE68A',
      warnText: isDark ? '#FCD34D' : '#92400E',
      dangerBg: isDark ? '#450A0A' : '#FEF2F2',
      dangerBorder: isDark ? '#B91C1C' : '#FCA5A5',
      dangerText: isDark ? '#FCA5A5' : '#B91C1C',
      dangerSolid: '#DC2626',
      neutralBtnBg: isDark ? '#1E293B' : '#FFFFFF',
      neutralBtnBorder: isDark ? '#475569' : '#CBD5E1',
      pillBg: isDark ? '#334155' : '#E2E8F0',
    }),
    [isDark]
  );

  // Master / domain data queries (double-guarded in hooks with !isStoreBuild())
  const spotsQuery = useDebugStampMaster(panelEnabled);
  const itemsQuery = useDebugItemsList(panelEnabled);
  const avatarQuery = useDebugAvatarList(panelEnabled);

  // Mutations
  const setMockLocMut = useDebugSetMockLocation();
  const clearMockLocMut = useDebugClearMockLocation();
  const grantStampMut = useDebugGrantStamp();
  const grantAllStampsMut = useDebugGrantAllStamps();
  const grantXpDeltaMut = useDebugGrantXpDelta();
  const setXpLevelMut = useDebugSetXpLevel();
  const grantCoinDeltaMut = useDebugGrantCoinDelta();
  const grantItemMut = useDebugGrantItem();
  const grantPartMut = useDebugGrantPart();
  const grantAllPartsMut = useDebugGrantAllParts();
  const resetQuizMut = useDebugResetQuizHistory();
  const resetFirstClearMut = useDebugResetFirstClear();
  const resetAchievementsMut = useDebugResetAchievements();
  const resetPlayDataMut = useDebugResetPlayData();

  const changeNicknameMut = useDebugChangeNickname();
  const isMutating =
    changeNicknameMut.isPending ||
    setMockLocMut.isPending ||
    clearMockLocMut.isPending ||
    grantStampMut.isPending ||
    grantAllStampsMut.isPending ||
    grantXpDeltaMut.isPending ||
    setXpLevelMut.isPending ||
    grantCoinDeltaMut.isPending ||
    grantItemMut.isPending ||
    grantPartMut.isPending ||
    grantAllPartsMut.isPending ||
    resetQuizMut.isPending ||
    resetFirstClearMut.isPending ||
    resetAchievementsMut.isPending ||
    resetPlayDataMut.isPending;

  // Accordion state (Location starts open)
  const [openSections, setOpenSections] = useState<Record<SectionKey, boolean>>({
    location: true,
    stamps: false,
    xpCoin: false,
    items: false,
    parts: false,
    account: false,
    reset: false,
  });

  // Per-section feedback
  const [feedbackBySection, setFeedbackBySection] = useState<
    Partial<Record<SectionKey, FeedbackState | null>>
  >({});

  // Section 1: Location Mock
  const [latInput, setLatInput] = useState(() =>
    state.mock_location ? String(state.mock_location.lat) : ''
  );
  const [lngInput, setLngInput] = useState(() =>
    state.mock_location ? String(state.mock_location.lng) : ''
  );
  const [locSearch, setLocSearch] = useState('');
  const [locVisibleCount, setLocVisibleCount] = useState(LIST_PAGE_SIZE);

  // Section 3: Stamps
  const [stampSearch, setStampSearch] = useState('');
  const [stampVisibleCount, setStampVisibleCount] = useState(LIST_PAGE_SIZE);
  const [confirmStampBulk, setConfirmStampBulk] = useState<DebugGrantAction | null>(null);

  // Section 4: XP / Coins
  const [xpInput, setXpInput] = useState('100');
  const [levelInput, setLevelInput] = useState(() => String(state.progress.level));
  const [coinInput, setCoinInput] = useState('100');

  // Section 5: Items
  const [itemQtyByCode, setItemQtyByCode] = useState<Record<string, string>>({});

  // Section 6: Avatar Parts
  const [partSearch, setPartSearch] = useState('');
  const [confirmPartBulk, setConfirmPartBulk] = useState<DebugGrantAction | null>(null);

  const [nickname, setNickname] = useState('');
  const nicknameDisabled = isMutating || !nickname.trim();

  // Section 7: Reset
  const [resetSpotSearch, setResetSpotSearch] = useState('');
  const [resetSpotVisibleCount, setResetSpotVisibleCount] = useState(LIST_PAGE_SIZE);
  const [selectedResetSpot, setSelectedResetSpot] = useState<{
    id: number;
    name: string;
  } | null>(null);
  const [pendingResetConfirm, setPendingResetConfirm] = useState<ResetConfirmKind | null>(null);
  const [isPlayDataOpen, setIsPlayDataOpen] = useState(false);
  const [playDataKeyword, setPlayDataKeyword] = useState('');

  const allSpots = useMemo(() => spotsQuery.data ?? [], [spotsQuery.data]);
  const ownedSpotIds = useMemo(
    () => new Set<number>(state.badges.spot_ids),
    [state.badges.spot_ids]
  );

  const filteredLocSpots = useMemo(
    () => filterSpotMasterList(allSpots, locSearch),
    [allSpots, locSearch]
  );
  const filteredStampSpots = useMemo(
    () => filterSpotMasterList(allSpots, stampSearch),
    [allSpots, stampSearch]
  );
  const filteredResetSpots = useMemo(
    () => filterSpotMasterList(allSpots, resetSpotSearch),
    [allSpots, resetSpotSearch]
  );

  const filteredPartGroups = useMemo(() => {
    const data = avatarQuery.data;
    if (!data || !data.loggedIn) return [];
    const tokens = tokenizeQuery(partSearch);

    return AVATAR_SLOT_DEFINITIONS.map((slotDef) => {
      const slotLabel = getAvatarSlotLabel(slotDef.key, lang);
      const list = data.slots[slotDef.key] ?? [];
      const matched =
        tokens.length === 0
          ? list
          : list.filter((part) => {
              const haystack = normalizeSearchText(
                [part.name, part.code, slotLabel, slotDef.key].join(' ')
              );
              return tokens.every((token) => haystack.includes(token));
            });
      return {
        slotKey: slotDef.key as AvatarSlotKey,
        slotLabel,
        parts: matched as AvatarPartItem[],
      };
    }).filter((group) => group.parts.length > 0);
  }, [avatarQuery.data, lang, partSearch]);

  if (!panelEnabled) {
    return null;
  }

  const handleChangeNickname = async () => {
    if (nicknameDisabled) return;
    try {
      const outcome = await changeNicknameMut.mutateAsync(nickname);
      if (outcome.ok) {
        setNickname('');
        setFeedback('account', 'success', t('mypage.debugNicknameChanged'));
      } else {
        setFeedback('account', 'error', formatErrorOutcome(outcome, t('mypage.debugActionFailed')));
      }
    } catch {
      setFeedback('account', 'error', t('mypage.debugActionFailed'));
    }
  };

  const toggleSection = (key: SectionKey) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const setFeedback = (key: SectionKey, kind: 'success' | 'error', message: string) => {
    setFeedbackBySection((prev) => ({ ...prev, [key]: { kind, message } }));
  };

  const renderFeedback = (key: SectionKey) => {
    const fb = feedbackBySection[key];
    if (!fb) return null;
    const isErr = fb.kind === 'error';
    return (
      <View
        accessibilityRole={isErr ? 'alert' : 'text'}
        style={[
          styles.feedbackBox,
          {
            backgroundColor: isErr ? palette.dangerBg : palette.successBg,
            borderColor: isErr ? palette.dangerBorder : palette.successBorder,
          },
        ]}
      >
        <Text
          style={[
            styles.feedbackText,
            { color: isErr ? palette.dangerText : palette.successText },
          ]}
        >
          {fb.message}
        </Text>
      </View>
    );
  };

  const renderAccordionHeader = (
    key: SectionKey,
    title: string,
    badgeText?: string
  ) => {
    const isOpen = openSections[key];
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: isOpen }}
        onPress={() => toggleSection(key)}
        style={({ pressed }) => [
          styles.accordionHeader,
          isOpen && {
            borderBottomWidth: 1,
            borderBottomColor: palette.borderLight,
            paddingBottom: 10,
          },
          pressed && styles.pressed,
        ]}
      >
        <View style={styles.accordionTitleGroup}>
          <Text style={[styles.accordionTitle, { color: palette.textMain }]}>{title}</Text>
          {badgeText ? (
            <View style={[styles.badgePill, { backgroundColor: palette.pillBg }]}>
              <Text style={[styles.badgePillText, { color: palette.textSub }]}>
                {badgeText}
              </Text>
            </View>
          ) : null}
        </View>
        <Text style={[styles.chevronText, { color: palette.textSub }]}>
          {isOpen ? '▲' : '▼'}
        </Text>
      </Pressable>
    );
  };

  // --- Handlers ---

  const handleSetMockLocationCoords = async (lat: number, lng: number) => {
    if (isMutating) return;
    try {
      const outcome = await setMockLocMut.mutateAsync({ lat, lng });
      if (outcome.ok) {
        const coords = `${outcome.mock_location.lat.toFixed(6)}, ${outcome.mock_location.lng.toFixed(6)}`;
        setFeedback('location', 'success', t('mypage.debugMockSetSuccess', { coords }));
      } else {
        setFeedback('location', 'error', formatErrorOutcome(outcome, t('mypage.debugActionFailed')));
      }
    } catch {
      setFeedback('location', 'error', t('mypage.debugActionFailed'));
    }
  };

  const handleSubmitManualMockLocation = async () => {
    const lat = parseFiniteCoord(latInput, -90, 90);
    const lng = parseFiniteCoord(lngInput, -180, 180);
    if (lat === null || lng === null) {
      setFeedback('location', 'error', t('mypage.debugInvalidCoords'));
      return;
    }
    await handleSetMockLocationCoords(lat, lng);
  };

  const handleSelectSpotForMock = async (spot: StampMasterApiItem) => {
    const lat = Number(spot.latitude);
    const lng = Number(spot.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      setFeedback('location', 'error', t('mypage.debugInvalidCoords'));
      return;
    }
    setLatInput(String(lat));
    setLngInput(String(lng));
    await handleSetMockLocationCoords(lat, lng);
  };

  const handleClearMockLocation = async () => {
    if (isMutating) return;
    try {
      const outcome = await clearMockLocMut.mutateAsync();
      if (outcome.ok) {
        setFeedback('location', 'success', t('mypage.debugMockClearSuccess'));
      } else {
        setFeedback('location', 'error', formatErrorOutcome(outcome, t('mypage.debugActionFailed')));
      }
    } catch {
      setFeedback('location', 'error', t('mypage.debugActionFailed'));
    }
  };

  const handleGrantStamp = async (spotId: number, action: DebugGrantAction) => {
    if (isMutating) return;
    try {
      const outcome = await grantStampMut.mutateAsync({ spotId, action });
      if (outcome.ok) {
        const msgKey =
          action === 'grant' ? 'mypage.debugStampGrantSuccess' : 'mypage.debugStampRevokeSuccess';
        setFeedback('stamps', 'success', t(msgKey, { affected: outcome.affected }));
      } else {
        setFeedback('stamps', 'error', formatErrorOutcome(outcome, t('mypage.debugActionFailed')));
      }
    } catch {
      setFeedback('stamps', 'error', t('mypage.debugActionFailed'));
    }
  };

  const handleConfirmAllStamps = async () => {
    if (isMutating || !confirmStampBulk) return;
    const action = confirmStampBulk;
    try {
      const outcome = await grantAllStampsMut.mutateAsync(action);
      setConfirmStampBulk(null);
      if (outcome.ok) {
        const msgKey =
          action === 'grant' ? 'mypage.debugStampGrantSuccess' : 'mypage.debugStampRevokeSuccess';
        setFeedback('stamps', 'success', t(msgKey, { affected: outcome.affected }));
      } else {
        setFeedback('stamps', 'error', formatErrorOutcome(outcome, t('mypage.debugActionFailed')));
      }
    } catch {
      setConfirmStampBulk(null);
      setFeedback('stamps', 'error', t('mypage.debugActionFailed'));
    }
  };

  const handleXpDelta = async (sign: 1 | -1) => {
    if (isMutating) return;
    const qty = parsePositiveInt(xpInput, MAX_XP_COIN_STEP);
    if (qty === null) {
      setFeedback('xpCoin', 'error', t('mypage.debugInvalidPositiveInt'));
      return;
    }
    try {
      const outcome = await grantXpDeltaMut.mutateAsync(qty * sign);
      if (outcome.ok) {
        setFeedback(
          'xpCoin',
          'success',
          t('mypage.debugXpUpdated', {
            level: outcome.level,
            xp: outcome.xp_total.toLocaleString(localeTag),
          })
        );
      } else {
        setFeedback('xpCoin', 'error', formatErrorOutcome(outcome, t('mypage.debugActionFailed')));
      }
    } catch {
      setFeedback('xpCoin', 'error', t('mypage.debugActionFailed'));
    }
  };

  const handleSetLevel = async () => {
    if (isMutating) return;
    const level = parsePositiveInt(levelInput, 999);
    if (level === null) {
      setFeedback('xpCoin', 'error', t('mypage.debugInvalidLevel'));
      return;
    }
    try {
      const outcome = await setXpLevelMut.mutateAsync(level);
      if (outcome.ok) {
        setFeedback(
          'xpCoin',
          'success',
          t('mypage.debugXpUpdated', {
            level: outcome.level,
            xp: outcome.xp_total.toLocaleString(localeTag),
          })
        );
      } else {
        setFeedback('xpCoin', 'error', formatErrorOutcome(outcome, t('mypage.debugActionFailed')));
      }
    } catch {
      setFeedback('xpCoin', 'error', t('mypage.debugActionFailed'));
    }
  };

  const handleCoinDelta = async (sign: 1 | -1) => {
    if (isMutating) return;
    const qty = parsePositiveInt(coinInput, MAX_XP_COIN_STEP);
    if (qty === null) {
      setFeedback('xpCoin', 'error', t('mypage.debugInvalidPositiveInt'));
      return;
    }
    try {
      const outcome = await grantCoinDeltaMut.mutateAsync(qty * sign);
      if (outcome.ok) {
        const deltaStr =
          outcome.amount > 0 ? `+${outcome.amount}` : String(outcome.amount);
        setFeedback(
          'xpCoin',
          'success',
          t('mypage.debugCoinUpdated', {
            delta: deltaStr,
            balance: outcome.coin_balance.toLocaleString(localeTag),
          })
        );
      } else {
        setFeedback('xpCoin', 'error', formatErrorOutcome(outcome, t('mypage.debugActionFailed')));
      }
    } catch {
      setFeedback('xpCoin', 'error', t('mypage.debugActionFailed'));
    }
  };

  const handleGrantItem = async (
    code: string,
    name: string,
    action: DebugGrantAction
  ) => {
    if (isMutating) return;
    const rawQty = itemQtyByCode[code] ?? '1';
    const qty = parsePositiveInt(rawQty, MAX_ITEM_QTY);
    if (qty === null) {
      setFeedback('items', 'error', t('mypage.debugInvalidPositiveInt'));
      return;
    }
    try {
      const outcome = await grantItemMut.mutateAsync({ code, quantity: qty, action });
      if (outcome.ok) {
        setFeedback(
          'items',
          'success',
          t('mypage.debugItemUpdated', {
            name,
            changed: outcome.changed,
            quantity: outcome.quantity,
          })
        );
      } else {
        setFeedback('items', 'error', formatErrorOutcome(outcome, t('mypage.debugActionFailed')));
      }
    } catch {
      setFeedback('items', 'error', t('mypage.debugActionFailed'));
    }
  };

  const handleGrantPart = async (code: string, action: DebugGrantAction) => {
    if (isMutating) return;
    try {
      const outcome = await grantPartMut.mutateAsync({ code, action });
      if (outcome.ok) {
        const msgKey =
          action === 'grant' ? 'mypage.debugPartGrantSuccess' : 'mypage.debugPartRevokeSuccess';
        setFeedback('parts', 'success', t(msgKey, { affected: outcome.affected }));
      } else {
        setFeedback('parts', 'error', formatErrorOutcome(outcome, t('mypage.debugActionFailed')));
      }
    } catch {
      setFeedback('parts', 'error', t('mypage.debugActionFailed'));
    }
  };

  const handleConfirmAllParts = async () => {
    if (isMutating || !confirmPartBulk) return;
    const action = confirmPartBulk;
    try {
      const outcome = await grantAllPartsMut.mutateAsync(action);
      setConfirmPartBulk(null);
      if (outcome.ok) {
        const msgKey =
          action === 'grant' ? 'mypage.debugPartGrantSuccess' : 'mypage.debugPartRevokeSuccess';
        setFeedback('parts', 'success', t(msgKey, { affected: outcome.affected }));
      } else {
        setFeedback('parts', 'error', formatErrorOutcome(outcome, t('mypage.debugActionFailed')));
      }
    } catch {
      setConfirmPartBulk(null);
      setFeedback('parts', 'error', t('mypage.debugActionFailed'));
    }
  };

  const handleConfirmResetAction = async () => {
    if (isMutating || !pendingResetConfirm) return;
    const kind = pendingResetConfirm;
    try {
      if (kind === 'quiz_spot') {
        if (!selectedResetSpot) return;
        const outcome = await resetQuizMut.mutateAsync(selectedResetSpot.id);
        setPendingResetConfirm(null);
        if (outcome.ok) {
          setFeedback(
            'reset',
            'success',
            t('mypage.debugResetQuizSuccess', { affected: outcome.affected })
          );
        } else {
          setFeedback('reset', 'error', formatErrorOutcome(outcome, t('mypage.debugActionFailed')));
        }
        return;
      }
      if (kind === 'quiz_all') {
        const outcome = await resetQuizMut.mutateAsync(undefined);
        setPendingResetConfirm(null);
        if (outcome.ok) {
          setFeedback(
            'reset',
            'success',
            t('mypage.debugResetQuizSuccess', { affected: outcome.affected })
          );
        } else {
          setFeedback('reset', 'error', formatErrorOutcome(outcome, t('mypage.debugActionFailed')));
        }
        return;
      }
      if (kind === 'first_clear') {
        if (!selectedResetSpot) return;
        const outcome = await resetFirstClearMut.mutateAsync(selectedResetSpot.id);
        setPendingResetConfirm(null);
        if (outcome.ok) {
          setFeedback(
            'reset',
            'success',
            t('mypage.debugResetFirstClearSuccess', { affected: outcome.affected })
          );
        } else {
          setFeedback('reset', 'error', formatErrorOutcome(outcome, t('mypage.debugActionFailed')));
        }
        return;
      }
      if (kind === 'achievements') {
        const outcome = await resetAchievementsMut.mutateAsync();
        setPendingResetConfirm(null);
        if (outcome.ok) {
          setFeedback(
            'reset',
            'success',
            t('mypage.debugResetAchievementsSuccess', { affected: outcome.affected })
          );
        } else {
          setFeedback('reset', 'error', formatErrorOutcome(outcome, t('mypage.debugActionFailed')));
        }
      }
    } catch {
      setPendingResetConfirm(null);
      setFeedback('reset', 'error', t('mypage.debugActionFailed'));
    }
  };

  const handleSubmitPlayDataReset = async () => {
    if (isMutating || playDataKeyword !== DEBUG_PLAY_DATA_RESET_CONFIRM) return;
    try {
      const outcome = await resetPlayDataMut.mutateAsync(playDataKeyword);
      if (outcome.ok) {
        const total = Object.values(outcome.deleted).reduce((acc, n) => acc + n, 0);
        setPlayDataKeyword('');
        setIsPlayDataOpen(false);
        setFeedback('reset', 'success', t('mypage.debugResetPlayDataSuccess', { total }));
      } else {
        setFeedback('reset', 'error', formatErrorOutcome(outcome, t('mypage.debugActionFailed')));
      }
    } catch {
      setFeedback('reset', 'error', t('mypage.debugActionFailed'));
    }
  };

  const currentMockStr = state.mock_location
    ? `${state.mock_location.lat.toFixed(6)}, ${state.mock_location.lng.toFixed(6)}`
    : null;

  const confirmResetText = (() => {
    if (pendingResetConfirm === 'quiz_spot' && selectedResetSpot) {
      return t('mypage.debugResetQuizSpotConfirm', selectedResetSpot);
    }
    if (pendingResetConfirm === 'quiz_all') {
      return t('mypage.debugResetQuizAllConfirm');
    }
    if (pendingResetConfirm === 'first_clear' && selectedResetSpot) {
      return t('mypage.debugResetFirstClearConfirm', selectedResetSpot);
    }
    if (pendingResetConfirm === 'achievements') {
      return t('mypage.debugResetAchievementsConfirm');
    }
    return null;
  })();

  const isPlayDataMatch = playDataKeyword === DEBUG_PLAY_DATA_RESET_CONFIRM;

  return (
    <View style={styles.container}>
      <Text style={[styles.panelHeaderTitle, { color: palette.textSub }]}>
        {t('mypage.debugPanelTitle')}
      </Text>

      <Pressable
        style={[styles.card, { backgroundColor: palette.cardBg, borderColor: palette.cardBorder }]}
        onPress={() => router.push('/debug-spots')}
      >
        <Text style={{ color: palette.textSub, padding: 12 }}>{t('mypage.debugSpotsLink')} &gt;</Text>
      </Pressable>

      {/* 1. Location Mock */}
      <View
        style={[
          styles.card,
          { backgroundColor: palette.cardBg, borderColor: palette.cardBorder },
        ]}
      >
        {renderAccordionHeader(
          'location',
          t('mypage.debugSecLocation'),
          state.mock_location ? t('mypage.debugMockActiveBanner') : undefined
        )}

        {openSections.location ? (
          <View style={styles.sectionBody}>
            {currentMockStr ? (
              <View
                style={[
                  styles.bannerBox,
                  {
                    backgroundColor: palette.warnBg,
                    borderColor: palette.warnBorder,
                  },
                ]}
              >
                <Text style={[styles.bannerTitle, { color: palette.warnText }]}>
                  {t('mypage.debugMockActiveBanner')}
                </Text>
                <Text selectable style={[styles.bannerSub, { color: palette.warnText }]}>
                  {t('mypage.debugMockCurrent', { coords: currentMockStr })}
                </Text>
              </View>
            ) : (
              <Text style={[styles.helperText, { color: palette.textSub }]}>
                {t('mypage.debugMockUsingRealGps')}
              </Text>
            )}

            <View style={styles.rowGap}>
              <TextInput
                value={latInput}
                onChangeText={setLatInput}
                placeholder={t('mypage.debugLatPlaceholder')}
                placeholderTextColor={palette.placeholderText}
                keyboardType="numbers-and-punctuation"
                editable={!isMutating}
                style={[
                  styles.input,
                  styles.flex1,
                  {
                    backgroundColor: palette.inputBg,
                    borderColor: palette.inputBorder,
                    color: palette.textMain,
                  },
                ]}
              />
              <TextInput
                value={lngInput}
                onChangeText={setLngInput}
                placeholder={t('mypage.debugLngPlaceholder')}
                placeholderTextColor={palette.placeholderText}
                keyboardType="numbers-and-punctuation"
                editable={!isMutating}
                style={[
                  styles.input,
                  styles.flex1,
                  {
                    backgroundColor: palette.inputBg,
                    borderColor: palette.inputBorder,
                    color: palette.textMain,
                  },
                ]}
              />
            </View>

            <View style={styles.rowWrap}>
              <Pressable
                accessibilityRole="button"
                disabled={isMutating}
                onPress={() => void handleSubmitManualMockLocation()}
                style={({ pressed }) => [
                  styles.primaryBtn,
                  { backgroundColor: palette.primary },
                  isMutating && styles.disabled,
                  pressed && !isMutating && styles.pressed,
                ]}
              >
                <Text style={styles.primaryBtnText}>{t('mypage.debugMockSetBtn')}</Text>
              </Pressable>

              {state.mock_location ? (
                <Pressable
                  accessibilityRole="button"
                  disabled={isMutating}
                  onPress={() => void handleClearMockLocation()}
                  style={({ pressed }) => [
                    styles.neutralBtn,
                    {
                      backgroundColor: palette.neutralBtnBg,
                      borderColor: palette.neutralBtnBorder,
                    },
                    isMutating && styles.disabled,
                    pressed && !isMutating && styles.pressed,
                  ]}
                >
                  <Text style={[styles.neutralBtnText, { color: palette.textMain }]}>
                    {t('mypage.debugMockClearBtn')}
                  </Text>
                </Pressable>
              ) : null}
            </View>

            {renderFeedback('location')}

            <View style={[styles.subDivider, { borderTopColor: palette.borderLight }]}>
              <Text style={[styles.subLabel, { color: palette.textSub }]}>
                {t('mypage.debugMockSpotPickerLabel')}
              </Text>
              <TextInput
                value={locSearch}
                onChangeText={(text) => {
                  setLocSearch(text);
                  setLocVisibleCount(LIST_PAGE_SIZE);
                }}
                placeholder={t('mypage.debugSearchPlaceholder')}
                placeholderTextColor={palette.placeholderText}
                autoCapitalize="none"
                autoCorrect={false}
                style={[
                  styles.input,
                  {
                    backgroundColor: palette.inputBg,
                    borderColor: palette.inputBorder,
                    color: palette.textMain,
                  },
                ]}
              />

              {spotsQuery.isLoading ? (
                <ActivityIndicator size="small" color={palette.primary} />
              ) : spotsQuery.isError ? (
                <Text style={[styles.errorText, { color: palette.dangerText }]}>
                  {t('mypage.debugLoadFailed')}
                </Text>
              ) : filteredLocSpots.length === 0 ? (
                <Text style={[styles.helperText, { color: palette.textSub }]}>
                  {t('mypage.debugNoMatch')}
                </Text>
              ) : (
                <View style={styles.listStack}>
                  {filteredLocSpots.slice(0, locVisibleCount).map((spot) => {
                    const spotId = Number(spot.id);
                    return (
                      <View
                        key={spotId}
                        style={[
                          styles.listRow,
                          {
                            backgroundColor: palette.subCardBg,
                            borderColor: palette.borderLight,
                          },
                        ]}
                      >
                        <View style={styles.listRowInfo}>
                          <Text
                            numberOfLines={1}
                            style={[styles.listRowTitle, { color: palette.textMain }]}
                          >
                            #{spotId} {spot.name}
                          </Text>
                          <Text
                            numberOfLines={1}
                            style={[styles.listRowSub, { color: palette.textSub }]}
                          >
                            {[spot.prefecture, spot.city].filter(Boolean).join(' ')} (
                            {Number(spot.latitude).toFixed(4)}, {Number(spot.longitude).toFixed(4)})
                          </Text>
                        </View>
                        <Pressable
                          accessibilityRole="button"
                          disabled={isMutating}
                          onPress={() => void handleSelectSpotForMock(spot)}
                          style={({ pressed }) => [
                            styles.smallBtn,
                            { backgroundColor: palette.primary },
                            isMutating && styles.disabled,
                            pressed && !isMutating && styles.pressed,
                          ]}
                        >
                          <Text style={styles.smallBtnText}>
                            {t('mypage.debugMockSetHere')}
                          </Text>
                        </Pressable>
                      </View>
                    );
                  })}

                  {filteredLocSpots.length > locVisibleCount ? (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => setLocVisibleCount((c) => c + LIST_PAGE_SIZE)}
                      style={({ pressed }) => [
                        styles.showMoreBtn,
                        { borderColor: palette.borderLight },
                        pressed && styles.pressed,
                      ]}
                    >
                      <Text style={[styles.showMoreText, { color: palette.primary }]}>
                        {t('mypage.debugShowMore', {
                          count: filteredLocSpots.length - locVisibleCount,
                        })}
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              )}
            </View>
          </View>
        ) : null}
      </View>

      {/* 2. Quiz Radius (Read-only status row) */}
      <View
        style={[
          styles.card,
          { backgroundColor: palette.cardBg, borderColor: palette.cardBorder },
        ]}
      >
        <View style={styles.readOnlyHeaderRow}>
          <Text style={[styles.accordionTitle, { color: palette.textMain }]}>
            {t('mypage.debugSecRadius')}
          </Text>
          <View
            style={[
              styles.badgePill,
              {
                backgroundColor: palette.primarySoftBg,
                borderWidth: 1,
                borderColor: palette.primarySoftBorder,
              },
            ]}
          >
            <Text style={[styles.badgePillText, { color: palette.primarySoftText }]}>
              {t('mypage.debugRadiusBypassBadge')}
            </Text>
          </View>
        </View>
        <Text style={[styles.helperText, { color: palette.textSub }]}>
          {t('mypage.debugRadiusBypassDesc')}
        </Text>
      </View>

      {/* 3. Stamps */}
      <View
        style={[
          styles.card,
          { backgroundColor: palette.cardBg, borderColor: palette.cardBorder },
        ]}
      >
        {renderAccordionHeader(
          'stamps',
          t('mypage.debugSecStamps'),
          allSpots.length > 0
            ? `${state.badges.count} / ${allSpots.length}`
            : String(state.badges.count)
        )}

        {openSections.stamps ? (
          <View style={styles.sectionBody}>
            <View style={styles.rowWrap}>
              <Pressable
                accessibilityRole="button"
                disabled={isMutating}
                onPress={() => setConfirmStampBulk('grant')}
                style={({ pressed }) => [
                  styles.primaryBtn,
                  { backgroundColor: palette.primary },
                  isMutating && styles.disabled,
                  pressed && !isMutating && styles.pressed,
                ]}
              >
                <Text style={styles.primaryBtnText}>{t('mypage.debugGrantAll')}</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={isMutating}
                onPress={() => setConfirmStampBulk('revoke')}
                style={({ pressed }) => [
                  styles.dangerOutlineBtn,
                  {
                    backgroundColor: palette.neutralBtnBg,
                    borderColor: palette.dangerBorder,
                  },
                  isMutating && styles.disabled,
                  pressed && !isMutating && styles.pressed,
                ]}
              >
                <Text style={[styles.dangerOutlineBtnText, { color: palette.dangerText }]}>
                  {t('mypage.debugRevokeAll')}
                </Text>
              </Pressable>
            </View>

            {confirmStampBulk ? (
              <View
                style={[
                  styles.confirmBox,
                  {
                    backgroundColor: palette.warnBg,
                    borderColor: palette.warnBorder,
                  },
                ]}
              >
                <Text style={[styles.confirmText, { color: palette.warnText }]}>
                  {confirmStampBulk === 'grant'
                    ? t('mypage.debugStampGrantAllConfirm')
                    : t('mypage.debugStampRevokeAllConfirm')}
                </Text>
                <View style={styles.rowWrap}>
                  <Pressable
                    accessibilityRole="button"
                    disabled={isMutating}
                    onPress={() => void handleConfirmAllStamps()}
                    style={({ pressed }) => [
                      styles.smallBtn,
                      {
                        backgroundColor:
                          confirmStampBulk === 'revoke' ? palette.dangerSolid : palette.primary,
                      },
                      isMutating && styles.disabled,
                      pressed && !isMutating && styles.pressed,
                    ]}
                  >
                    <Text style={styles.smallBtnText}>{t('mypage.debugConfirmRun')}</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    disabled={isMutating}
                    onPress={() => setConfirmStampBulk(null)}
                    style={({ pressed }) => [
                      styles.smallOutlineBtn,
                      {
                        backgroundColor: palette.neutralBtnBg,
                        borderColor: palette.neutralBtnBorder,
                      },
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={[styles.smallOutlineBtnText, { color: palette.textMain }]}>
                      {t('common.cancel')}
                    </Text>
                  </Pressable>
                </View>
              </View>
            ) : null}

            {renderFeedback('stamps')}

            <TextInput
              value={stampSearch}
              onChangeText={(text) => {
                setStampSearch(text);
                setStampVisibleCount(LIST_PAGE_SIZE);
              }}
              placeholder={t('mypage.debugSearchPlaceholder')}
              placeholderTextColor={palette.placeholderText}
              autoCapitalize="none"
              autoCorrect={false}
              style={[
                styles.input,
                {
                  backgroundColor: palette.inputBg,
                  borderColor: palette.inputBorder,
                  color: palette.textMain,
                },
              ]}
            />

            {spotsQuery.isLoading ? (
              <ActivityIndicator size="small" color={palette.primary} />
            ) : spotsQuery.isError ? (
              <Text style={[styles.errorText, { color: palette.dangerText }]}>
                {t('mypage.debugLoadFailed')}
              </Text>
            ) : filteredStampSpots.length === 0 ? (
              <Text style={[styles.helperText, { color: palette.textSub }]}>
                {t('mypage.debugNoMatch')}
              </Text>
            ) : (
              <View style={styles.listStack}>
                {filteredStampSpots.slice(0, stampVisibleCount).map((spot) => {
                  const spotId = Number(spot.id);
                  const isOwned = ownedSpotIds.has(spotId);
                  return (
                    <View
                      key={spotId}
                      style={[
                        styles.listRow,
                        {
                          backgroundColor: palette.subCardBg,
                          borderColor: palette.borderLight,
                        },
                      ]}
                    >
                      <View style={styles.listRowInfo}>
                        <Text
                          numberOfLines={1}
                          style={[styles.listRowTitle, { color: palette.textMain }]}
                        >
                          #{spotId} {spot.name}
                        </Text>
                        <View style={styles.inlineMetaRow}>
                          <Text
                            numberOfLines={1}
                            style={[styles.listRowSub, { color: palette.textSub }]}
                          >
                            {[spot.prefecture, spot.city].filter(Boolean).join(' ')}
                          </Text>
                          <View
                            style={[
                              styles.statusPill,
                              {
                                backgroundColor: isOwned ? palette.successBg : palette.pillBg,
                              },
                            ]}
                          >
                            <Text
                              style={[
                                styles.statusPillText,
                                { color: isOwned ? palette.successText : palette.textSub },
                              ]}
                            >
                              {isOwned ? t('mypage.debugOwned') : t('mypage.debugUnowned')}
                            </Text>
                          </View>
                        </View>
                      </View>
                      <Pressable
                        accessibilityRole="button"
                        disabled={isMutating}
                        onPress={() =>
                          void handleGrantStamp(spotId, isOwned ? 'revoke' : 'grant')
                        }
                        style={({ pressed }) => [
                          styles.smallBtn,
                          {
                            backgroundColor: isOwned ? palette.dangerSolid : palette.primary,
                          },
                          isMutating && styles.disabled,
                          pressed && !isMutating && styles.pressed,
                        ]}
                      >
                        <Text style={styles.smallBtnText}>
                          {isOwned ? t('mypage.debugRevoke') : t('mypage.debugGrant')}
                        </Text>
                      </Pressable>
                    </View>
                  );
                })}

                {filteredStampSpots.length > stampVisibleCount ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setStampVisibleCount((c) => c + LIST_PAGE_SIZE)}
                    style={({ pressed }) => [
                      styles.showMoreBtn,
                      { borderColor: palette.borderLight },
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={[styles.showMoreText, { color: palette.primary }]}>
                      {t('mypage.debugShowMore', {
                        count: filteredStampSpots.length - stampVisibleCount,
                      })}
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            )}
          </View>
        ) : null}
      </View>

      {/* 4. XP / Coins */}
      <View
        style={[
          styles.card,
          { backgroundColor: palette.cardBg, borderColor: palette.cardBorder },
        ]}
      >
        {renderAccordionHeader(
          'xpCoin',
          t('mypage.debugSecXpCoin'),
          `Lv.${state.progress.level} / ${state.progress.coin_balance.toLocaleString(localeTag)}`
        )}

        {openSections.xpCoin ? (
          <View style={styles.sectionBody}>
            <View
              style={[
                styles.subCard,
                { backgroundColor: palette.subCardBg, borderColor: palette.borderLight },
              ]}
            >
              <Text style={[styles.helperText, { color: palette.textMain }]}>
                {`Lv.${state.progress.level} / ${state.progress.xp_total.toLocaleString(localeTag)} XP / ${t('mypage.debugLabelCoins')}: ${state.progress.coin_balance.toLocaleString(localeTag)}`}
              </Text>
            </View>

            {/* XP Delta */}
            <View style={styles.fieldGroup}>
              <Text style={[styles.subLabel, { color: palette.textSub }]}>
                {t('mypage.debugXpLabel')}
              </Text>
              <View style={styles.rowWrap}>
                <TextInput
                  value={xpInput}
                  onChangeText={setXpInput}
                  placeholder={t('mypage.debugXpPlaceholder')}
                  placeholderTextColor={palette.placeholderText}
                  keyboardType="number-pad"
                  editable={!isMutating}
                  style={[
                    styles.input,
                    styles.flex1,
                    {
                      backgroundColor: palette.inputBg,
                      borderColor: palette.inputBorder,
                      color: palette.textMain,
                    },
                  ]}
                />
                <Pressable
                  accessibilityRole="button"
                  disabled={isMutating}
                  onPress={() => void handleXpDelta(1)}
                  style={({ pressed }) => [
                    styles.smallBtn,
                    { backgroundColor: palette.primary },
                    isMutating && styles.disabled,
                    pressed && !isMutating && styles.pressed,
                  ]}
                >
                  <Text style={styles.smallBtnText}>{t('mypage.debugXpGrantBtn')}</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  disabled={isMutating}
                  onPress={() => void handleXpDelta(-1)}
                  style={({ pressed }) => [
                    styles.smallBtn,
                    { backgroundColor: palette.dangerSolid },
                    isMutating && styles.disabled,
                    pressed && !isMutating && styles.pressed,
                  ]}
                >
                  <Text style={styles.smallBtnText}>{t('mypage.debugXpRevokeBtn')}</Text>
                </Pressable>
              </View>
            </View>

            {/* Level Set */}
            <View style={styles.fieldGroup}>
              <Text style={[styles.subLabel, { color: palette.textSub }]}>
                {t('mypage.debugLevelLabel')}
              </Text>
              <View style={styles.rowWrap}>
                <TextInput
                  value={levelInput}
                  onChangeText={setLevelInput}
                  placeholder={t('mypage.debugLevelPlaceholder')}
                  placeholderTextColor={palette.placeholderText}
                  keyboardType="number-pad"
                  editable={!isMutating}
                  style={[
                    styles.input,
                    styles.flex1,
                    {
                      backgroundColor: palette.inputBg,
                      borderColor: palette.inputBorder,
                      color: palette.textMain,
                    },
                  ]}
                />
                <Pressable
                  accessibilityRole="button"
                  disabled={isMutating}
                  onPress={() => void handleSetLevel()}
                  style={({ pressed }) => [
                    styles.smallBtn,
                    { backgroundColor: palette.primary },
                    isMutating && styles.disabled,
                    pressed && !isMutating && styles.pressed,
                  ]}
                >
                  <Text style={styles.smallBtnText}>{t('mypage.debugLevelSetBtn')}</Text>
                </Pressable>
              </View>
            </View>

            {/* Coin Delta */}
            <View style={styles.fieldGroup}>
              <Text style={[styles.subLabel, { color: palette.textSub }]}>
                {t('mypage.debugCoinLabel')}
              </Text>
              <View style={styles.rowWrap}>
                <TextInput
                  value={coinInput}
                  onChangeText={setCoinInput}
                  placeholder={t('mypage.debugCoinPlaceholder')}
                  placeholderTextColor={palette.placeholderText}
                  keyboardType="number-pad"
                  editable={!isMutating}
                  style={[
                    styles.input,
                    styles.flex1,
                    {
                      backgroundColor: palette.inputBg,
                      borderColor: palette.inputBorder,
                      color: palette.textMain,
                    },
                  ]}
                />
                <Pressable
                  accessibilityRole="button"
                  disabled={isMutating}
                  onPress={() => void handleCoinDelta(1)}
                  style={({ pressed }) => [
                    styles.smallBtn,
                    { backgroundColor: palette.primary },
                    isMutating && styles.disabled,
                    pressed && !isMutating && styles.pressed,
                  ]}
                >
                  <Text style={styles.smallBtnText}>{t('mypage.debugCoinGrantBtn')}</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  disabled={isMutating}
                  onPress={() => void handleCoinDelta(-1)}
                  style={({ pressed }) => [
                    styles.smallBtn,
                    { backgroundColor: palette.dangerSolid },
                    isMutating && styles.disabled,
                    pressed && !isMutating && styles.pressed,
                  ]}
                >
                  <Text style={styles.smallBtnText}>{t('mypage.debugCoinRevokeBtn')}</Text>
                </Pressable>
              </View>
            </View>

            {renderFeedback('xpCoin')}
          </View>
        ) : null}
      </View>

      {/* 5. Items */}
      <View
        style={[
          styles.card,
          { backgroundColor: palette.cardBg, borderColor: palette.cardBorder },
        ]}
      >
        {renderAccordionHeader(
          'items',
          t('mypage.debugSecItems'),
          itemsQuery.data?.loggedIn ? String(itemsQuery.data.items.length) : undefined
        )}

        {openSections.items ? (
          <View style={styles.sectionBody}>
            {renderFeedback('items')}

            {itemsQuery.isLoading ? (
              <ActivityIndicator size="small" color={palette.primary} />
            ) : itemsQuery.isError || !itemsQuery.data?.loggedIn ? (
              <Text style={[styles.errorText, { color: palette.dangerText }]}>
                {t('mypage.debugLoadFailed')}
              </Text>
            ) : itemsQuery.data.items.length === 0 ? (
              <Text style={[styles.helperText, { color: palette.textSub }]}>
                {t('mypage.debugNoMatch')}
              </Text>
            ) : (
              <View style={styles.listStack}>
                {itemsQuery.data.items.map((item) => {
                  const qtyStr = itemQtyByCode[item.code] ?? '1';
                  return (
                    <View
                      key={item.code}
                      style={[
                        styles.itemCard,
                        {
                          backgroundColor: palette.subCardBg,
                          borderColor: palette.borderLight,
                        },
                      ]}
                    >
                      <View style={styles.itemHeaderRow}>
                        <Text style={[styles.listRowTitle, { color: palette.textMain }]}>
                          {item.name}
                        </Text>
                        <Text style={[styles.badgePillText, { color: palette.textSub }]}>
                          {t('mypage.debugItemHeld', { count: item.quantity })}
                        </Text>
                      </View>
                      <Text style={[styles.listRowSub, { color: palette.textSub }]}>
                        {item.code}
                      </Text>
                      <View style={styles.rowWrap}>
                        <TextInput
                          value={qtyStr}
                          onChangeText={(text) =>
                            setItemQtyByCode((prev) => ({ ...prev, [item.code]: text }))
                          }
                          placeholder={t('mypage.debugItemQtyPlaceholder')}
                          placeholderTextColor={palette.placeholderText}
                          keyboardType="number-pad"
                          editable={!isMutating}
                          style={[
                            styles.qtyInput,
                            {
                              backgroundColor: palette.inputBg,
                              borderColor: palette.inputBorder,
                              color: palette.textMain,
                            },
                          ]}
                        />
                        <Pressable
                          accessibilityRole="button"
                          disabled={isMutating}
                          onPress={() => void handleGrantItem(item.code, item.name, 'grant')}
                          style={({ pressed }) => [
                            styles.smallBtn,
                            { backgroundColor: palette.primary },
                            isMutating && styles.disabled,
                            pressed && !isMutating && styles.pressed,
                          ]}
                        >
                          <Text style={styles.smallBtnText}>{t('mypage.debugGrant')}</Text>
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          disabled={isMutating}
                          onPress={() => void handleGrantItem(item.code, item.name, 'revoke')}
                          style={({ pressed }) => [
                            styles.smallBtn,
                            { backgroundColor: palette.dangerSolid },
                            isMutating && styles.disabled,
                            pressed && !isMutating && styles.pressed,
                          ]}
                        >
                          <Text style={styles.smallBtnText}>{t('mypage.debugRevoke')}</Text>
                        </Pressable>
                      </View>
                    </View>
                  );
                })}
              </View>
            )}
          </View>
        ) : null}
      </View>

      {/* 6. Avatar Parts */}
      <View
        style={[
          styles.card,
          { backgroundColor: palette.cardBg, borderColor: palette.cardBorder },
        ]}
      >
        {renderAccordionHeader(
          'parts',
          t('mypage.debugSecParts'),
          `${state.parts.owned} / ${state.parts.total}`
        )}

        {openSections.parts ? (
          <View style={styles.sectionBody}>
            <View
              style={[
                styles.bannerBox,
                {
                  backgroundColor: palette.primarySoftBg,
                  borderColor: palette.primarySoftBorder,
                },
              ]}
            >
              <Text style={[styles.bannerSub, { color: palette.primarySoftText }]}>
                {t('mypage.debugPartsBypassNote')}
              </Text>
            </View>

            <View style={styles.rowWrap}>
              <Pressable
                accessibilityRole="button"
                disabled={isMutating}
                onPress={() => setConfirmPartBulk('grant')}
                style={({ pressed }) => [
                  styles.primaryBtn,
                  { backgroundColor: palette.primary },
                  isMutating && styles.disabled,
                  pressed && !isMutating && styles.pressed,
                ]}
              >
                <Text style={styles.primaryBtnText}>{t('mypage.debugGrantAll')}</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={isMutating}
                onPress={() => setConfirmPartBulk('revoke')}
                style={({ pressed }) => [
                  styles.dangerOutlineBtn,
                  {
                    backgroundColor: palette.neutralBtnBg,
                    borderColor: palette.dangerBorder,
                  },
                  isMutating && styles.disabled,
                  pressed && !isMutating && styles.pressed,
                ]}
              >
                <Text style={[styles.dangerOutlineBtnText, { color: palette.dangerText }]}>
                  {t('mypage.debugRevokeAll')}
                </Text>
              </Pressable>
            </View>

            {confirmPartBulk ? (
              <View
                style={[
                  styles.confirmBox,
                  {
                    backgroundColor: palette.warnBg,
                    borderColor: palette.warnBorder,
                  },
                ]}
              >
                <Text style={[styles.confirmText, { color: palette.warnText }]}>
                  {confirmPartBulk === 'grant'
                    ? t('mypage.debugPartGrantAllConfirm')
                    : t('mypage.debugPartRevokeAllConfirm')}
                </Text>
                <View style={styles.rowWrap}>
                  <Pressable
                    accessibilityRole="button"
                    disabled={isMutating}
                    onPress={() => void handleConfirmAllParts()}
                    style={({ pressed }) => [
                      styles.smallBtn,
                      {
                        backgroundColor:
                          confirmPartBulk === 'revoke' ? palette.dangerSolid : palette.primary,
                      },
                      isMutating && styles.disabled,
                      pressed && !isMutating && styles.pressed,
                    ]}
                  >
                    <Text style={styles.smallBtnText}>{t('mypage.debugConfirmRun')}</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    disabled={isMutating}
                    onPress={() => setConfirmPartBulk(null)}
                    style={({ pressed }) => [
                      styles.smallOutlineBtn,
                      {
                        backgroundColor: palette.neutralBtnBg,
                        borderColor: palette.neutralBtnBorder,
                      },
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={[styles.smallOutlineBtnText, { color: palette.textMain }]}>
                      {t('common.cancel')}
                    </Text>
                  </Pressable>
                </View>
              </View>
            ) : null}

            {renderFeedback('parts')}

            <TextInput
              value={partSearch}
              onChangeText={setPartSearch}
              placeholder={t('mypage.debugPartsSearchPlaceholder')}
              placeholderTextColor={palette.placeholderText}
              autoCapitalize="none"
              autoCorrect={false}
              style={[
                styles.input,
                {
                  backgroundColor: palette.inputBg,
                  borderColor: palette.inputBorder,
                  color: palette.textMain,
                },
              ]}
            />

            {avatarQuery.isLoading ? (
              <ActivityIndicator size="small" color={palette.primary} />
            ) : avatarQuery.isError || !avatarQuery.data?.loggedIn ? (
              <Text style={[styles.errorText, { color: palette.dangerText }]}>
                {t('mypage.debugLoadFailed')}
              </Text>
            ) : filteredPartGroups.length === 0 ? (
              <Text style={[styles.helperText, { color: palette.textSub }]}>
                {t('mypage.debugNoMatch')}
              </Text>
            ) : (
              <View style={styles.listStack}>
                {filteredPartGroups.map((group) => (
                  <View key={group.slotKey} style={styles.slotGroup}>
                    <Text style={[styles.slotGroupTitle, { color: palette.textSub }]}>
                      {group.slotLabel} ({group.parts.length})
                    </Text>
                    {group.parts.map((part) => (
                      <View
                        key={part.code}
                        style={[
                          styles.listRow,
                          {
                            backgroundColor: palette.subCardBg,
                            borderColor: palette.borderLight,
                          },
                        ]}
                      >
                        <View style={styles.listRowInfo}>
                          <Text
                            numberOfLines={1}
                            style={[styles.listRowTitle, { color: palette.textMain }]}
                          >
                            {part.name}
                          </Text>
                          <View style={styles.inlineMetaRow}>
                            <Text
                              numberOfLines={1}
                              style={[styles.listRowSub, { color: palette.textSub }]}
                            >
                              {part.code}
                            </Text>
                            <View
                              style={[
                                styles.statusPill,
                                {
                                  backgroundColor: part.unlocked
                                    ? palette.successBg
                                    : palette.pillBg,
                                },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.statusPillText,
                                  {
                                    color: part.unlocked
                                      ? palette.successText
                                      : palette.textSub,
                                  },
                                ]}
                              >
                                {part.unlocked
                                  ? t('mypage.debugOwned')
                                  : t('mypage.debugUnowned')}
                              </Text>
                            </View>
                            {part.equipped ? (
                              <View
                                style={[
                                  styles.statusPill,
                                  { backgroundColor: palette.primarySoftBg },
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.statusPillText,
                                    { color: palette.primarySoftText },
                                  ]}
                                >
                                  {t('mypage.debugEquipped')}
                                </Text>
                              </View>
                            ) : null}
                          </View>
                        </View>
                        <Pressable
                          accessibilityRole="button"
                          disabled={isMutating}
                          onPress={() =>
                            void handleGrantPart(
                              part.code,
                              part.unlocked ? 'revoke' : 'grant'
                            )
                          }
                          style={({ pressed }) => [
                            styles.smallBtn,
                            {
                              backgroundColor: part.unlocked
                                ? palette.dangerSolid
                                : palette.primary,
                            },
                            isMutating && styles.disabled,
                            pressed && !isMutating && styles.pressed,
                          ]}
                        >
                          <Text style={styles.smallBtnText}>
                            {part.unlocked ? t('mypage.debugRevoke') : t('mypage.debugGrant')}
                          </Text>
                        </Pressable>
                      </View>
                    ))}
                  </View>
                ))}
              </View>
            )}
          </View>
        ) : null}
      </View>

      <View
        style={[
          styles.card,
          { backgroundColor: palette.cardBg, borderColor: palette.cardBorder },
        ]}
      >
        {renderAccordionHeader('account', t('mypage.debugSectionAccount'))}
        {openSections.account ? (
          <View style={styles.sectionBody}>
            <Text style={[styles.helperText, { color: palette.textMain }]}>
              {t('mypage.debugNicknameLabel')}: {state.user.nickname ?? t('mypage.debugNicknameUnset')}
            </Text>
            <TextInput
              value={nickname}
              onChangeText={setNickname}
              editable={!isMutating}
              maxLength={20}
              placeholder={t('mypage.debugNicknameLabel')}
              placeholderTextColor={palette.placeholderText}
              autoCapitalize="none"
              autoCorrect={false}
              style={[
                styles.input,
                {
                  backgroundColor: palette.inputBg,
                  borderColor: palette.inputBorder,
                  color: palette.textMain,
                },
              ]}
            />
            <View style={styles.rowWrap}>
              <Pressable
                accessibilityRole="button"
                disabled={nicknameDisabled}
                onPress={() => void handleChangeNickname()}
                style={({ pressed }) => [
                  styles.primaryBtn,
                  { backgroundColor: palette.primary },
                  nicknameDisabled && styles.disabled,
                  pressed && !nicknameDisabled && styles.pressed,
                ]}
              >
                <Text style={styles.primaryBtnText}>{t('mypage.debugNicknameChange')}</Text>
              </Pressable>
            </View>
            {renderFeedback('account')}
          </View>
        ) : null}
      </View>

      {/* 7. Reset */}
      <View
        style={[
          styles.card,
          { backgroundColor: palette.cardBg, borderColor: palette.cardBorder },
        ]}
      >
        {renderAccordionHeader('reset', t('mypage.debugSecReset'))}

        {openSections.reset ? (
          <View style={styles.sectionBody}>
            {renderFeedback('reset')}

            {/* Spot picker for quiz_history (optional) and first_clear (required) */}
            <View
              style={[
                styles.subCard,
                { backgroundColor: palette.subCardBg, borderColor: palette.borderLight },
              ]}
            >
              <Text style={[styles.subLabel, { color: palette.textSub }]}>
                {t('mypage.debugResetSpotPickerLabel')}
              </Text>

              <View style={styles.selectedSpotRow}>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.selectedSpotText,
                    { color: selectedResetSpot ? palette.textMain : palette.textSub },
                  ]}
                >
                  {selectedResetSpot
                    ? t('mypage.debugSelectedSpot', selectedResetSpot)
                    : t('mypage.debugSpotUnselected')}
                </Text>
                {selectedResetSpot ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      setSelectedResetSpot(null);
                      if (
                        pendingResetConfirm === 'quiz_spot' ||
                        pendingResetConfirm === 'first_clear'
                      ) {
                        setPendingResetConfirm(null);
                      }
                    }}
                    style={({ pressed }) => [
                      styles.smallOutlineBtn,
                      {
                        backgroundColor: palette.neutralBtnBg,
                        borderColor: palette.neutralBtnBorder,
                      },
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={[styles.smallOutlineBtnText, { color: palette.textSub }]}>
                      {t('mypage.debugClearSelection')}
                    </Text>
                  </Pressable>
                ) : null}
              </View>

              <TextInput
                value={resetSpotSearch}
                onChangeText={(text) => {
                  setResetSpotSearch(text);
                  setResetSpotVisibleCount(LIST_PAGE_SIZE);
                }}
                placeholder={t('mypage.debugSearchPlaceholder')}
                placeholderTextColor={palette.placeholderText}
                autoCapitalize="none"
                autoCorrect={false}
                style={[
                  styles.input,
                  {
                    backgroundColor: palette.inputBg,
                    borderColor: palette.inputBorder,
                    color: palette.textMain,
                  },
                ]}
              />

              {spotsQuery.isLoading ? (
                <ActivityIndicator size="small" color={palette.primary} />
              ) : spotsQuery.isError ? (
                <Text style={[styles.errorText, { color: palette.dangerText }]}>
                  {t('mypage.debugLoadFailed')}
                </Text>
              ) : filteredResetSpots.length === 0 ? (
                <Text style={[styles.helperText, { color: palette.textSub }]}>
                  {t('mypage.debugNoMatch')}
                </Text>
              ) : (
                <View style={styles.listStack}>
                  {filteredResetSpots.slice(0, resetSpotVisibleCount).map((spot) => {
                    const spotId = Number(spot.id);
                    const isSelected = selectedResetSpot?.id === spotId;
                    return (
                      <View
                        key={spotId}
                        style={[
                          styles.listRow,
                          {
                            backgroundColor: palette.cardBg,
                            borderColor: isSelected ? palette.primary : palette.borderLight,
                          },
                        ]}
                      >
                        <View style={styles.listRowInfo}>
                          <Text
                            numberOfLines={1}
                            style={[styles.listRowTitle, { color: palette.textMain }]}
                          >
                            #{spotId} {spot.name}
                          </Text>
                          <Text
                            numberOfLines={1}
                            style={[styles.listRowSub, { color: palette.textSub }]}
                          >
                            {[spot.prefecture, spot.city].filter(Boolean).join(' ')}
                          </Text>
                        </View>
                        <Pressable
                          accessibilityRole="button"
                          onPress={() =>
                            setSelectedResetSpot({ id: spotId, name: String(spot.name ?? '') })
                          }
                          style={({ pressed }) => [
                            styles.smallOutlineBtn,
                            {
                              backgroundColor: isSelected
                                ? palette.primarySoftBg
                                : palette.neutralBtnBg,
                              borderColor: isSelected
                                ? palette.primarySoftBorder
                                : palette.neutralBtnBorder,
                            },
                            pressed && styles.pressed,
                          ]}
                        >
                          <Text
                            style={[
                              styles.smallOutlineBtnText,
                              {
                                color: isSelected
                                  ? palette.primarySoftText
                                  : palette.textMain,
                              },
                            ]}
                          >
                            {t('mypage.debugSelectSpot')}
                          </Text>
                        </Pressable>
                      </View>
                    );
                  })}

                  {filteredResetSpots.length > resetSpotVisibleCount ? (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => setResetSpotVisibleCount((c) => c + LIST_PAGE_SIZE)}
                      style={({ pressed }) => [
                        styles.showMoreBtn,
                        { borderColor: palette.borderLight },
                        pressed && styles.pressed,
                      ]}
                    >
                      <Text style={[styles.showMoreText, { color: palette.primary }]}>
                        {t('mypage.debugShowMore', {
                          count: filteredResetSpots.length - resetSpotVisibleCount,
                        })}
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              )}
            </View>

            {/* Reset action triggers */}
            <View style={styles.resetBtnColumn}>
              <Pressable
                accessibilityRole="button"
                disabled={isMutating || !selectedResetSpot}
                onPress={() => setPendingResetConfirm('quiz_spot')}
                style={({ pressed }) => [
                  styles.neutralBtn,
                  {
                    backgroundColor: palette.neutralBtnBg,
                    borderColor: palette.neutralBtnBorder,
                  },
                  (isMutating || !selectedResetSpot) && styles.disabled,
                  pressed && !isMutating && !!selectedResetSpot && styles.pressed,
                ]}
              >
                <Text style={[styles.neutralBtnText, { color: palette.textMain }]}>
                  {t('mypage.debugResetQuizSpotBtn')}
                </Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                disabled={isMutating}
                onPress={() => setPendingResetConfirm('quiz_all')}
                style={({ pressed }) => [
                  styles.neutralBtn,
                  {
                    backgroundColor: palette.neutralBtnBg,
                    borderColor: palette.neutralBtnBorder,
                  },
                  isMutating && styles.disabled,
                  pressed && !isMutating && styles.pressed,
                ]}
              >
                <Text style={[styles.neutralBtnText, { color: palette.textMain }]}>
                  {t('mypage.debugResetQuizAllBtn')}
                </Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                disabled={isMutating || !selectedResetSpot}
                onPress={() => setPendingResetConfirm('first_clear')}
                style={({ pressed }) => [
                  styles.dangerOutlineBtn,
                  {
                    backgroundColor: palette.neutralBtnBg,
                    borderColor: palette.warnBorder,
                  },
                  (isMutating || !selectedResetSpot) && styles.disabled,
                  pressed && !isMutating && !!selectedResetSpot && styles.pressed,
                ]}
              >
                <Text style={[styles.dangerOutlineBtnText, { color: palette.warnText }]}>
                  {t('mypage.debugResetFirstClearBtn')}
                </Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                disabled={isMutating}
                onPress={() => setPendingResetConfirm('achievements')}
                style={({ pressed }) => [
                  styles.neutralBtn,
                  {
                    backgroundColor: palette.neutralBtnBg,
                    borderColor: palette.neutralBtnBorder,
                  },
                  isMutating && styles.disabled,
                  pressed && !isMutating && styles.pressed,
                ]}
              >
                <Text style={[styles.neutralBtnText, { color: palette.textMain }]}>
                  {t('mypage.debugResetAchievementsBtn')}
                </Text>
              </Pressable>
            </View>

            {pendingResetConfirm && confirmResetText ? (
              <View
                style={[
                  styles.confirmBox,
                  {
                    backgroundColor:
                      pendingResetConfirm === 'first_clear'
                        ? palette.dangerBg
                        : palette.warnBg,
                    borderColor:
                      pendingResetConfirm === 'first_clear'
                        ? palette.dangerBorder
                        : palette.warnBorder,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.confirmText,
                    {
                      color:
                        pendingResetConfirm === 'first_clear'
                          ? palette.dangerText
                          : palette.warnText,
                    },
                  ]}
                >
                  {confirmResetText}
                </Text>
                <View style={styles.rowWrap}>
                  <Pressable
                    accessibilityRole="button"
                    disabled={isMutating}
                    onPress={() => void handleConfirmResetAction()}
                    style={({ pressed }) => [
                      styles.smallBtn,
                      { backgroundColor: palette.dangerSolid },
                      isMutating && styles.disabled,
                      pressed && !isMutating && styles.pressed,
                    ]}
                  >
                    <Text style={styles.smallBtnText}>{t('mypage.debugConfirmRun')}</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    disabled={isMutating}
                    onPress={() => setPendingResetConfirm(null)}
                    style={({ pressed }) => [
                      styles.smallOutlineBtn,
                      {
                        backgroundColor: palette.neutralBtnBg,
                        borderColor: palette.neutralBtnBorder,
                      },
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={[styles.smallOutlineBtnText, { color: palette.textMain }]}>
                      {t('common.cancel')}
                    </Text>
                  </Pressable>
                </View>
              </View>
            ) : null}

            {/* Play Data Reset (Strongest 2-step confirmation with RESET keyword) */}
            <View style={[styles.subDivider, { borderTopColor: palette.borderLight }]}>
              <Pressable
                accessibilityRole="button"
                disabled={isMutating}
                onPress={() => {
                  setPlayDataKeyword('');
                  setIsPlayDataOpen((prev) => !prev);
                }}
                style={({ pressed }) => [
                  styles.dangerOutlineBtn,
                  {
                    backgroundColor: palette.neutralBtnBg,
                    borderColor: palette.dangerBorder,
                  },
                  isMutating && styles.disabled,
                  pressed && !isMutating && styles.pressed,
                ]}
              >
                <Text style={[styles.dangerOutlineBtnText, { color: palette.dangerText }]}>
                  {t('mypage.debugResetPlayDataBtn')}
                </Text>
              </Pressable>

              {isPlayDataOpen ? (
                <View
                  style={[
                    styles.confirmBox,
                    {
                      backgroundColor: palette.dangerBg,
                      borderColor: palette.dangerBorder,
                    },
                  ]}
                >
                  <Text style={[styles.confirmText, { color: palette.dangerText }]}>
                    {t('mypage.debugResetPlayDataWarning')}
                  </Text>
                  <Text style={[styles.helperText, { color: palette.textMain }]}>
                    {t('mypage.debugResetPlayDataInstruction', {
                      keyword: DEBUG_PLAY_DATA_RESET_CONFIRM,
                    })}
                  </Text>
                  <TextInput
                    value={playDataKeyword}
                    onChangeText={setPlayDataKeyword}
                    placeholder={DEBUG_PLAY_DATA_RESET_CONFIRM}
                    placeholderTextColor={palette.placeholderText}
                    editable={!isMutating}
                    autoCapitalize="characters"
                    autoCorrect={false}
                    accessibilityLabel={t('mypage.debugResetPlayDataInputA11y', {
                      keyword: DEBUG_PLAY_DATA_RESET_CONFIRM,
                    })}
                    style={[
                      styles.input,
                      {
                        backgroundColor: palette.cardBg,
                        borderColor: palette.dangerBorder,
                        color: palette.textMain,
                      },
                    ]}
                  />
                  <View style={styles.rowWrap}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ disabled: !isPlayDataMatch || isMutating }}
                      disabled={!isPlayDataMatch || isMutating}
                      onPress={() => void handleSubmitPlayDataReset()}
                      style={({ pressed }) => [
                        styles.smallBtn,
                        { backgroundColor: palette.dangerSolid },
                        (!isPlayDataMatch || isMutating) && styles.disabled,
                        pressed && isPlayDataMatch && !isMutating && styles.pressed,
                      ]}
                    >
                      {resetPlayDataMut.isPending ? (
                        <ActivityIndicator size="small" color="#FFFFFF" />
                      ) : (
                        <Text style={styles.smallBtnText}>
                          {t('mypage.debugResetPlayDataConfirmBtn')}
                        </Text>
                      )}
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      disabled={isMutating}
                      onPress={() => {
                        setPlayDataKeyword('');
                        setIsPlayDataOpen(false);
                      }}
                      style={({ pressed }) => [
                        styles.smallOutlineBtn,
                        {
                          backgroundColor: palette.neutralBtnBg,
                          borderColor: palette.neutralBtnBorder,
                        },
                        pressed && styles.pressed,
                      ]}
                    >
                      <Text style={[styles.smallOutlineBtnText, { color: palette.textMain }]}>
                        {t('common.cancel')}
                      </Text>
                    </Pressable>
                  </View>
                </View>
              ) : null}
            </View>
          </View>
        ) : null}
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    width: '100%',
    gap: 12,
  },
  panelHeaderTitle: {
    fontSize: 12,
    fontWeight: '700',
    paddingHorizontal: 4,
    marginTop: 4,
  },
  card: {
    width: '100%',
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    gap: 12,
    shadowColor: '#081534',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.05,
    shadowRadius: 14,
    elevation: 2,
  },
  accordionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    minHeight: 28,
  },
  readOnlyHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  accordionTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    flex: 1,
  },
  accordionTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  chevronText: {
    fontSize: 12,
    fontWeight: '700',
  },
  badgePill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  badgePillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  sectionBody: {
    gap: 10,
  },
  bannerBox: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    gap: 4,
  },
  bannerTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  bannerSub: {
    fontSize: 12,
    fontWeight: '500',
    lineHeight: 18,
  },
  helperText: {
    fontSize: 12,
    lineHeight: 18,
  },
  errorText: {
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 18,
  },
  feedbackBox: {
    borderWidth: 1,
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  feedbackText: {
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 18,
  },
  subDivider: {
    borderTopWidth: 1,
    paddingTop: 10,
    gap: 8,
  },
  subCard: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    gap: 8,
  },
  subLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  fieldGroup: {
    gap: 6,
  },
  rowGap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  rowWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  flex1: {
    flex: 1,
    minWidth: 110,
  },
  input: {
    height: 40,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    fontSize: 14,
  },
  qtyInput: {
    width: 72,
    height: 36,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
    fontSize: 14,
    textAlign: 'center',
  },
  primaryBtn: {
    minHeight: 40,
    paddingVertical: 6,
    paddingHorizontal: 14,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  neutralBtn: {
    minHeight: 40,
    paddingVertical: 6,
    paddingHorizontal: 14,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  neutralBtnText: {
    fontSize: 13,
    fontWeight: '600',
  },
  dangerOutlineBtn: {
    minHeight: 40,
    paddingVertical: 6,
    paddingHorizontal: 14,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dangerOutlineBtnText: {
    fontSize: 13,
    fontWeight: '700',
  },
  smallBtn: {
    minHeight: 36,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 64,
  },
  smallBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  smallOutlineBtn: {
    minHeight: 36,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  smallOutlineBtnText: {
    fontSize: 12,
    fontWeight: '600',
  },
  confirmBox: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    gap: 10,
  },
  confirmText: {
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 18,
  },
  listStack: {
    gap: 8,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
  },
  listRowInfo: {
    flex: 1,
    gap: 3,
  },
  listRowTitle: {
    fontSize: 13,
    fontWeight: '600',
  },
  listRowSub: {
    fontSize: 11,
    flexShrink: 1,
  },
  inlineMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  statusPill: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  statusPillText: {
    fontSize: 10,
    fontWeight: '700',
  },
  showMoreBtn: {
    minHeight: 38,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  showMoreText: {
    fontSize: 12,
    fontWeight: '700',
  },
  itemCard: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    gap: 6,
  },
  itemHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  slotGroup: {
    gap: 6,
    marginTop: 4,
  },
  slotGroupTitle: {
    fontSize: 12,
    fontWeight: '700',
  },
  selectedSpotRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  selectedSpotText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
  },
  resetBtnColumn: {
    gap: 8,
  },
  pressed: {
    opacity: 0.75,
  },
  disabled: {
    opacity: 0.5,
  },
});
