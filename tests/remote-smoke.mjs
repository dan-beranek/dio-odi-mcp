import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";

const DEFAULT_BASE_URL = "https://mcp.danielberanek.cz";
const INDEXNOW_KEY = "53cb3eb8d7a84b4632be58f0f417ca33";
const PROTOCOL_VERSION = "2026-07-28";
const EXPECTED_SERVICE_VERSION = "0.1.6";
const CLIENT_INFO = { name: "dio-odi-mcp-production-smoke", version: "1.0.0" };
const CLIENT_META = {
  "io.modelcontextprotocol/protocolVersion": PROTOCOL_VERSION,
  "io.modelcontextprotocol/clientCapabilities": {},
  "io.modelcontextprotocol/clientInfo": CLIENT_INFO
};

function resolveUrls(raw) {
  const base = new URL(raw);
  if (base.protocol !== "https:" && base.hostname !== "localhost" && base.hostname !== "127.0.0.1") {
    throw new Error("MCP_BASE_URL must use HTTPS (HTTP is allowed only for localhost).");
  }
  const trimmedPath = base.pathname.replace(/\/+$/, "");
  const rootPath = trimmedPath.endsWith("/mcp") ? trimmedPath.slice(0, -4) : trimmedPath;
  const mcpPath = trimmedPath.endsWith("/mcp") ? trimmedPath : `${trimmedPath}/mcp`;
  return {
    origin: base.origin,
    root: `${base.origin}${rootPath || "/"}`,
    health: `${base.origin}${rootPath}/healthz`,
    privacy: `${base.origin}${rootPath}/privacy/`,
    robots: `${base.origin}${rootPath}/robots.txt`,
    sitemap: `${base.origin}${rootPath}/sitemap.xml`,
    llms: `${base.origin}${rootPath}/llms.txt`,
    mcp: `${base.origin}${mcpPath}`,
    serverCard: `${base.origin}${rootPath}/mcp/server-card`,
    indexNowKey: `${base.origin}/${INDEXNOW_KEY}.txt`
  };
}

const urls = resolveUrls(process.env.MCP_BASE_URL ?? DEFAULT_BASE_URL);
let requestId = 0;
const checks = [];
const timings = [];

function parseResponseBody(contentType, raw) {
  if (contentType.includes("text/event-stream")) {
    const data = raw.split(/\r?\n/).filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trim());
    if (data.length === 0) throw new Error("SSE response did not contain a data event.");
    return JSON.parse(data.at(-1));
  }
  if (!raw) return null;
  return JSON.parse(raw);
}

async function rpc(method, params = {}, { name, protocolVersion = PROTOCOL_VERSION, methodHeader = method } = {}) {
  const id = ++requestId;
  const body = {
    jsonrpc: "2.0",
    id,
    method,
    params: {
      ...params,
      _meta: {
        ...CLIENT_META,
        "io.modelcontextprotocol/protocolVersion": protocolVersion
      }
    }
  };
  const headers = {
    Accept: "application/json, text/event-stream",
    "Content-Type": "application/json",
    "MCP-Protocol-Version": protocolVersion,
    "Mcp-Method": methodHeader
  };
  if (name !== undefined) headers["Mcp-Name"] = name;

  const started = performance.now();
  const response = await fetch(urls.mcp, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20000)
  });
  const elapsedMs = Number((performance.now() - started).toFixed(1));
  const raw = await response.text();
  let payload = null;
  try {
    payload = parseResponseBody(response.headers.get("content-type") ?? "", raw);
  } catch (error) {
    throw new Error(`Could not parse MCP response (HTTP ${response.status}): ${error.message}; body: ${raw.slice(0, 500)}`);
  }
  timings.push({ method, name: name ?? null, status: response.status, elapsedMs });
  return { response, payload, raw, elapsedMs };
}

function resultOf(payload) {
  assert.ok(payload && typeof payload === "object", "Expected a JSON response object.");
  assert.equal(payload.jsonrpc, "2.0");
  if (payload.error) throw new Error(`JSON-RPC ${payload.error.code}: ${payload.error.message}`);
  assert.ok(payload.result, "Expected JSON-RPC result.");
  return payload.result;
}

