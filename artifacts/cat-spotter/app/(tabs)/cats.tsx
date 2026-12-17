import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '@/hooks/useColors';
import { fonts, fontSizes, radii, spacing, borderWidths } from '@/constants/theme';
import { catListName, catNameInSentence } from '@/lib/catDisplayName';
import { useLanguage } from '@/context/LanguageContext';
import { useDevice } from '@/context/DeviceContext';
import { useOffline } from '@/context/OfflineContext';
import { useAppLocation } from '@/context/LocationContext';
import { useCatsWithCache } from '@/hooks/useCatsWithCache';
import { useUsedUpParam } from '@/hooks/useUsedUpParam';
import { LoadFailed } from '@/components/LoadFailed';
import { OfflineBanner } from '@/components/OfflineBanner';
import { CatCard } from '@/components/CatCard';
import { AppMap } from '@/components/AppMap';
import { DEFAULT_CELL_M, groupByCell } from '@/lib/cellShape';
import { useBannerAreaReserve } from '@/lib/bannerArea';
import { NeedsHelpLink } from '@/components/report/NeedsHelpLink';
import { NotificationBell } from '@/components/NotificationBell';
import { Chip } from '@/components/purropolis';
import { photoSource, SYROS_CENTER } from '@/lib/urls';
import {
  catalogueEmptyKey,
  catalogueMatches,
  effectiveFilter,
  type CatalogueFilter,
} from '@/lib/spotted';
import {
  useGetProfile,
  getGetProfileQueryKey,
} from '@workspace/api-client-react';
import { decorative, spokenText } from '@/lib/a11yText';

/** How long the search box must be still before the map refits (SYC-573). */
export const MAP_SEARCH_SETTLE_MS = 400;

/** The `?filter=` values a link from Home may send. */
const LINK_FILTERS = ['all', 'spotted', 'firstFinds'] as const;

// Cat-alog filters (`CatalogueFilter`). The design also shows "Needs vet" /
// "Desexed" filters, but health status is not modelled on cats yet (tracked
// separately), so those two are deliberately absent rather than rendered as
// controls that do nothing.

