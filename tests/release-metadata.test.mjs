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
  assert.equal(canonicalKeywords.some((keyword) => keyword.includes("K6")), false);
  assert.ok(keywordRegistry.chunks.C4_semantic_connectome);
  assert.equal("C4_k6" in keywordRegistry.chunks, false);
  assert.equal(JSON.stringify(keywordRegistry).includes("K6"), false);
  assert.deepEqual(zenodo.keywords, canonicalKeywords);
  assert.deepEqual(readCffKeywords(citation), canonicalKeywords);
});


test("Zenodo description documents the complete v0.1.6 MCP surface and boundaries", () => {
  const description = zenodo.description;
  const wordCount = description.trim().split(/\\s+/).length;
  const paragraphs = description.split(/\\n\\s*\\n/).filter((part) => part.trim());
  assert.ok(wordCount >= 700, `Expected a full archival description, received ${wordCount} words`);
  assert.ok(paragraphs.length >= 12, `Expected distinct paragraphs/sections, received ${paragraphs.length}`);

  const requiredTerms = [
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
    "get_orkg_record_graph",
    "dio-odi://reference/status",
    "dio-odi://reference/vocabulary",
    "dio-odi://diagnostics/reconstruction-failure-taxonomy",
    "dio-odi://contracts/evidence-promotion",
    "dio-odi://contracts/commit-boundary",
    "dio-odi://mappings/agentic-er",
    "dio-odi://mappings/policy-as-code",
    "plan_mutation_guardrail_integration",
    "Entity Substitution",
    "Merge Failure",
    "Split Failure",
    "Entity Omission",
    "Semantic Fragmentation",
    "Temporal Discontinuity",
    "Temporal Misalignment",
    "Contextual Displacement",
    "READ",
    "STAGE_LOCAL",
    "REVERSIBLE_WRITE",
    "IRREVERSIBLE_WRITE",
    "MERGE",
    "SPLIT",
    "UNMERGE",
    "OTHER",
    "2026-07-28",
    "2025-11-25",
    "0.1.19",
    "0.2.1",
    "CC BY 4.0",
    "MIT"
  ];
  for (const term of requiredTerms) {
    assert.ok(description.includes(term), `Zenodo description is missing: ${term}`);
  }
});
