import {
  createAudioPlayer,
  setAudioModeAsync,
  type AudioPlayer,
  type AudioSource,
} from 'expo-audio';

/**
 * Shared sound effects module reproducing Web `html/script/common/sound.js` (PR #344 / Issue #339).
 *
 * Design parity with Web:
 * - No user-facing ON/OFF toggle; sounds always play (respecting the device silent switch).
 * - File-based MP3 sounds (`badge`, `avatarSelect`, `avatarRemove`) use their Web volume and
 *   playback rate, falling back to their synthesized WAV pattern (`badgeFallback` / `select`)
 *   if playback fails.
 * - Pre-rendered WAV pattern sounds (`inRange`, `select`, `success`, `fail`, `error`, `levelUp`,
 *   `gacha`, `coin`, `badgeFallback`) already bake in the WebAudio note tables, envelopes, and
 *   master gain (0.16), so they play at volume 1.0.
 * - 100 ms same-name repeat suppression, exempting `badge` and `levelUp`.
 * - Optional `delayMs` scheduling (e.g. `levelUp` delayed after `badge` / `fail`).
 * - One reusable `AudioPlayer` per sound key; seeks to 0 before each replay.
 */

export type FileSoundName = 'badge' | 'avatarSelect' | 'avatarRemove';

export type PatternSoundName =
  | 'inRange'
  | 'select'
  | 'success'
  | 'fail'
  | 'error'
  | 'levelUp'
  | 'gacha'
  | 'coin'
  | 'badgeFallback';

export type SoundName = FileSoundName | Exclude<PatternSoundName, 'badgeFallback'>;

type InternalSoundName = FileSoundName | PatternSoundName;

export interface PlaySoundOptions {
  delayMs?: number;
}

interface BaseSoundConfig {
  readonly source: AudioSource;
  readonly volume: number;
  readonly playbackRate: number;
}

interface FileSoundConfig extends BaseSoundConfig {
  readonly kind: 'file';
  readonly fallback: PatternSoundName;
}

interface PatternSoundConfig extends BaseSoundConfig {
  readonly kind: 'pattern';
}

type SoundConfig = FileSoundConfig | PatternSoundConfig;

const REPEAT_SUPPRESSION_MS = 100;

const BADGE_GET_ASSET: AudioSource = require('@/assets/sounds/badge-get.mp3');
const AVATAR_SELECT_ASSET: AudioSource = require('@/assets/sounds/avatar-select.mp3');

const SOUND_CONFIGS: Readonly<Record<InternalSoundName, SoundConfig>> = {
  badge: {
    kind: 'file',
    source: BADGE_GET_ASSET,
    volume: 0.85,
    playbackRate: 1,
    fallback: 'badgeFallback',
  },
  avatarSelect: {
    kind: 'file',
    source: AVATAR_SELECT_ASSET,
    volume: 0.9,
    playbackRate: 1,
    fallback: 'select',
  },
  avatarRemove: {
    kind: 'file',
    source: AVATAR_SELECT_ASSET,
    volume: 0.7,
    playbackRate: 0.85,
    fallback: 'select',
  },
  inRange: {
    kind: 'pattern',
    source: require('@/assets/sounds/inRange.wav'),
    volume: 1,
    playbackRate: 1,
  },
  select: {
    kind: 'pattern',
    source: require('@/assets/sounds/select.wav'),
    volume: 1,
    playbackRate: 1,
  },
  success: {
    kind: 'pattern',
    source: require('@/assets/sounds/success.wav'),
    volume: 1,
    playbackRate: 1,
  },
  fail: {
    kind: 'pattern',
    source: require('@/assets/sounds/fail.wav'),
    volume: 1,
    playbackRate: 1,
  },
  error: {
    kind: 'pattern',
    source: require('@/assets/sounds/error.wav'),
    volume: 1,
    playbackRate: 1,
  },
  levelUp: {
    kind: 'pattern',
    source: require('@/assets/sounds/levelUp.wav'),
    volume: 1,
    playbackRate: 1,
  },
  gacha: {
    kind: 'pattern',
    source: require('@/assets/sounds/gacha.wav'),
    volume: 1,
    playbackRate: 1,
  },
  coin: {
    kind: 'pattern',
    source: require('@/assets/sounds/coin.wav'),
    volume: 1,
    playbackRate: 1,
  },
  badgeFallback: {
    kind: 'pattern',
    source: require('@/assets/sounds/badgeFallback.wav'),
    volume: 1,
    playbackRate: 1,
  },
};

const PRELOAD_SOUND_NAMES: readonly SoundName[] = [
  'badge',
  'avatarSelect',
  'avatarRemove',
  'inRange',
  'select',
  'success',
  'fail',
  'error',
  'levelUp',
  'gacha',
  'coin',
];

