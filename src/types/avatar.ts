export type AvatarSlotKey = 'tops' | 'bottoms' | 'shoes' | 'hat' | 'accessory' | 'hair';

export type AvatarDirection = 'front' | 'right' | 'back' | 'left';

export type AvatarUnlockType = 'initial' | 'level' | 'badge_count' | 'gacha' | 'season' | (string & {});

export type AvatarPageSubTab = 'avatar' | 'item' | 'gacha';

export interface AvatarSlotDefinition {
  readonly key: AvatarSlotKey;
  readonly label: string;
  readonly nullable: boolean;
}

export interface AvatarPartItem {
  code: string;
  name: string;
  image_path: string | null;
  unlock_type: AvatarUnlockType;
  unlock_value: number;
  unlocked: boolean;
  equipped: boolean;
}

export type AvatarSlotsMap = Record<AvatarSlotKey, AvatarPartItem[]>;

export type AvatarEquippedMap = Record<AvatarSlotKey, string | null>;

export type AvatarStateLayers = Record<AvatarDirection, string[]>;

export interface AvatarListSuccessResponse {
  status: 'success';
  logged_in: true;
  slots: Partial<Record<AvatarSlotKey, AvatarPartItem[]>>;
  equipped: Partial<Record<AvatarSlotKey, string | null>>;
  preview_layers: string[];
}

export interface AvatarGuestResponse {
  status: 'guest';
  logged_in: false;
}

export interface AvatarErrorResponse {
  status: 'error';
  message?: string;
}

export type AvatarListApiResponse =
  | AvatarListSuccessResponse
  | AvatarGuestResponse
  | AvatarErrorResponse;

export interface AvatarListData {
  loggedIn: boolean;
  slots: AvatarSlotsMap;
  equipped: AvatarEquippedMap;
  previewLayers: string[];
}

export interface AvatarStateSuccessResponse {
  status: 'success';
  logged_in: true;
  level: number;
  display_name: string;
  layers: Partial<Record<AvatarDirection, string[]>>;
}

export type AvatarStateApiResponse =
  | AvatarStateSuccessResponse
  | AvatarGuestResponse
  | AvatarErrorResponse;

export interface AvatarStateData {
  loggedIn: boolean;
  level: number;
  displayName: string;
  layers: AvatarStateLayers;
}

export interface AvatarSelectRequest {
  slot: AvatarSlotKey;
  code: string | null;
}

export interface AvatarSelectSuccessResponse {
  status: 'success';
  equipped: Partial<Record<AvatarSlotKey, string | null>>;
}

export type AvatarSelectApiResponse = AvatarSelectSuccessResponse | AvatarErrorResponse;

export interface AvatarCompositeLayer {
  key: 'base' | AvatarSlotKey | string;
  uri: string;
}
