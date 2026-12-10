const ORKG_API_BASE = "https://orkg.org/api";
const ORKG_WEB_BASE = "https://orkg.org";
const REQUEST_TIMEOUT_MS = 12_000;

function assertSearchInput(query, limit) {
  if (typeof query !== "string" || query.trim().length === 0 || query.length > 180) {
    throw new TypeError("query must be a non-empty string of at most 180 characters.");
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > 10) {
    throw new RangeError("limit must be an integer from 1 to 10.");
  }
}

function assertGraphInput(resourceId, direction, page, size) {
  if (typeof resourceId !== "string" || !/^R\d{1,20}$/.test(resourceId)) {
    throw new TypeError("resourceId must be an ORKG resource identifier such as R2001013.");
  }
  if (!["both", "outgoing", "incoming"].includes(direction)) {
    throw new TypeError("direction must be both, outgoing, or incoming.");
  }
  if (!Number.isInteger(page) || page < 0 || page > 20) {
    throw new RangeError("page must be an integer from 0 to 20.");
  }
  if (!Number.isInteger(size) || size < 1 || size > 100) {
    throw new RangeError("size must be an integer from 1 to 100.");
  }
}

function normalizeResource(resource) {
  if (!resource || typeof resource !== "object" || typeof resource.id !== "string") {
    throw new Error("ORKG returned an invalid resource record.");
  }
  return {
    id: resource.id,
    label: typeof resource.label === "string" ? resource.label : "",
    classes: Array.isArray(resource.classes) ? resource.classes : [],
    uri: typeof resource.uri === "string" ? resource.uri : null,
    createdAt: typeof resource.created_at === "string" ? resource.created_at : null,
    visibility: typeof resource.visibility === "string" ? resource.visibility : null,
    verified: typeof resource.verified === "boolean" ? resource.verified : null
  };
}

function normalizeStatement(statement) {
  if (!statement || typeof statement !== "object" || typeof statement.id !== "string") {
    throw new Error("ORKG returned an invalid statement record.");
  }
  const endpoint = (value) => {
    if (!value || typeof value !== "object") return null;
    return {
      id: typeof value.id === "string" ? value.id : null,
      label: typeof value.label === "string" ? value.label : "",
      kind: typeof value._class === "string" ? value._class : null,
      uri: typeof value.uri === "string" ? value.uri : null,
      datatype: typeof value.datatype === "string" ? value.datatype : null,
      classes: Array.isArray(value.classes) ? value.classes : []
    };
  };
  return {
    id: statement.id,
    subject: endpoint(statement.subject),
    predicate: endpoint(statement.predicate),
    object: endpoint(statement.object),
    createdAt: typeof statement.created_at === "string" ? statement.created_at : null
  };
}

function normalizePage(payload, contentKey = "content") {
  if (!payload || typeof payload !== "object" || !Array.isArray(payload[contentKey])) {
    throw new Error("ORKG returned an unexpected paginated response.");
  }
  const page = payload.page && typeof payload.page === "object" ? payload.page : {};
  return {
    items: payload[contentKey],
    page: {
      number: Number.isInteger(page.number) ? page.number : 0,
      size: Number.isInteger(page.size) ? page.size : payload[contentKey].length,
      totalElements: Number.isInteger(page.total_elements) ? page.total_elements : payload[contentKey].length,
      totalPages: Number.isInteger(page.total_pages) ? page.total_pages : 1
    }
  };
}

async function getJson(path, params, fetchImpl) {
  const url = new URL(`${ORKG_API_BASE}${path}`);
  for (const [key, value] of Object.entries(params ?? {})) {
    url.searchParams.set(key, String(value));
  }

  let response;
  try {
    response = await fetchImpl(url.toString(), {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });
  } catch (error) {
    const reason = error instanceof Error ? error.name : "network error";
    throw new Error(`ORKG request failed (${reason}).`);
  }

  if (!response.ok) {
    throw new Error(`ORKG API returned HTTP ${response.status} for ${path}.`);
  }

  try {
    return await response.json();
  } catch {
    throw new Error("ORKG API returned invalid JSON.");
  }
}

/**
 * Search public ORKG resources by a label substring.
 * The upstream base URL is fixed to prevent caller-controlled outbound requests.
 */
export async function searchOrkgRecords({ query, limit = 5 } = {}, fetchImpl = fetch) {
  assertSearchInput(query, limit);
  const payload = await getJson("/resources", {
    q: query.trim(),
    exact: false,
    page: 0,
    size: limit
  }, fetchImpl);
  const normalized = normalizePage(payload);
  return {
    source: "ORKG public REST API",
    query: query.trim(),
    searchSemantics: "Resource-label substring lookup; not a full-text or semantic search.",
    records: normalized.items.map(normalizeResource),
    page: normalized.page
  };
}

/**
 * Retrieve one ORKG resource and one page of its incoming/outgoing statements.
 * A single call is deliberately limited to one hop and at most two statement pages.
 */
export async function getOrkgRecordGraph(
  { resourceId, direction = "both", page = 0, size = 50 } = {},
  fetchImpl = fetch
) {
  assertGraphInput(resourceId, direction, page, size);

  const requests = [getJson(`/resources/${encodeURIComponent(resourceId)}`, {}, fetchImpl)];
  if (direction === "both" || direction === "outgoing") {
    requests.push(getJson("/statements", {
      subject_id: resourceId,
      page,
      size
    }, fetchImpl));
  }
  if (direction === "both" || direction === "incoming") {
    requests.push(getJson("/statements", {
      object_id: resourceId,
      page,
      size
    }, fetchImpl));
  }

  const results = await Promise.all(requests);
  const resource = normalizeResource(results[0]);
  let cursor = 1;
  const output = {
    source: "ORKG public REST API",
    resource,
    recordUrl: `${ORKG_WEB_BASE}/resource/${encodeURIComponent(resourceId)}`,
    direction,
    traversalDepth: 1,
    page: { number: page, size },
    traversalNote: "This response contains direct incoming and/or outgoing statements only. Continue traversal by calling this tool with a returned neighbouring resource ID."
  };

  if (direction === "both" || direction === "outgoing") {
    const outgoing = normalizePage(results[cursor++]);
    output.outgoing = {
      statements: outgoing.items.map(normalizeStatement),
      page: outgoing.page
    };
  }

  if (direction === "both" || direction === "incoming") {
    const incoming = normalizePage(results[cursor]);
    output.incoming = {
      statements: incoming.items.map(normalizeStatement),
      page: incoming.page
    };
  }

  return output;
}