export default function CatalogScreen() {
  const colors = useColors();
  const { t, language } = useLanguage();
  const router = useRouter();
  // "Spotted", "First finds" and "See all" on Home open this screen with ?filter=.
  const params = useLocalSearchParams<{ filter?: string }>();
  const insets = useSafeAreaInsets();
  const bannerReserve = useBannerAreaReserve();
  const { coords } = useAppLocation();
  const { cats, isLoading, loadFailed, retry } = useCatsWithCache(
    coords?.latitude,
    coords?.longitude,
  );
  const { deviceId } = useDevice();
  const { isOnline } = useOffline();
  const [search, setSearch] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [filter, setFilter] = useState<CatalogueFilter>('all');
  const [showMap, setShowMap] = useState(false);

  const profileQuery = useGetProfile(deviceId ?? '', {
    query: {
      enabled: !!deviceId && isOnline,
      queryKey: getGetProfileQueryKey(deviceId ?? ''),
    },
  });
  const profile = profileQuery.data;
  // Mirror Home's guard exactly: an older server can return a profile
  // without `spottedCatIds`, so stamps and the "Not spotted yet" chip must
  // depend on the array actually being present, not just on the profile
  // existing. Unknown is not zero.
  const hasCollectionData = Array.isArray(profile?.spottedCatIds);
  const spottedIds = useMemo(
    () => new Set(profile?.spottedCatIds ?? []),
    [profile?.spottedCatIds],
  );

  const spotterCode = profile?.spotterCode ?? undefined;

  // Derived, not stored: if the profile goes away the chip disappears and
  // the list falls back to All; when it returns the choice is still there.
  // So a tap from Home on a cold start shows All until the profile arrives,
  // then the chosen list; if it never arrives, All stays.
  const applied = effectiveFilter(filter, { hasCollectionData, spotterCode });

  // Tab screens stay mounted and the param sticks, so it is used up once applied;
  // otherwise a second tap from Home would not change it and nothing would happen.
  const chipScrollRef = useRef<ScrollView>(null);
  useUsedUpParam(
    params.filter,
    LINK_FILTERS,
    (value) => {
      setFilter(value as CatalogueFilter);
      setSearch('');
      // The row may have been scrolled along; the chosen chip sits near its start.
      chipScrollRef.current?.scrollTo({ x: 0, animated: false });
    },
    () => router.setParams({ filter: undefined }),
  );

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return cats.filter((c) =>
      catalogueMatches(c, { query, filter: applied, spottedIds, language, spotterCode }),
    );
  }, [cats, search, applied, spottedIds, language, spotterCode]);

  const emptyKey = catalogueEmptyKey({
    filter: applied,
    hasCoords: !!coords,
    catCount: cats.length,
    search,
  });

  // The map opens on the cats being shown, not on the phone (SYC-573): the
  // phone's position is only the dot. So the starting view is the island and
  // never depends on `coords`; the fit moves it once the cats are known.
  const initialRegion = {
    latitude: SYROS_CENTER.latitude,
    longitude: SYROS_CENTER.longitude,
    latitudeDelta: 0.06,
    longitudeDelta: 0.06,
  };

  // Typing refits the MapLibre map only once it has settled, so it doesn't reload its tiles on every keystroke.
  const [settledSearch, setSettledSearch] = useState('');
  useEffect(() => {
    const id = setTimeout(() => setSettledSearch(search.trim().toLowerCase()), MAP_SEARCH_SETTLE_MS);
    return () => clearTimeout(id);
  }, [search]);
  const fitKey = `${applied}|${settledSearch}`;

  // Web only: tapping a square shared by several cats narrows the strip to
  // them. It resets whenever the fit key changes (a chip or a settled search).
  const [strip, setStrip] = useState<{ forKey: string; ids: number[] } | null>(null);
  const stripIds = strip && strip.forKey === fitKey ? strip.ids : null;

  const filters: { key: CatalogueFilter; label: string }[] = [
    { key: 'all', label: t('filterAll') },
    ...(hasCollectionData ? [{ key: 'spotted' as const, label: t('statSpotted') }] : []),
    ...(spotterCode ? [{ key: 'firstFinds' as const, label: t('statFirstFinds') }] : []),
    { key: 'nearby', label: t('filterNearMe') },
    { key: 'homed', label: t('filterHasHome') },
    { key: 'noHome', label: t('filterNoHome') },
    ...(hasCollectionData
      ? [{ key: 'notSpotted' as const, label: t('filterNotSpotted') }]
      : []),
  ];

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { paddingTop: insets.top + bannerReserve + 8 }]}>
        <View style={styles.headerRow}>
          <View style={styles.titleBlock}>
            <Text
              role="heading"
              accessibilityLabel={spokenText(t('catalogTitle'))}
              style={[styles.title, { color: colors.foreground }]}
            >
              {t('catalogTitle')}
            </Text>
            {/* SYC-508: "0 cats on Syros" isn't true when nothing loaded. */}
            {!loadFailed && (
              <Text style={[styles.count, { color: colors.mutedForeground }]}>
                {t('catalogCount').replace('{n}', String(cats.length))}
              </Text>
            )}
          </View>
          <View style={styles.headerActions}>
            <Pressable
              onPress={() => setShowMap((v) => !v)}
              accessibilityRole="button"
              accessibilityLabel={showMap ? t('viewList') : t('viewMap')}
              // The button is about 35px tall; the padding makes the tap area 44pt
              // and the negative margin keeps the header where it was (SYC-644).
              style={styles.toggleTapArea}
            >
              <View
                style={[
                  styles.toggle,
                  { borderColor: colors.border, backgroundColor: colors.card },
                ]}
              >
                <Feather
                  name={showMap ? 'list' : 'map'}
                  size={16}
                  color={colors.foreground}
                />
                <Text style={[styles.toggleText, { color: colors.foreground }]}>
                  {showMap ? t('viewList') : t('viewMap')}
                </Text>
              </View>
            </Pressable>
            <NotificationBell />
          </View>
        </View>

        <View
          style={[
            styles.searchBox,
            {
              backgroundColor: colors.card,
              borderColor: searchFocused ? colors.primary : colors.controlBorder,
              borderWidth: searchFocused ? borderWidths.thick : borderWidths.thin,
            },
          ]}
        >
          <Feather name="search" size={16} color={colors.mutedForeground} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setSearchFocused(false)}
            accessibilityLabel={t('catalogSearchLabel')}
            placeholder={t('catalogSearchPlaceholder')}
            placeholderTextColor={colors.mutedForeground}
            style={[styles.searchInput, { color: colors.foreground }]}
          />
          {search.length > 0 && (
            <Pressable
              onPress={() => setSearch('')}
              accessibilityRole="button"
              accessibilityLabel={t('clear')}
              style={styles.clearHit}
            >
              <Feather name="x" size={16} color={colors.mutedForeground} />
            </Pressable>
          )}
        </View>

        <ScrollView
          ref={chipScrollRef}
          horizontal
          showsHorizontalScrollIndicator={false}
          // Each chip's tap area is 5px taller than the pill. The padding keeps it
          // inside the scroll view; the negative margin gives the space back.
          style={styles.chipScroll}
          contentContainerStyle={styles.chipRow}
        >
          {filters.map((f) => (
            <Chip
              key={f.key}
              label={f.label}
              active={applied === f.key}
              onPress={() => setFilter(f.key)}
            />
          ))}
        </ScrollView>
      </View>

      <OfflineBanner />

      {/* SYC-42: quiet, never the biggest thing on screen (spec §4.1). */}
      {showMap && (
        <View style={{ paddingHorizontal: 16, paddingBottom: 6 }}>
          <NeedsHelpLink />
        </View>
      )}

      {isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.primary} />
        </View>
      ) : loadFailed ? (
        // SYC-508 §3.1: before every empty message and the map, none of which
        // is true when nothing loaded.
        <View style={{ flex: 1, paddingBottom: insets.bottom + (Platform.OS === 'web' ? 100 : 90) }}>
          <LoadFailed size="full" onRetry={retry} testID="catalogue-load-failed" />
        </View>
      ) : showMap ? (
        // AppMap pins its marker strip to the bottom of its own box, so the box
        // has to stop above the tab bar or the strip hides behind it.
        <View
          style={{
            flex: 1,
            paddingBottom: insets.bottom + (Platform.OS === 'web' ? 100 : 90),
          }}
        >
          {filtered.length === 0 && (emptyKey === 'filterNotSpottedAllDone' ||
            emptyKey === 'filterNoHomeEmpty' ||
            emptyKey === 'filterSpottedEmpty' ||
            emptyKey === 'filterFirstFindsEmpty') && (
            <View
              style={[styles.mapMessage, { backgroundColor: colors.card }]}
              pointerEvents="none"
            >
              <Text style={styles.emptyIcon} allowFontScaling={false} {...decorative}>
                🐾
              </Text>
              <Text style={[styles.empty, { color: colors.mutedForeground }]}>
                {t(emptyKey)}
              </Text>
            </View>
          )}
          <AppMap
            fitKey={fitKey}
            latitude={initialRegion.latitude}
            longitude={initialRegion.longitude}
            latitudeDelta={initialRegion.latitudeDelta}
            longitudeDelta={initialRegion.longitudeDelta}
            showsUserLocation
            markerBorderColor={colors.primary}
            // Data spine PR 6 (spec §6.2): each cat is somewhere in its
            // published cell, drawn as that cell. Cats sharing a cell share
            // one drawn area; tapping it opens the first of them.
            areas={groupByCell(filtered).map((group) => {
              const shared = group.length > 1;
              return {
                id: `${group[0]!.lat},${group[0]!.lng}`,
                latitude: group[0]!.lat,
                longitude: group[0]!.lng,
                sizeMetres: group[0]!.locationCellM ?? DEFAULT_CELL_M,
                // "3 cats" on a shared square (decision D6); the map hides it
                // while the square is narrower than 40 px.
                label: shared ? t('catsInArea').replace('{n}', String(group.length)) : undefined,
                count: shared ? group.length : undefined,
                selected: !!stripIds && group.every((c) => stripIds.includes(c.id)),
                accessibilityLabel: shared
                  ? t('areaWithCats').replace('{n}', String(group.length))
                  : t('areaOfCat').replace('{name}', catNameInSentence(group[0]!)),
                onPress: () => {
                  if (shared && Platform.OS === 'web') {
                    // D4: the web strip narrows to the cats in this square.
                    setStrip({ forKey: fitKey, ids: group.map((c) => c.id) });
                    return;
                  }
                  router.push({
                    pathname: '/cat/[id]',
                    params: { id: String(group[0]!.id) },
                  });
                },
              };
            })}
            stripAction={stripIds ? { label: t('mapShowAll'), onPress: () => setStrip(null) } : undefined}
            // On web, markers are the tappable strip under the map. On native
            // they would be photo pins at the cell centre, which the cell
            // replaces (spec §10.7: "drawn as that cell, never as a pin";
            // review of #95, finding 6), so native shows the cells only.
            markers={Platform.OS !== 'web' ? [] : filtered.filter((cat) => !stripIds || stripIds.includes(cat.id)).map((cat) => ({
              id: String(cat.id),
              latitude: cat.lat,
              longitude: cat.lng,
              title: catListName(cat, t),
              image: photoSource(cat.photoUrl),
              onPress: () =>
                router.push({
                  pathname: '/cat/[id]',
                  params: { id: String(cat.id) },
                }),
            }))}
          />
        </View>
      ) : filtered.length === 0 ? (
        <View style={styles.center}>
          <Text style={styles.emptyIcon} allowFontScaling={false} {...decorative}>
            🐾
          </Text>
          <Text style={[styles.empty, { color: colors.mutedForeground }]}>
            {t(emptyKey)}
          </Text>
        </View>
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(c) => String(c.id)}
          numColumns={2}
          columnWrapperStyle={styles.row}
          contentContainerStyle={{
            padding: spacing[3],
            paddingBottom: insets.bottom + (Platform.OS === 'web' ? 110 : 100),
          }}
          renderItem={({ item }) => (
            <View style={styles.gridItem}>
              <CatCard
                cat={item}
                spotted={hasCollectionData ? spottedIds.has(item.id) : undefined}
              />
            </View>
          )}
        />
      )}
    </View>
  );
}