function toolData(result) {
  if (result.structuredContent) return result.structuredContent;
  const textItem = result.content?.find((item) => item.type === "text");
  assert.ok(textItem?.text, "Tool returned neither structuredContent nor a text result.");
  return JSON.parse(textItem.text);
}

async function fetchLiveScf() {
  const response = await fetch("https://vocab.danielberanek.cz/semantic-change-feed/events.json", {
    signal: AbortSignal.timeout(15000)
  });
  assert.equal(response.status, 200, "The canonical live Semantic Change Feed must be reachable.");
  const feed = await response.json();
  assert.equal(typeof feed.feed_version, "string");
  assert.equal(typeof feed.schema_version, "string");
  assert.equal(typeof feed.event_count, "number");
  assert.equal(typeof feed.generated_on, "string");
  assert.ok(Array.isArray(feed.events) && feed.events.length > 0);
  assert.equal(feed.events.length, feed.event_count);
  return feed;
}

function formatScfDate(isoDate) {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC"
  }).format(new Date(`${isoDate}T00:00:00Z`));
}

function scfCoverageThrough(feed) {
  const dates = feed.events
    .map((event) => event.date_range_end ?? event.date)
    .filter((value) => {
      if (typeof value !== "string" || value.length !== 10) return false;
      const parsed = new Date(value + "T00:00:00Z");
      return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
    })
    .sort();
  assert.ok(dates.length > 0, "The canonical SCF feed must contain dated events.");
  return dates.at(-1);
}

async function check(name, fn) {
  const started = performance.now();
  try {
    await fn();
    const durationMs = Number((performance.now() - started).toFixed(1));
    checks.push({ name, status: "PASS", durationMs });
    console.log(`PASS  ${name} (${durationMs} ms)`);
  } catch (error) {
    const durationMs = Number((performance.now() - started).toFixed(1));
    checks.push({ name, status: "FAIL", durationMs, error: error.message });
    console.error(`FAIL  ${name}: ${error.message}`);
  }
}

async function callTool(name, args = {}) {
  const { response, payload } = await rpc("tools/call", { name, arguments: args }, { name });
  assert.equal(response.status, 200, `${name}: expected HTTP 200, got ${response.status}: ${JSON.stringify(payload)}`);
  return toolData(resultOf(payload));
}

const EXPECTED_TOOLS = [
  "get_mutation_guardrail_profile",
  "get_reconstruction_failure_profile",
  "get_evidence_promotion_contract",
  "get_commit_boundary_contract",
  "search_concepts",
  "get_concept",
  "get_relations",
  "get_application_mapping",
  "get_policy_as_code_mapping",
  "get_reference_status",
  "search_orkg_records",
  "get_orkg_record_graph"
];

const EXPECTED_RESOURCES = [
  "dio-odi://reference/status",
  "dio-odi://reference/vocabulary",
  "dio-odi://diagnostics/reconstruction-failure-taxonomy",
  "dio-odi://contracts/evidence-promotion",
  "dio-odi://contracts/commit-boundary",
  "dio-odi://mappings/agentic-er",
  "dio-odi://mappings/policy-as-code"
];

await check("IndexNow verification key is publicly served", async () => {
  const response = await fetch(urls.indexNowKey, { signal: AbortSignal.timeout(15000) });
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /text\/plain/i);
  assert.equal((await response.text()).trim(), INDEXNOW_KEY);

  const head = await fetch(urls.indexNowKey, { method: "HEAD", signal: AbortSignal.timeout(15000) });
  assert.equal(head.status, 200);
  assert.match(head.headers.get("content-type") ?? "", /text\/plain/i);
  assert.equal(await head.text(), "");
});

await check("public privacy policy is reachable", async () => {
  const response = await fetch(urls.privacy, { signal: AbortSignal.timeout(15000) });
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /text\/html/i);
  const html = await response.text();
  assert.match(html, /<title>Privacy Policy \| DIO\/ODI MCP<\/title>/);
  assert.match(html, /dan@danielberanek\.cz/);
  assert.match(html, /Cloudflare Workers Logs/);
  assert.match(html, /three days/i);
  assert.match(html, /https:\/\/uoou\.gov\.cz\//);

  const head = await fetch(urls.privacy, { method: "HEAD", signal: AbortSignal.timeout(15000) });
  assert.equal(head.status, 200);
  assert.match(head.headers.get("content-type") ?? "", /text\/html/i);
  assert.equal(await head.text(), "");
});

