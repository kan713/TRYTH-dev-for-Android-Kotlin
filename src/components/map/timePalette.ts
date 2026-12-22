import type { TimeBlend } from './brightnessModel';

type Context = 'default' | 'label-text' | 'label-halo';
type RGB = [number, number, number];
type Pair = [string, string];

const targets: Record<Context, Record<string, Pair>> = {
  default: {
    efede1: ['f2dfba', '131b2e'],
    c4dcae: ['bccb96', '1e2e26'],
    aecf9c: ['a9bf85', '24382c'],
    e4f1d7: ['d9e2b8', '2a4034'],
    f4f0e4: ['f0deb6', '182238'],
    e9e2ce: ['ead9ae', '1a2438'],
    ffddee: ['f5d9c0', '33222e'],
    dee3cd: ['dce0bc', '1c2833'],
    e0ecec: ['e8e4d2', '26343e'],
    f7efc3: ['f7e3a1', '2e2c1e'],
    a9c7d1: ['9fb4bc', '0f2c40'],
    '22384a': ['24344c', '2c3e55'],
    cfc7b0: ['d8bc96', '2e3c55'],
    ffffff: ['fff3dc', '8fa1b5'],
    f6eccb: ['f7e7bc', '7a6c4a'],
    efd9a0: ['f0be78', '9a8657'],
    '33566b': ['2e4a63', '527a9e'],
    '8a94a0': ['8b8b84', '5e7185'],
    '9aa5ad': ['a3a094', '4a5a72'],
    dcd4c2: ['e3cfa8', '26334c'],
    c6bba2: ['d3be96', '33445f'],
    b4c4ce: ['c9bba6', '31435f'],
    b8c3d1: ['c4bba9', '2e405c'],
  },
  'label-text': { '22384a': ['26303f', 'd9dee8'] },
  'label-halo': { efede1: ['f2dfba', '131b2e'] },
};

const fallback: Record<Context, [string, number, string, number]> = {
  default: ['ff9a3c', 0.12, '0b1026', 0.6],
  'label-text': ['ff9a3c', 0.08, 'd9dee8', 0.75],
  'label-halo': ['f2dfba', 0.25, '0b1026', 0.7],
};

function rgb(hex: string): RGB {
  const n = parseInt(hex, 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
}

function hex(color: RGB) {
  return color.map((v) => v.toString(16).padStart(2, '0')).join('');
}

export function trackLineColorForBlend({ warmth, darkness }: TimeBlend): string {
  const dusk = mix(rgb('15803D'), rgb('94D849'), warmth);
  const [r, g, b] = mix(dusk, rgb('63FFBB'), darkness);
  return '#' + hex([Math.round(r), Math.round(g), Math.round(b)]).toUpperCase();
}

function parseColor(input: string): { day: RGB; alpha?: string } | null {
  const value = input.trim().toLowerCase();
  if (/^#(?:[\da-f]{3}|[\da-f]{6})$/.test(value)) {
    const digits = value.slice(1);
    return { day: rgb(digits.length === 3 ? digits.replace(/./g, '$&$&') : digits) };
  }

  const match = /^rgb(a?)\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*(\d*\.?\d+)\s*)?\)$/.exec(value);
  if (!match || Boolean(match[1]) !== Boolean(match[5])) return null;
  const day: RGB = [Number(match[2]), Number(match[3]), Number(match[4])];
  if (day.some((v) => v > 255) || Number(match[5]) > 1) return null;
  return { day, alpha: match[5] };
}

function mix(a: RGB, b: RGB, t: number): RGB {
  const channel = (i: number) => a[i] + (b[i] - a[i]) * t;
  return [channel(0), channel(1), channel(2)];
}

function resolveTargets(day: RGB, context: Context, alpha?: string) {
  const key = hex(day);
  // The bundled translucent fill shares its RGB with the opaque #e9e2ce fill.
  if (context === 'default' && key === 'e9e2ce' && alpha !== undefined) {
    return { evening: rgb('e8d2a8'), night: rgb('1c2840') };
  }
  const pair = targets[context][key];
  if (pair) return { evening: rgb(pair[0]), night: rgb(pair[1]) };
  const [evening, warmth, night, darkness] = fallback[context];
  return { evening: mix(day, rgb(evening), warmth), night: mix(day, rgb(night), darkness) };
}

export function gradeColor(dayColor: string, blend: TimeBlend, context: Context = 'default'): string {
  const parsed = parseColor(dayColor);
  if (!parsed) return dayColor;
  const { day, alpha } = parsed;
  const { evening, night } = resolveTargets(day, context, alpha);
  const graded = mix(mix(day, evening, blend.warmth), night, blend.darkness);
  const rounded: RGB = [Math.round(graded[0]), Math.round(graded[1]), Math.round(graded[2])];
  return alpha === undefined ? '#' + hex(rounded) : 'rgba(' + rounded.join(', ') + ', ' + alpha + ')';
}

interface Layer {
  id: string;
  type: string;
  paint?: Record<string, unknown>;
}

function gradeValue(value: unknown, blend: TimeBlend, context: Context): unknown {
  if (Array.isArray(value)) return value.map((item) => gradeValue(item, blend, context));
  return typeof value === 'string' ? gradeColor(value, blend, context) : value;
}

function dimRaster(value: unknown, darkness: number) {
  if (!Array.isArray(value) || value.length < 7 || value.length % 2 !== 1
    || value[0] !== 'interpolate' || !Array.isArray(value[1])
    || !Array.isArray(value[2]) || value[2].length !== 1 || value[2][0] !== 'zoom'
    || !value.slice(3).every((item) => typeof item === 'number')) return;
  for (let i = 4; i < value.length; i += 2) value[i] *= 1 - 0.5 * darkness;
}

export function gradeStyleColors<T>(style: T, blend: TimeBlend): T {
  if (!blend.warmth && !blend.darkness) return style;
  const copy: T & { layers?: Layer[] } = JSON.parse(JSON.stringify(style));
  for (const { id, type, paint } of copy.layers ?? []) {
    if (!paint) continue;
    if (id === 'natural_earth' && type === 'raster') {
      dimRaster(paint['raster-opacity'], blend.darkness);
    }
    for (const key of Object.keys(paint)) {
      if (!key.includes('color')) continue;
      const context = key === 'text-color' ? 'label-text'
        : key === 'text-halo-color' ? 'label-halo' : 'default';
      paint[key] = gradeValue(paint[key], blend, context);
    }
  }
  return copy;
}