// Extra tap area above and below the 35px chips and the Map/List button, so each is
// 44pt to tap (SYC-644). Same value as Chip's own.
const CHIP_TAP_PAD = 5;

const styles = StyleSheet.create({
  // SYC-509: 44pt tap area around a 16pt icon; the negative margins keep the row height without covering the text beside it.
  clearHit: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginVertical: -14, marginHorizontal: -4 },
  container: { flex: 1 },
  header: {
    paddingHorizontal: spacing[4],
    paddingBottom: spacing[3],
    gap: spacing[3],
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: spacing[2],
  },
  titleBlock: { flexShrink: 1 },
  title: { fontSize: 23, fontFamily: fonts.displayBold },
  count: { fontSize: fontSizes.xs, fontFamily: fonts.body, marginTop: 2 },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
  },
  toggleTapArea: { paddingVertical: CHIP_TAP_PAD, marginVertical: -CHIP_TAP_PAD },
  toggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing[3],
    paddingVertical: 7,
    borderRadius: radii.pill,
    borderWidth: borderWidths.thin,
  },
  toggleText: { fontFamily: fonts.displaySemiBold, fontSize: fontSizes.xs },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
    borderRadius: radii.pill,
    paddingHorizontal: spacing[4],
  },
  // The whole 44px box is the text box, not a thin strip inside it (SYC-815).
  searchInput: {
    flex: 1,
    minHeight: 44,
    fontSize: fontSizes.sm,
    fontFamily: fonts.body,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : {}),
  },
  chipScroll: { marginVertical: -CHIP_TAP_PAD, flexGrow: 0 },
  chipRow: { gap: spacing[2], paddingRight: spacing[4], paddingVertical: CHIP_TAP_PAD },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing[3],
    padding: spacing[6],
  },
  emptyIcon: { fontSize: 40, opacity: 0.5 },
  empty: {
    fontSize: fontSizes.sm,
    fontFamily: fonts.body,
    textAlign: 'center',
  },
  row: { gap: spacing[3], marginBottom: spacing[3] },
  gridItem: { flex: 1, position: 'relative' },
  mapMessage: {
    position: 'absolute',
    top: spacing[3],
    left: spacing[4],
    right: spacing[4],
    zIndex: 1,
    // Android draws the native map above zIndex alone.
    elevation: 4,
    alignItems: 'center',
    gap: spacing[2],
    padding: spacing[4],
    borderRadius: radii.lg,
  },
});