await check("service root is reachable", async () => {
  const response = await fetch(urls.root, { signal: AbortSignal.timeout(15000) });
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /DIO\/ODI MCP/);
  assert.match(html, /https:\/\/github\.com\/dan-beranek\/dio-odi-mcp/);
  assert.match(html, /id="quick-start"/);
  assert.match(html, /get_mutation_guardrail_profile/);
  assert.match(html, /Live Semantic Change Feed/);
  assert.match(html, /v0\.1\.6/);
  const liveFeed = await fetchLiveScf();
  const expectedScfStatus = `${liveFeed.feed_version} · schema v${liveFeed.schema_version} · ${liveFeed.event_count} events through ${formatScfDate(scfCoverageThrough(liveFeed))}`;
  let statusHtml = html;
  for (let attempt = 0; attempt < 3 && !statusHtml.includes(expectedScfStatus); attempt += 1) {
    // A Worker deployment can propagate to different edge locations a moment apart.
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const retry = await fetch(urls.root, { signal: AbortSignal.timeout(15000) });
    assert.equal(retry.status, 200);
    statusHtml = await retry.text();
  }
  assert.ok(statusHtml.includes(expectedScfStatus), "Homepage SCF status must match the canonical live feed.");
  assert.match(html, /rel="sitemap"/);
  assert.ok(html.includes('rel="api-catalog"') && html.includes("https://mcp.danielberanek.cz/.well-known/api-catalog"));
  assert.match(response.headers.get("link") ?? "", /rel="?api-catalog"?/i);
  assert.match(html, /href="https:\/\/mcp\.danielberanek\.cz\/llms\.txt"/);
  assert.match(html, /href="\/privacy\/"/);
  assert.ok(html.includes('rel="ard"') && html.includes("https://vocab.danielberanek.cz/.well-known/ard.json"));
  assert.ok(html.includes('rel="ai-catalog"') && html.includes("https://vocab.danielberanek.cz/.well-known/ai-catalog.json"));
});

await check("homepage publishes the canonical registry-driven page profile", async () => {
  const response = await fetch(urls.root, { signal: AbortSignal.timeout(15000) });
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /name="dio-odi-keyword-profile-id" content="dio-odi-mcp-home"/);
  assert.match(html, /name="dio-odi-keyword-registry-version" content="2\.11\.1"/);
  assert.doesNotMatch(html, /__PAGE_(?:KEYWORDS|PROFILE|REGISTRY)/);
  const jsonLdMatch = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/i);
  assert.ok(jsonLdMatch, "Expected homepage JSON-LD");
  const graph = JSON.parse(jsonLdMatch[1])["@graph"];
  const webpage = graph.find((node) => node["@id"] === "https://mcp.danielberanek.cz/#webpage");
  assert.ok(webpage, "Expected the canonical WebPage node");
  const person = graph.find((node) => node["@id"] === "https://danielberanek.cz/#person");
  assert.ok(person && person["@type"] === "Person", "Expected the canonical Person node");
  assert.equal(person.url, "https://danielberanek.cz/od-pultu-az-k-seo-a-copy-s-ostrymi-hroty-profesni-bio/");
  assert.equal(person.url, "https://danielberanek.cz/od-pultu-az-k-seo-a-copy-s-ostrymi-hroty-profesni-bio/");
  const api = graph.find((node) => node["@id"] === "https://mcp.danielberanek.cz/#webapi");
  assert.ok(api && api["@type"] === "WebAPI", "Expected a separate WebAPI entity");
  assert.equal(api.url, urls.mcp);
  assert.equal(api.mainEntityOfPage?.["@id"], webpage["@id"]);
  assert.equal(api.provider?.["@id"], person["@id"]);
  assert.equal(webpage.mainEntity?.["@id"], api["@id"]);
  const software = graph.find((node) => node["@id"] === "https://mcp.danielberanek.cz/#software");
  assert.ok(software && software["@type"] === "SoftwareApplication", "Expected a distinct software implementation entity");
  assert.equal(software.provider?.["@id"], person["@id"]);

  const metadataUrl = urls.origin + "/resolved-page-metadata.json";
  const metadataResponse = await fetch(metadataUrl, { signal: AbortSignal.timeout(15000) });
  const metadataBody = await metadataResponse.text();
  assert.equal(metadataResponse.status, 200, "Metadata manifest request " + metadataUrl + " returned HTTP " + metadataResponse.status + ": " + metadataBody.slice(0, 300));
  assert.match(metadataResponse.headers.get("content-type") ?? "", /application\/json/i);
  assert.equal(metadataResponse.headers.get("x-robots-tag"), "noindex");
  const manifest = JSON.parse(metadataBody);
  assert.equal(manifest.keyword_registry.registry_version, "2.11.1");
  const profile = manifest.artifacts.find((item) => item.profile_id === "dio-odi-mcp-home");
  assert.ok(profile, "Expected the canonical MCP homepage profile in the manifest");
  assert.deepEqual(webpage.keywords, profile.resolved_keywords);
  const expectedKeywordMeta = '<meta name="keywords" content="' + profile.resolved_keywords.join(", ") + '">';
  assert.ok(html.includes(expectedKeywordMeta));
  const { lastmod, ...pageIdentity } = profile.page;
  assert.deepEqual(pageIdentity, {
    page_key: "service-home",
    path: "/",
    url: "https://mcp.danielberanek.cz/",
    entity_id: "https://mcp.danielberanek.cz/#webpage"
  });
  assert.match(lastmod, /^\d{4}-\d{2}-\d{2}$/);
  const parsedLastmod = new Date(lastmod + "T00:00:00.000Z");
  assert.equal(parsedLastmod.toISOString().slice(0, 10), lastmod);
});

