import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const manifest = JSON.parse(await readFile(new URL("../src/page-metadata.json", import.meta.url), "utf8"));
const profile = manifest.artifacts.find((artifact) => artifact.profile_id === "dio-odi-mcp-home");

test("MCP exposes one approved homepage profile from registry 2.11.1", () => {
  assert.equal(manifest.keyword_registry.registry_version, "2.11.1");
  assert.equal(manifest.site.origin, "https://mcp.danielberanek.cz/");
  assert.equal(manifest.artifacts.length, 1);
  assert.equal(profile.status, "canonical-approved");
  assert.equal(profile.scope, "derived-public-webpage");
  assert.equal(profile.page.path, "/");
  assert.equal(profile.page.entity_id, "https://mcp.danielberanek.cz/#webpage");
  assert.match(profile.page.lastmod, /^\d{4}-\d{2}-\d{2}$/);
  const lastmod = new Date(profile.page.lastmod + "T00:00:00.000Z");
  assert.equal(lastmod.toISOString().slice(0, 10), profile.page.lastmod);
  assert.ok(profile.page.lastmod <= new Date().toISOString().slice(0, 10));
});

test("MCP shared identities resolve from the pinned Entity Registry", () => {
  assert.equal(manifest.schema_version, "1.2.0");
  assert.equal(manifest.entity_registry.version, "0.1.1");
  assert.equal(manifest.entity_registry.commit, "e9a1262f848628ffb365c1d2b961ba21647ded3a");
  assert.equal(manifest.entity_registry.person.id, "https://danielberanek.cz/#person");
  assert.equal(manifest.entity_registry.person.url, "https://danielberanek.cz/od-pultu-az-k-seo-a-copy-s-ostrymi-hroty-profesni-bio/");
  assert.deepEqual(manifest.entity_registry.person.same_as, ["https://orcid.org/0009-0004-0050-0264"]);
  assert.equal(manifest.entity_registry.service_api.id, "https://mcp.danielberanek.cz/#webapi");
  assert.equal(manifest.entity_registry.service_api.url, "https://mcp.danielberanek.cz/mcp");
  assert.equal(manifest.entity_registry.service_software.id, "https://mcp.danielberanek.cz/#software");
});

test("resolved keywords preserve the complete C0 identity invariant and selected scope", () => {
  assert.deepEqual(profile.resolved_keywords.slice(0, 6), [
    "Digital Identity Optimization", "DIO", "Ontology of Digital Identity",
    "ODI", "digital identity", "identity reconstruction"
  ]);
  assert.deepEqual(profile.resolved_keywords.slice(6, 9), [
    "read-only Model Context Protocol service",
    "canonical DIO/ODI reference interface",
    "Agentic ER integration reference"
  ]);
  assert.ok(profile.resolved_keywords.includes("Reconstruction Failure Modes"));
  assert.ok(profile.resolved_keywords.includes("SKOS"));
  assert.ok(profile.resolved_keywords.includes("provenance"));
  assert.ok(!profile.resolved_keywords.includes("artificial intelligence"));
  assert.ok(!profile.resolved_keywords.includes("K6 Semantic Connectome"));
  assert.ok(!profile.resolved_keywords.includes("MVDIO Supervisor"));
});

test("all non-invariant terms have profile-specific rationales", () => {
  const invariant = new Set(profile.resolved_keywords.slice(0, 6));
  const required = profile.resolved_keywords.filter((term) => !invariant.has(term));
  assert.deepEqual(Object.keys(profile.term_rationales).sort(), [...required].sort());
});

const privacyHtml = await readFile(new URL("../src/privacy.html", import.meta.url), "utf8");
test("Privacy policy exposes its canonical C0-first keyword projection", () => {
  const match = privacyHtml.match(/<meta name="keywords" content="([^"]+)">/);
  assert.ok(match, "Privacy page must expose meta keywords");
  const actual = match[1].split(", ");
  assert.deepEqual(actual.slice(0, 6), [
    "Digital Identity Optimization", "DIO", "Ontology of Digital Identity",
    "ODI", "digital identity", "identity reconstruction"
  ]);
  assert.deepEqual(actual.slice(6), [
    "DIO/ODI MCP privacy policy", "GDPR data protection notice",
    "personal data processing", "MCP request data", "Cloudflare Workers logs",
    "data protection rights"
  ]);
  assert.equal(new Set(actual.map((term) => term.toLowerCase())).size, actual.length);
});

const homepageSource = await readFile(new URL("../src/index.ts", import.meta.url), "utf8");

test("MCP primary navigation matches the complete canonical global menu", () => {
  const primary = homepageSource.match(/<nav class="site-nav" aria-label="Primary navigation">([\s\S]*?)<\/nav>/)?.[1] ?? "";
  const expected = [
    ["DIO/ODI Reference Model", "https://vocab.danielberanek.cz/"],
    ["Reference Vocabulary", "https://vocab.danielberanek.cz/dio-odi/"],
    ["Application Mappings", "https://vocab.danielberanek.cz/mappings/"],
    ["Corpus Metadata", "https://vocab.danielberanek.cz/metadata/"],
    ["Research Genealogy", "https://vocab.danielberanek.cz/research-genealogy/"],
    ["External Reception", "https://vocab.danielberanek.cz/external-reception/"],
    ["Semantic Change Feed", "https://vocab.danielberanek.cz/semantic-change-feed/"],
    ["Methodology", "https://method.danielberanek.cz/"],
    ["MCP", "https://mcp.danielberanek.cz/"],
    ["DIO/ODI Hub", "https://danielberanek.cz/manifest-dio/"]
  ];
  let previous = -1;
  for (const [label, href] of expected) {
    const position = primary.indexOf(`href="${href}"`);
    assert.ok(position > previous, `Missing or out-of-order primary item: ${label}`);
    previous = position;
  }
  assert.ok(!primary.includes('href="#tools"'));
  assert.ok(!primary.includes("Source repository"));
});

test("MCP page-local links are separated from the global navigation", () => {
  const local = homepageSource.match(/<nav class="project-nav" aria-label="MCP page navigation">([\s\S]*?)<\/nav>/)?.[1] ?? "";
  assert.match(local, /href="#tools"/);
  assert.ok(local.includes('href="https://github.com/dan-beranek/dio-odi-mcp"'));
});

test("MCP page-local navigation exposes its sections in order", () => {
  const local = homepageSource.match(/<nav class="project-nav" aria-label="MCP page navigation">([\s\S]*?)<\/nav>/)?.[1] ?? "";
  const links = [...local.matchAll(/<a href="([^"]+)">([^<]+)<\/a>/g)].map((match) => [match[2].trim(), match[1]]);
  assert.deepEqual(links, [
    ["Quick start", "#quick-start"],
    ["Tools", "#tools"],
    ["Versions and provenance", "#provenance"],
    ["Source repository", "https://github.com/dan-beranek/dio-odi-mcp"]
  ]);
});

test("MCP global and local navigation remain wrap-capable at narrow viewports", () => {
  assert.match(homepageSource, /\.site-nav\s*\{[^}]*display:flex[^}]*flex-wrap:wrap/s);
  assert.match(homepageSource, /\.project-nav\s*\{[^}]*display:flex[^}]*flex-wrap:wrap/s);
});
