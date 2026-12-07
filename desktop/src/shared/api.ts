/**
 * The functions the UI can call in the main process. Shared by the preload
 * script (which implements it) and the UI (which uses it), so both sides agree.
 */
export type DesktopApi = {
  /** App version from package.json. */
  getVersion: () => Promise<string>;
};
