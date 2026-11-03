// Web stubs for React Native / Expo native-only packages
export const TaskManager = {
  isTaskDefined: () => false,
  defineTask: () => {},
};

export const Notifications = {
  setNotificationHandler: () => {},
  scheduleNotificationAsync: async () => "mock-id",
  cancelScheduledNotificationAsync: async () => {},
  cancelAllScheduledNotificationsAsync: async () => {},
  getPermissionsAsync: async () => ({ status: "granted" }),
  requestPermissionsAsync: async () => ({ status: "granted" }),
};

export const AsyncStorage = {
  getItem: async () => null,
  setItem: async () => {},
  removeItem: async () => {},
};

export const TurboModuleRegistry = {
  get: () => null,
  getEnforcing: () => null,
};

export const Platform = {
  OS: "web",
  select: (obj: any) => obj.web || obj.default,
};

export const requireNativeModule = () => null;
export const requireOptionalNativeModule = () => null;

export const NativeModulesProxy = {};
export const EventEmitter = class {
  addListener() { return { remove: () => {} }; }
  removeListener() {}
  emit() {}
};

export default {
  TaskManager,
  Notifications,
  AsyncStorage,
  TurboModuleRegistry,
  NativeModulesProxy,
  EventEmitter,
};
