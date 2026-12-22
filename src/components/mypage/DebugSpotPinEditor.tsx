import {
  Camera, type CameraRef, Layer, Map, Marker, RasterSource, TransformRequestManager,
} from '@maplibre/maplibre-react-native';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, useColorScheme, View,
} from 'react-native';

import {
  BASE_RASTER_MAP_STYLE, FACILITY_PREVIEW_MAP_ZOOM, MAP_3D_STYLE_LOAD_TIMEOUT_MS,
  OPENFREEMAP_LIBERTY_STYLE_URL, OSM_ATTRIBUTION, OSM_MAX_ZOOM, OSM_MIN_ZOOM,
  OSM_RASTER_TILE_URL, OSM_TILE_HOST_PATTERN, OSM_TILE_SIZE, OSM_USER_AGENT,
} from '@/constants/map';
import { useDebugUpdateSpot } from '@/hooks/use-debug';
import { useI18n } from '@/i18n';
import type {
  DebugSpotFlagReason, DebugSpotFlagStatus, DebugSpotItem, DebugSpotUpdateInput,
} from '@/lib/debug-api';

export const statusKeys = {
  unreviewed: 'mypage.debugSpotsStatusUnreviewed',
  adjusted: 'mypage.debugSpotsStatusAdjusted',
  accepted: 'mypage.debugSpotsStatusAccepted',
  recheck: 'mypage.debugSpotsStatusRecheck',
} as const;

/** Keep unexpected reason payloads readable in both list and detail views. */
export function reasonText(value: DebugSpotFlagReason): string {
  if (!value || typeof value !== 'object') return String(value ?? '');
  if (typeof value.reason === 'string' && value.reason.trim()) return value.reason;
  return Object.values(value).find((v): v is string => typeof v === 'string' && !!v.trim())
    ?? JSON.stringify(value);
}

function haversine(lat: number, lng: number, lat0: number, lng0: number) {
  const rad = Math.PI / 180;
  const a = Math.sin((lat - lat0) * rad / 2) ** 2
    + Math.cos(lat * rad) * Math.cos(lat0 * rad) * Math.sin((lng - lng0) * rad / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(a)));
}

function coordinate(text: string) {
  return /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(text.trim()) ? Number(text) : NaN;
}

interface Props {
  spot: DebugSpotItem;
  onBack: () => void;
}