await check("robots.txt publishes crawler rules and sitemap location", async () => {
  const response = await fetch(urls.robots, { signal: AbortSignal.timeout(15000) });
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /text\/plain/i);
  const body = await response.text();
  assert.match(body, /^User-agent: \*$/m);
  assert.match(body, /^Allow: \/$/m);
  assert.match(body, /^Disallow: \/mcp$/m);
  assert.match(body, /^Allow: \/mcp\/server-card$/m);
  assert.match(body, /^Agentmap: https:\/\/vocab\.danielberanek\.cz\/\.well-known\/ard\.json$/m);
  assert.match(body, /^Disallow: \/healthz$/m);
  assert.match(body, /^Sitemap: https:\/\/mcp\.danielberanek\.cz\/sitemap\.xml$/m);
});

await check("RFC 9727 API Catalog describes the MCP endpoint and linked resources", async () => {
  const catalogUrl = urls.origin + "/.well-known/api-catalog";
  const response = await fetch(catalogUrl, { signal: AbortSignal.timeout(15000) });
  assert.equal(response.status, 200);
  const contentType = response.headers.get("content-type") ?? "";
  assert.ok(contentType.includes("application/linkset+json"));
  assert.ok(contentType.includes('profile="https://www.rfc-editor.org/info/rfc9727"'));

  const linkset = await response.json();
  assert.ok(Array.isArray(linkset.linkset));
  const api = linkset.linkset.find((item) => item.anchor === urls.mcp);
  assert.ok(api, "Expected the catalog to identify the public MCP endpoint");
  assert.equal(api["service-desc"]?.[0]?.href, urls.origin + "/schemas/mcp-contract-v0.1.2.json");
  assert.equal(api["service-desc"]?.[0]?.type, "application/json");
  assert.equal(api["service-doc"]?.[0]?.href, urls.origin + "/#tools");
  assert.equal(api["service-meta"]?.[0]?.href, urls.serverCard);
  assert.equal(api.status?.[0]?.href, urls.health);

  const head = await fetch(catalogUrl, { method: "HEAD", signal: AbortSignal.timeout(15000) });
  assert.equal(head.status, 200);
  assert.ok((head.headers.get("content-type") ?? "").includes("application/linkset+json"));
  assert.match(head.headers.get("link") ?? "", /rel="?api-catalog"?/i);

  const contractResponse = await fetch(api["service-desc"][0].href, { signal: AbortSignal.timeout(15000) });
  assert.equal(contractResponse.status, 200);
  assert.ok((contractResponse.headers.get("content-type") ?? "").includes("application/json"));
  const contract = await contractResponse.json();
  assert.equal(contract.version, "0.1.2");
  assert.ok(contract.tools.some((tool) => tool.name === "search_orkg_records"));
  assert.ok(contract.tools.some((tool) => tool.name === "get_orkg_record_graph"));
  assert.equal(contract.protocol?.name, "Model Context Protocol");
  assert.equal(contract.protocol?.endpoint, "/mcp");
  assert.equal(contract.protocol?.readOnly, true);

  const cardResponse = await fetch(api["service-meta"][0].href, { signal: AbortSignal.timeout(15000) });
  assert.equal(cardResponse.status, 200);
  assert.ok((cardResponse.headers.get("content-type") ?? "").includes("application/mcp-server-card+json"));
});

