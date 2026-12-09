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

test("MCP separates the complete canonical global navigation from local page navigation", async () => {
  const source = await readFile(new URL("../src/index.ts", import.meta.url), "utf8");
  const globalStart = source.indexOf('<nav class="site-nav" aria-label="Primary navigation">');
  const globalEnd = source.indexOf("</nav>", globalStart);
  const localStart = source.indexOf('<nav class="project-nav" aria-label="MCP page navigation">');
  const localEnd = source.indexOf("</nav>", localStart);
  assert.ok(globalStart >= 0 && globalEnd > globalStart);
  assert.ok(localStart > globalEnd && localEnd > localStart);
  const globalNav = source.slice(globalStart, globalEnd);
  const localNav = source.slice(localStart, localEnd);
  const globalLabels = [...globalNav.matchAll(/>([^<>]+)<\/a>/g)].map((match) => match[1].trim());
  assert.deepEqual(globalLabels, ["DIO/ODI Reference Model","Reference Vocabulary","Application Mappings","Corpus Metadata","Research Genealogy","External Reception","Semantic Change Feed","Methodology","MCP","DIO/ODI Hub"]);
  assert.match(globalNav, /aria-current="page"/);
  assert.match(localNav, /href="#tools"/);
  assert.match(localNav, /href="#quick-start"/);
  assert.doesNotMatch(globalNav, /href="#tools"|Source repository/);
  assert.match(source, /\.site-nav,\.project-nav[^{]*\{[^}]*flex-wrap:wrap/s);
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