/** Edits one staging pin and the review fields supported by its flag. */
export function DebugSpotPinEditor({ spot, onBack }: Props) {
  const { t } = useI18n();
  const dark = useColorScheme() === 'dark';
  const ink = { color: dark ? '#f1f5f9' : '#172033' };
  const error = { color: dark ? '#fca5a5' : '#b91c1c' };
  const { flag } = spot;
  const lat0 = flag?.original_latitude ?? spot.latitude;
  const lng0 = flag?.original_longitude ?? spot.longitude;
  const [latText, setLat] = useState(String(spot.latitude));
  const [lngText, setLng] = useState(String(spot.longitude));
  const [choice, setChoice] = useState<DebugSpotFlagStatus>();
  const [note, setNote] = useState(flag?.note ?? '');
  const [raster, setRaster] = useState(false);
  const [ready, setReady] = useState(false);
  const camera = useRef<CameraRef>(null);
  const update = useDebugUpdateSpot();
  const saved = update.data?.ok;
  const busy = update.isPending || !!saved;
  const lat = coordinate(latText);
  const lng = coordinate(lngText);
  const valid = Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  const moved = valid && (lat !== spot.latitude || lng !== spot.longitude);
  const distance = haversine(lat, lng, lat0, lng0);
  const status = choice ?? (moved ? 'adjusted' : flag?.status);
  const input: DebugSpotUpdateInput = { spot_id: spot.id };
  if (moved) {
    input.latitude = lat;
    input.longitude = lng;
  }
  if (flag && status && status !== flag.status) input.status = status;
  if (flag && note.trim() !== (flag.note ?? '')) input.note = note.trim();
  const disabled = busy || !valid || Object.keys(input).length === 1;

  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(onBack, 800);
    return () => clearTimeout(timer);
  }, [saved, onBack]);

  useEffect(() => {
    if (!raster) return;
    TransformRequestManager.addHeader({
      id: 'kankore-osm-user-agent',
      match: OSM_TILE_HOST_PATTERN,
      name: 'User-Agent',
      value: OSM_USER_AGENT,
    });
  }, [raster]);

  useEffect(() => {
    if (ready) return;
    const timer = setTimeout(() => {
      if (raster) setReady(true);
      else setRaster(true);
    }, MAP_3D_STYLE_LOAD_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [ready, raster]);

  useEffect(() => {
    if (valid && ready) camera.current?.jumpTo({ center: [lng, lat] });
  }, [lat, lng, valid, ready]);

  function move(longitude: number, latitude: number) {
    setLat(String(latitude));
    setLng(String(longitude));
  }

  return (
    <ScrollView style={{ backgroundColor: dark ? '#0f172a' : '#fff' }}
      contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Pressable disabled={busy} onPress={onBack} style={styles.button}>
        <Text style={ink}>{t('mypage.debugSpotBack')}</Text>
      </Pressable>
      <Text style={[styles.heading, ink]}>{spot.name} #{spot.id}</Text>
      <View style={styles.frame} pointerEvents={busy ? 'none' : 'auto'}>
        {/* This MapLibre Marker has no drag events. Tap the map to reposition it. */}
        <Map
          key={raster ? 'raster' : 'vector'}
          style={styles.flex}
          androidView="texture"
          mapStyle={raster ? BASE_RASTER_MAP_STYLE : OPENFREEMAP_LIBERTY_STYLE_URL}
          touchPitch={false}
          touchRotate={false}
          attribution
          onPress={event => move(...event.nativeEvent.lngLat)}
          onDidFinishLoadingStyle={() => setReady(true)}
          onDidFinishLoadingMap={() => setReady(true)}
          onDidFailLoadingMap={() => {
            setReady(raster);
            setRaster(true);
          }}
        >
          <Camera ref={camera} initialViewState={{
            center: [spot.longitude, spot.latitude], zoom: FACILITY_PREVIEW_MAP_ZOOM, pitch: 0,
          }} />
          {raster && (
            <RasterSource id="review-osm" tiles={[OSM_RASTER_TILE_URL]} tileSize={OSM_TILE_SIZE}
              minzoom={OSM_MIN_ZOOM} maxzoom={OSM_MAX_ZOOM} attribution={OSM_ATTRIBUTION}>
              <Layer id="review-raster" type="raster" />
            </RasterSource>
          )}
          {flag && (
            <Marker lngLat={[lng0, lat0]}>
              <View style={styles.original} />
            </Marker>
          )}
          {valid && (
            <Marker lngLat={[lng, lat]}>
              <View style={styles.current} />
            </Marker>
          )}
        </Map>
        {!ready && <ActivityIndicator style={StyleSheet.absoluteFill} pointerEvents="none" />}
      </View>
      <View style={styles.group}>
        {flag && <><View style={styles.original} /><Text style={ink}>{t('mypage.debugSpotOriginalPin')}</Text></>}
        <View style={styles.current} />
        <Text style={ink}>{t('mypage.debugSpotCurrentPin')}</Text>
      </View>
      {valid ? (
        <Text style={ink}>
          {t('mypage.debugSpotMovedDistance', { distance: distance.toFixed(distance >= 100 ? 0 : 1) })}
        </Text>
      ) : <Text style={error}>{t('mypage.debugInvalidCoords')}</Text>}
      <Pressable disabled={busy} style={styles.button} onPress={() => move(lng0, lat0)}>
        <Text style={ink}>{t('mypage.debugSpotResetPosition')}</Text>
      </Pressable>
      <View style={styles.group}>
        {([['mypage.debugLatPlaceholder', latText, setLat],
          ['mypage.debugLngPlaceholder', lngText, setLng]] as const).map(([key, value, change]) => (
          <View key={key} style={styles.flex}>
            <Text style={ink}>{t(key)}</Text>
            <TextInput style={[styles.button, ink]} keyboardType="numbers-and-punctuation"
              editable={!busy} value={value} onChangeText={change} accessibilityLabel={t(key)} />
          </View>
        ))}
      </View>
      {flag ? (
        <>
          <Text style={[styles.heading, ink]}>{t('mypage.debugSpotReasonsLabel')} · {flag.verdict}</Text>
          {flag.reasons.map((reason, i) => <Text key={i} style={ink}>{reasonText(reason)}</Text>)}
          <Text style={ink}>{t('mypage.debugSpotStatusLabel')} · {t(statusKeys[flag.status])}</Text>
          <View style={styles.group}>
            {(['adjusted', 'accepted', 'recheck'] as const).map(s => (
              <Pressable key={s} style={[styles.button, status === s && styles.active]}
                accessibilityState={{ selected: status === s }} disabled={busy} onPress={() => setChoice(s)}>
                <Text style={status === s ? styles.white : ink}>{t(statusKeys[s])}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={ink}>{t('mypage.debugSpotNoteLabel')}</Text>
          <TextInput style={[styles.button, ink]} multiline editable={!busy} value={note}
            placeholder={t('mypage.debugSpotNotePlaceholder')} onChangeText={setNote}
            placeholderTextColor={dark ? '#94a3b8' : '#64748b'} />
        </>
      ) : <Text style={ink}>{t('mypage.debugSpotNoFlag')}</Text>}
      <Pressable disabled={disabled} onPress={() => update.mutate(input)}
        style={[styles.button, styles.active, disabled && styles.disabled]}>
        {update.isPending ? <ActivityIndicator color="#fff" /> : (
          <Text style={styles.white}>{t(saved ? 'mypage.debugSpotSaveSuccess' : 'mypage.debugSpotSave')}</Text>
        )}
      </Pressable>
      {update.data?.ok === false && <Text style={error}>{update.data.message}</Text>}
      {update.isError && <Text style={error}>{t('mypage.debugActionFailed')}</Text>}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 52, gap: 12 },
  flex: { flex: 1 },
  heading: { fontWeight: '700', fontSize: 17 },
  frame: { height: 280, overflow: 'hidden', borderRadius: 12 },
  group: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  original: { width: 24, height: 24, borderRadius: 12, backgroundColor: '#64748b', borderColor: '#fff', borderWidth: 2 },
  current: { width: 16, height: 16, borderRadius: 8, backgroundColor: '#0369ed', borderColor: '#fff', borderWidth: 2 },
  button: { padding: 10, borderWidth: 1, borderColor: '#8292a6', borderRadius: 8, alignItems: 'center' },
  active: { backgroundColor: '#116950', borderColor: '#116950' },
  white: { color: '#fff', fontWeight: '600' },
  disabled: { opacity: 0.5 },
});
