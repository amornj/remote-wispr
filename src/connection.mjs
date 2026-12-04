export function loadConnection(local, session, defaultEndpoint = "") {
  try {
    const saved = JSON.parse(local?.getItem("wispr.connection") || "null");
    if (
      saved &&
      typeof saved.endpoint === "string" &&
      typeof saved.credential === "string" &&
      saved.credential.length >= 24
    )
      return saved;
  } catch {
    /* Fall back to the previous version's saved connection. */
  }
  let endpoint = defaultEndpoint,
    credential = "";
  try {
    endpoint = local?.getItem("wispr.endpoint") || endpoint;
  } catch {
    /* Unavailable storage. */
  }
  try {
    credential =
      local?.getItem("wispr.key") || session?.getItem("wispr.key") || "";
  } catch {
    /* Unavailable storage. */
  }
  return { endpoint, credential };
}

export function saveConnection(local, session, connection) {
  try {
    local.setItem("wispr.connection", JSON.stringify(connection));
    local.setItem("wispr.endpoint", connection.endpoint);
    local.removeItem("wispr.key");
  } catch {
    return false;
  }
  try {
    session?.removeItem("wispr.key");
  } catch {
    /* The persistent credential is already saved. */
  }
  return true;
}

export function forgetConnection(local, session) {
  for (const store of [local, session]) {
    for (const key of ["wispr.connection", "wispr.key"])
      try {
        store?.removeItem(key);
      } catch {
        /* Unavailable storage. */
      }
  }
}
