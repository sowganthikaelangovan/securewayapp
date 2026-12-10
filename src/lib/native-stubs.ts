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
export const requireNativeViewManager = () => null;
export const registerWebModule = () => {};
export const reloadAppAsync = async () => {};
export const installOnUIRuntime = () => {};
export const uuid = { v4: () => "mock-uuid" };
export const createSnapshotFriendlyRef = (ref: any) => ref;
export const useReleasingSharedObject = (factory: any) => (typeof factory === "function" ? factory() : factory);
export const useReleasingSharedObjectWithLifecycle = (factory: any) => (typeof factory === "function" ? factory() : factory);

export const NativeModulesProxy = {};

export class NativeModule {}
export class SharedObject {}
export class SharedRef {}
export class UnavailabilityError extends Error {}
export class CodedError extends Error {}

export enum PermissionStatus {
  CHECKING = "checking",
  GRANTED = "granted",
  DENIED = "denied",
  UNDETERMINED = "undetermined",
}

export const createPermissionHook = () => () => [
  { status: PermissionStatus.GRANTED, granted: true, canAskAgain: true, expires: "never" },
  async () => ({ status: PermissionStatus.GRANTED, granted: true, canAskAgain: true, expires: "never" }),
];

export class EventEmitter {
  addListener() {
    return { remove: () => {} };
  }
  removeListener() {}
  emit() {}
}

export default {
  TaskManager,
  Notifications,
  AsyncStorage,
  TurboModuleRegistry,
  NativeModulesProxy,
  EventEmitter,
  NativeModule,
  SharedObject,
  SharedRef,
  UnavailabilityError,
  CodedError,
  Platform,
  PermissionStatus,
  createPermissionHook,
  requireNativeModule,
  requireOptionalNativeModule,
  requireNativeViewManager,
  registerWebModule,
  reloadAppAsync,
  installOnUIRuntime,
  uuid,
  createSnapshotFriendlyRef,
  useReleasingSharedObject,
  useReleasingSharedObjectWithLifecycle,
};
