import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const packageJson = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
const zenodo = JSON.parse(await readFile(new URL("../.zenodo.json", import.meta.url), "utf8"));
const keywordRegistry = JSON.parse(await readFile(
  new URL("../metadata/keyword-registry.snapshot.json", import.meta.url),
  "utf8"
));
const citation = await readFile(new URL("../CITATION.cff", import.meta.url), "utf8");

// The Zenodo software record uses the full work-level MCP profile, not the
// narrower homepage/webpage profile. The canonical profile defines both
// keyword membership and ordering for this software object.
const canonicalKeywords = keywordRegistry.work_profiles?.["mcp-server"]?.resolved_keywords;

function readCffKeywords(source) {
  const match = source.match(/^keywords:\r?\n((?:  - .*\r?\n?)+)/m);
  assert.ok(match, "CITATION.cff must contain a keyword sequence");
  return match[1].trimEnd().split(/\r?\n/).map((line) => {
    const item = line.match(/^  - ("(?:[^"\\]|\\.)*")$/);
    assert.ok(item, `Unsupported CFF keyword item: ${line}`);
    return JSON.parse(item[1]);
  });
}

test("Zenodo and Citation File versions match the MCP package version", () => {
  assert.equal(zenodo.version, packageJson.version);
  const cffVersion = citation.match(/^version: (.+)$/m)?.[1];
  assert.equal(cffVersion, packageJson.version);
});

test("Zenodo and CFF export the complete ordered canonical MCP software keyword profile", () => {
  assert.equal(keywordRegistry.status, "canonical-approved");
  assert.equal(keywordRegistry.registry_version, "2.13.1");
  assert.ok(Array.isArray(canonicalKeywords));
  assert.equal(canonicalKeywords.length, 51);
  assert.ok(canonicalKeywords.includes("Semantic Connectome"));
  assert.equal(canonicalKeywords.some((keyword) => /\\bK6\\b/.test(keyword)), false);
  assert.ok(keywordRegistry.chunks.C4_semantic_connectome);
  assert.equal("C4_k6" in keywordRegistry.chunks, false);
  assert.equal(JSON.stringify(keywordRegistry).includes("K6"), false);
  assert.deepEqual(zenodo.keywords, canonicalKeywords);
  assert.deepEqual(readCffKeywords(citation), canonicalKeywords);
});