await check("sitemap.xml lists the canonical homepage only", async () => {
  const response = await fetch(urls.sitemap, { signal: AbortSignal.timeout(15000) });
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /application\/xml/i);
  const body = await response.text();
  assert.match(body, /<urlset[^>]+xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9"/);
  assert.match(body, /<loc>https:\/\/mcp\.danielberanek\.cz\/<\/loc>/);
  const locations = [...body.matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, value]) => new URL(value));
  assert.deepEqual(locations.map((location) => location.href), ["https://mcp.danielberanek.cz/"]);
  const lastmod = body.match(/<lastmod>([^<]+)<\/lastmod>/)?.[1];
  assert.match(lastmod ?? "", /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(new Date(lastmod + "T00:00:00.000Z").toISOString().slice(0, 10), lastmod);
  assert.ok(locations.every((location) => !["/mcp", "/healthz"].some((path) => location.pathname === path || location.pathname.startsWith(`${path}/`))));
});

await check("llms.txt describes the MCP endpoint and its architectural boundaries", async () => {
  const response = await fetch(urls.llms, { signal: AbortSignal.timeout(15000) });
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /text\/plain/i);
  const body = await response.text();
  assert.match(body, /# DIO\/ODI MCP/);
  assert.match(body, /https:\/\/mcp\.danielberanek\.cz\/mcp/);
  assert.match(body, /get_mutation_guardrail_profile/);
  assert.match(body, /not an authorization service/);
  const liveFeed = await fetchLiveScf();
  const expectedScfStatus = `${liveFeed.feed_version}, schema v${liveFeed.schema_version}, ${liveFeed.event_count} events through ${scfCoverageThrough(liveFeed)}`;
  assert.ok(body.includes(expectedScfStatus), "llms.txt SCF status must match the canonical live feed.");
});

await check("public Server Card describes the matching Streamable HTTP service", async () => {
  const response = await fetch(urls.serverCard, { signal: AbortSignal.timeout(15000) });
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /application\/mcp-server-card\+json/i);
  const card = await response.json();
  assert.equal(card.$schema, "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json");
  assert.equal(card.name, "cz.danielberanek/dio-odi-mcp");
  assert.equal(card.version, EXPECTED_SERVICE_VERSION);
  assert.ok(card.description.length <= 100, "Server Card description must fit the schema maxLength.");
  assert.equal(card.remotes?.[0]?.type, "streamable-http");
  assert.equal(card.remotes?.[0]?.url, urls.mcp);
  assert.deepEqual(card.remotes?.[0]?.supportedProtocolVersions, ["2026-07-28", "2025-11-25"]);

  const head = await fetch(urls.serverCard, { method: "HEAD", signal: AbortSignal.timeout(15000) });
  assert.equal(head.status, 200);
  assert.ok((head.headers.get("content-type") ?? "").includes("application/mcp-server-card+json"));
});

await check("health endpoint reports expected service and versions", async () => {
  const response = await fetch(urls.health, { signal: AbortSignal.timeout(15000) });
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.status, "ok");
  assert.equal(data.version, EXPECTED_SERVICE_VERSION);
  assert.equal(data.service, "dio-odi-mcp");
  assert.equal(data.mode, "read-only");
  assert.equal(data.referenceModel, "0.9.0");
  assert.equal(data.vocabulary, "0.2.2");
  assert.equal(data.mapping, "0.3.1");
});

await check("MCP server discovery advertises protocol and identity", async () => {
  const { response, payload } = await rpc("server/discover");
  assert.equal(response.status, 200);
  const result = resultOf(payload);
  assert.ok(result.supportedVersions.includes(PROTOCOL_VERSION));
  assert.equal(result._meta["io.modelcontextprotocol/serverInfo"].name, "cz.danielberanek/dio-odi-mcp");
  assert.equal(result._meta["io.modelcontextprotocol/serverInfo"].version, EXPECTED_SERVICE_VERSION);
});