const playersByName = new Map<InternalSoundName, AudioPlayer>();
const erroredPlayers = new Set<InternalSoundName>();
const lastPlayedAt = new Map<SoundName, number>();
const playSeqByName = new Map<InternalSoundName, number>();

let audioModeConfigured = false;
let hasPreloaded = false;

function configureEffectAudioMode(): void {
  if (audioModeConfigured) {
    return;
  }
  audioModeConfigured = true;

  // Effect sounds must respect the device silent switch (`playsInSilentMode: false`)
  // and mix cleanly with any background audio (`interruptionMode: 'mixWithOthers'`).
  void setAudioModeAsync({
    playsInSilentMode: false,
    interruptionMode: 'mixWithOthers',
    shouldPlayInBackground: false,
    allowsRecording: false,
  }).catch(() => {
    audioModeConfigured = false;
  });
}

/**
 * Re-applies the effect-sound audio mode. `expo-video` may leave the shared
 * iOS audio session in `.playback` after a gacha video; calling this restores
 * silent-switch-respecting behavior for the effect sounds played right after
 * the video.
 */
export function restoreEffectAudioMode(): void {
  audioModeConfigured = false;
  configureEffectAudioMode();
}

function ensurePlayer(name: InternalSoundName): AudioPlayer | null {
  const existing = playersByName.get(name);
  if (existing) {
    return existing;
  }

  const config = SOUND_CONFIGS[name];
  if (!config) {
    return null;
  }

  try {
    const player = createAudioPlayer(config.source, {
      allowsExternalPlayback: false,
      keepAudioSessionActive: false,
    });
    player.loop = false;
    player.volume = config.volume;
    if (config.playbackRate !== 1) {
      player.setPlaybackRate(config.playbackRate);
    }
    player.addListener('playbackStatusUpdate', (status) => {
      if (status.error) {
        erroredPlayers.add(name);
      } else if (status.isLoaded) {
        erroredPlayers.delete(name);
      }
    });
    playersByName.set(name, player);
    return player;
  } catch {
    return null;
  }
}

function playInternal(name: InternalSoundName, allowFallback: boolean): void {
  configureEffectAudioMode();

  const config = SOUND_CONFIGS[name];
  if (!config) {
    return;
  }

  const triggerFallback = () => {
    if (allowFallback && config.kind === 'file') {
      playInternal(config.fallback, false);
    }
  };

  if (erroredPlayers.has(name)) {
    triggerFallback();
    return;
  }

  const player = ensurePlayer(name);
  if (!player) {
    triggerFallback();
    return;
  }

  try {
    if (player.currentStatus?.error) {
      erroredPlayers.add(name);
      triggerFallback();
      return;
    }

    const nextSeq = (playSeqByName.get(name) ?? 0) + 1;
    playSeqByName.set(name, nextSeq);

    player.volume = config.volume;
    if (config.playbackRate !== 1) {
      player.setPlaybackRate(config.playbackRate);
    }

    if (player.playing) {
      player.pause();
    }

    void player
      .seekTo(0)
      .then(() => {
        if (playSeqByName.get(name) !== nextSeq) {
          return;
        }
        if (erroredPlayers.has(name) || player.currentStatus?.error) {
          triggerFallback();
          return;
        }
        player.play();
      })
      .catch(() => {
        if (playSeqByName.get(name) === nextSeq) {
          triggerFallback();
        }
      });
  } catch {
    triggerFallback();
  }
}

/**
 * Preloads all primary sound effect players once at app startup so the first
 * user-triggered sound plays without initial asset decode delay.
 */
export function preloadSounds(): void {
  if (hasPreloaded) {
    return;
  }
  hasPreloaded = true;
  configureEffectAudioMode();
  for (const name of PRELOAD_SOUND_NAMES) {
    ensurePlayer(name);
  }
}

/**
 * Plays a named Kankore sound effect with exact Web `KankoreSound.play` semantics:
 * - Suppresses duplicate plays of the same sound within 100 ms (except `badge` and `levelUp`).
 * - Supports optional `delayMs` scheduling.
 * - Automatically falls back to synthesized WAV patterns if an MP3 file sound fails.
 */
export function playSound(name: SoundName, options: PlaySoundOptions = {}): boolean {
  if (!Object.prototype.hasOwnProperty.call(SOUND_CONFIGS, name)) {
    return false;
  }

  const now = Date.now();
  const previous = lastPlayedAt.get(name) ?? 0;
  if (name !== 'badge' && name !== 'levelUp' && now - previous < REPEAT_SUPPRESSION_MS) {
    return false;
  }
  lastPlayedAt.set(name, now);

  const delayMs = Math.max(0, Number(options.delayMs) || 0);
  const run = () => {
    playInternal(name, true);
  };

  if (delayMs > 0) {
    setTimeout(run, delayMs);
  } else {
    run();
  }

  return true;
}
