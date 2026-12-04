export type SavedConnection = { endpoint: string; credential: string };
export function loadConnection(
  local: Storage | undefined,
  session: Storage | undefined,
  defaultEndpoint?: string,
): SavedConnection;
export function saveConnection(
  local: Storage | undefined,
  session: Storage | undefined,
  connection: SavedConnection,
): boolean;
export function forgetConnection(
  local: Storage | undefined,
  session: Storage | undefined,
): void;