let discoveredTools = [];
await check("tools/list publishes the twelve expected read-only tools", async () => {
  const { response, payload } = await rpc("tools/list");
  assert.equal(response.status, 200);
  discoveredTools = resultOf(payload).tools;
  assert.deepEqual(discoveredTools.map((tool) => tool.name).sort(), [...EXPECTED_TOOLS].sort());
  assert.ok(discoveredTools.every((tool) => tool.annotations?.readOnlyHint === true));
  assert.ok(discoveredTools.every((tool) => tool.annotations?.destructiveHint === false));
});

await check("resources/list publishes the seven expected resources", async () => {
  const { response, payload } = await rpc("resources/list");
  assert.equal(response.status, 200);
  const resources = resultOf(payload).resources;
  assert.deepEqual(resources.map((resource) => resource.uri).sort(), [...EXPECTED_RESOURCES].sort());
});

await check("prompts/list publishes the integration-planning prompt", async () => {
  const { response, payload } = await rpc("prompts/list");
  assert.equal(response.status, 200);
  const prompts = resultOf(payload).prompts;
  assert.ok(prompts.some((prompt) => prompt.name === "plan_mutation_guardrail_integration"));
});

for (const uri of EXPECTED_RESOURCES) {
  await check(`resources/read: ${uri}`, async () => {
    const { response, payload } = await rpc("resources/read", { uri }, { name: uri });
    assert.equal(response.status, 200);
    const contents = resultOf(payload).contents;
    assert.ok(contents.length > 0);
    assert.equal(contents[0].uri, uri);
    assert.ok(contents[0].text.length > 0);
    const resourceData = JSON.parse(contents[0].text);
    if (uri === "dio-odi://reference/status") {
      const liveFeed = await fetchLiveScf();
      assert.equal(resourceData.semanticChangeFeed.liveVersion, liveFeed.feed_version);
      assert.equal(resourceData.semanticChangeFeed.schemaVersion, liveFeed.schema_version);
      assert.equal(resourceData.semanticChangeFeed.events, liveFeed.event_count);
      assert.equal(resourceData.semanticChangeFeed.coverageThrough, scfCoverageThrough(liveFeed));
      assert.equal(resourceData.checkedAt, liveFeed.generated_on);
      assert.equal(resourceData.semanticChangeFeed.archiveSnapshot.feedVersion, "0.1.1");
      assert.equal(resourceData.semanticChangeFeed.archiveSnapshot.events, 45);
      assert.equal(resourceData.semanticChangeFeed.archiveSnapshot.coverageThrough, "2026-11-09");
    }
  });
}

await check("prompts/get returns an integration-planning message", async () => {
  const name = "plan_mutation_guardrail_integration";
  const { response, payload } = await rpc("prompts/get", {
    name,
    arguments: { actionClass: "IRREVERSIBLE_WRITE", mutationType: "MERGE" }
  }, { name });
  assert.equal(response.status, 200);
  const messages = resultOf(payload).messages;
  assert.ok(messages.length > 0);
  assert.match(messages[0].content.text, /DIO\/ODI-informed Agentic ER guardrail/);
});

