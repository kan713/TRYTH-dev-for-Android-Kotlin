import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import { registerPushToken, unregisterPushToken } from '@/lib/notifications-api';

const OPT_IN = 'push.optIn';
const TOKEN = 'push.token';
const options = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };
const supported = Platform.OS === 'ios' || Platform.OS === 'android';
let generation = 0;

export function getExpoProjectId(): string | undefined {
  const id = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  return typeof id === 'string' ? id : undefined;
}

export async function isPushOptIn(): Promise<boolean> {
  return supported && (await SecureStore.getItemAsync(OPT_IN, options).catch(() => null)) === '1';
}

async function registerToken(version: number): Promise<void> {
  const projectId = getExpoProjectId();
  if (!projectId || version !== generation) return;
  const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
  if (version !== generation) return;
  await registerPushToken(data);
  if (version !== generation) {
    await unregisterPushToken(data);
    return;
  }
  await SecureStore.setItemAsync(TOKEN, data, options);
}

export async function registerCurrentDeviceToken(): Promise<void> {
  const version = generation;
  try {
    if (!(await isPushOptIn())) return;
    if ((await Notifications.getPermissionsAsync()).status === 'granted') {
      await registerToken(version);
    }
  } catch {
    // Retry on the next sign-in.
  }
}

export async function enableNotifications(): Promise<'granted' | 'denied' | 'unavailable'> {
  if (!supported) return 'unavailable';
  const version = generation;
  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'Default',
        // eslint-disable-next-line import/namespace -- upstream develop code; intentional (see V272_README.md)
        importance: Notifications.AndroidImportance.DEFAULT,
      });
    }
    const { status } = await Notifications.requestPermissionsAsync();
    if (version !== generation) return 'unavailable';
    if (status !== 'granted') {
      await disableNotifications();
      return 'denied';
    }
    await SecureStore.setItemAsync(OPT_IN, '1', options);
    // Permission remains granted even if registration must wait until the next launch.
    await registerToken(version).catch(() => undefined);
    return 'granted';
  } catch {
    return 'unavailable';
  }
}

export async function disableNotifications(): Promise<void> {
  if (!supported) return;
  await SecureStore.setItemAsync(OPT_IN, '0', options);
  await unregisterCurrentDeviceToken();
}

export async function unregisterCurrentDeviceToken(): Promise<void> {
  generation++;
  if (!supported) return;
  const token = await SecureStore.getItemAsync(TOKEN, options).catch(() => null);
  if (!token) return;
  await unregisterPushToken(token).catch(() => undefined);
  await SecureStore.deleteItemAsync(TOKEN, options).catch(() => undefined);
}

export function setupNotificationHandler(): void {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
}