const toolCases = [
  ["get_mutation_guardrail_profile", { actionClass: "IRREVERSIBLE_WRITE", mutationType: "MERGE", include: ["evidence_requirements", "commit_checks"] }, (data) => {
    assert.equal(data.actionClass, "IRREVERSIBLE_WRITE");
    assert.equal(data.mutationType, "MERGE");
    assert.equal(data.selectedDiagnosticDomains.length, 4);
    assert.ok(data.diagnosticToConstraintMappings.length >= 4);
    assert.ok(data.diagnosticToConstraintMappings.every((item) => item.epistemicStatus === "illustrative"));
    assert.ok(data.actionContract.phase1.length > 0);
    assert.ok(data.actionContract.phase2.length > 0);
    assert.ok(data.evidencePromotionContract.promotionRequirements.length >= 7);
    assert.ok(data.commitBoundaryContract.phase1.length > 0);
    assert.ok(data.commitBoundaryContract.phase2.length > 0);
    assert.match(data.decisionBoundary, /not a policy decision/);
  }],
  ["get_reconstruction_failure_profile", {}, (data) => {
    assert.equal(data.selectedDomains.length, 4);
    assert.equal(data.failureModeCount, 8);
    assert.equal(data.identityCollapse.status, "phenomenon-level; not a fifth branch");
    assert.equal(data.semanticVulnerability.status, "robustness-related property; not a realized failure mode");
  }],
  ["get_evidence_promotion_contract", {}, (data) => {
    assert.equal(data.admission.firstState, "QUARANTINE_EVIDENCE");
    assert.equal(data.promotionRequirements.length, 7);
    assert.ok(data.claimConflictCheck.outcomes.includes("INDETERMINATE"));
  }],
  ["get_commit_boundary_contract", {}, (data) => {
    assert.ok(data.phase1.length > 0);
    assert.ok(data.phase2.length > 0);
    assert.deepEqual(data.precedence, ["BREACH", "UNKNOWN_EVIDENCE", "PASS"]);
  }],
  ["search_concepts", { query: "semantic fragmentation", limit: 5 }, (data) => {
    assert.ok(data.concepts.some((concept) => concept.id === "SemanticFragmentation"));
  }],
  ["get_concept", { identifier: "MergeFailure" }, (data) => {
    assert.equal(data.found, true);
    assert.equal(data.concept.id, "MergeFailure");
  }],
  ["get_relations", { identifier: "MergeFailure" }, (data) => {
    assert.equal(data.concept.id, "MergeFailure");
    assert.ok(data.broader.some((concept) => concept.id === "ReferentialReconstructionFailure"));
  }],
  ["get_application_mapping", { mapping: "agentic-er", section: "all" }, (data) => {
    assert.equal(data.metadata.version, "0.3.1");
    assert.ok(data.sections.overview);
    assert.ok(data.sections.evidence);
    assert.ok(data.sections.boundary);
  }],
  ["get_policy_as_code_mapping", {}, (data) => {
    assert.ok(data.obligations.length > 0);
    assert.match(data.integrationBoundary, /policy inputs/);
  }],
  ["get_reference_status", {}, async (data) => {
    const liveFeed = await fetchLiveScf();
    assert.equal(data.referenceModel.archivedVersion, "0.9.0");
    assert.equal(data.referenceVocabulary.version, "0.2.2");
    assert.equal(data.applicationMappings.agenticEr.version, "0.3.1");
    assert.equal(data.semanticChangeFeed.liveVersion, liveFeed.feed_version);
    assert.equal(data.semanticChangeFeed.schemaVersion, liveFeed.schema_version);
    assert.equal(data.semanticChangeFeed.events, liveFeed.event_count);
    assert.equal(data.semanticChangeFeed.coverageThrough, scfCoverageThrough(liveFeed));
    assert.equal(data.semanticChangeFeed.archiveSnapshot.referenceModelVersion, "0.9.0");
    assert.equal(data.semanticChangeFeed.archiveSnapshot.feedVersion, "0.1.1");
    assert.equal(data.semanticChangeFeed.archiveSnapshot.schemaVersion, "0.2.0");
    assert.equal(data.semanticChangeFeed.archiveSnapshot.events, 45);
    assert.equal(data.semanticChangeFeed.archiveSnapshot.coverageThrough, "2026-11-09");
    assert.equal(data.checkedAt, liveFeed.generated_on);
  }],
  ["search_orkg_records", { query: "DIO/ODI Reference Model", limit: 5 }, (data) => {
    assert.ok(data.records.some((record) => record.id === "R2001013"));
    assert.ok(data.records.every((record) => record.id && typeof record.label === "string"));
    assert.equal(data.page.number, 0);
  }],
  ["get_orkg_record_graph", { resourceId: "R2001013", direction: "both", page: 0, size: 100 }, (data) => {
    assert.equal(data.resource.id, "R2001013");
    assert.equal(data.recordUrl, "https://orkg.org/resource/R2001013");
    assert.ok(data.outgoing.statements.some((statement) => statement.predicate.label === "has part" && statement.object.id === "R2001050"));
    assert.ok(data.outgoing.statements.some((statement) => statement.predicate.label === "has published version" && statement.object.id === "R2001055"));
    assert.equal(data.traversalDepth, 1);
    assert.match(data.traversalNote, /one hop|neighbouring resource/i);
  }]
];

for (const [name, args, validate] of toolCases) {
  await check(`tools/call: ${name}`, async () => {
    assert.ok(discoveredTools.some((tool) => tool.name === name), `${name} was not advertised by tools/list`);
    const data = await callTool(name, args);
    await validate(data);
  });
}

await check("GET /mcp is rejected with HTTP 405", async () => {
  const response = await fetch(urls.mcp, { method: "GET", signal: AbortSignal.timeout(15000) });
  assert.equal(response.status, 405);
  assert.match(response.headers.get("allow") ?? "", /POST/);
});

await check("unknown service path returns HTTP 404", async () => {
  const response = await fetch(`${urls.origin}/__dio_odi_test_not_found__`, { signal: AbortSignal.timeout(15000) });
  assert.equal(response.status, 404);
});

await check("allowed CORS preflight is accepted", async () => {
  const response = await fetch(urls.mcp, {
    method: "OPTIONS",
    headers: {
      Origin: "https://chatgpt.com",
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "content-type, accept, mcp-protocol-version, mcp-method, mcp-name"
    },
    signal: AbortSignal.timeout(15000)
  });
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("access-control-allow-origin"), "https://chatgpt.com");
  const allowedHeaders = (response.headers.get("access-control-allow-headers") ?? "").toLowerCase();
  for (const header of ["content-type", "accept", "mcp-protocol-version", "mcp-method", "mcp-name"]) {
    assert.ok(allowedHeaders.split(",").map((value) => value.trim()).includes(header), `CORS preflight does not allow ${header}`);
  }
});

await check("disallowed Origin is rejected with HTTP 403", async () => {
  const response = await fetch(urls.mcp, {
    method: "POST",
    headers: { Origin: "https://not-authorized.invalid", "Content-Type": "application/json" },
    body: "{}",
    signal: AbortSignal.timeout(15000)
  });
  assert.equal(response.status, 403);
});

await check("missing Mcp-Name is rejected for a named tool call", async () => {
  const { response, payload } = await rpc("tools/call", { name: "get_reference_status", arguments: {} });
  assert.equal(response.status, 400);
  assert.equal(payload.error?.code, -32020);
});

await check("Mcp-Method mismatch is rejected", async () => {
  const { response, payload } = await rpc("tools/list", {}, { methodHeader: "prompts/list" });
  assert.equal(response.status, 400);
  assert.equal(payload.error?.code, -32020);
});

await check("unsupported protocol version is rejected explicitly", async () => {
  const { response, payload } = await rpc("server/discover", {}, { protocolVersion: "2024-10-06" });
  assert.equal(response.status, 400);
  assert.equal(payload.error?.code, -32022);
  assert.ok(payload.error?.data?.supported?.includes(PROTOCOL_VERSION));
});

const passed = checks.filter((item) => item.status === "PASS").length;
const failed = checks.length - passed;
const sortedLatencies = timings.map((item) => item.elapsedMs).sort((a, b) => a - b);
const percentile = (values, p) => values.length ? values[Math.min(values.length - 1, Math.ceil(values.length * p) - 1)] : null;
const report = {
  generatedAt: new Date().toISOString(),
  baseUrl: urls.origin,
  protocolVersion: PROTOCOL_VERSION,
  summary: { total: checks.length, passed, failed },
  rpcLatencyMs: {
    samples: timings.length,
    median: percentile(sortedLatencies, 0.5),
    p95: percentile(sortedLatencies, 0.95),
    maximum: sortedLatencies.at(-1) ?? null
  },
  checks,
  requests: timings
};

await mkdir("test-results", { recursive: true });
await writeFile("test-results/production-smoke.json", JSON.stringify(report, null, 2) + "\n", "utf8");
console.log("\nProduction smoke test summary");
console.log(`Checks: ${passed}/${checks.length} passed; ${failed} failed.`);
console.log(`MCP RPC latency: n=${timings.length}, median=${report.rpcLatencyMs.median} ms, p95=${report.rpcLatencyMs.p95} ms, max=${report.rpcLatencyMs.maximum} ms`);
console.log("Report: test-results/production-smoke.json");

if (failed > 0) process.exitCode = 1;
