import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const codemeta = JSON.parse(await readFile(new URL("../codemeta.json", import.meta.url), "utf8"));
const packageJson = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
const zenodo = JSON.parse(await readFile(new URL("../.zenodo.json", import.meta.url), "utf8"));
const keywordRegistry = JSON.parse(await readFile(
  new URL("../metadata/keyword-registry.snapshot.json", import.meta.url),
  "utf8"
));
const citation = await readFile(new URL("../CITATION.cff", import.meta.url), "utf8");

function readCffKeywords(source) {
  const match = source.match(/^keywords:\\r?\\n((?:  - .*\\r?\\n?)+)/m);
  assert.ok(match, "CITATION.cff must contain a keyword sequence");
  return match[1].trimEnd().split(/\\r?\\n/).map((line) => {
    const item = line.match(/^  - ("(?:[^"\\\\]|\\\\.)*")$/);
    assert.ok(item, `Unsupported CFF keyword item: ${line}`);
    return JSON.parse(item[1]);
  });
}

test("CodeMeta uses the current released JSON-LD context and software type", () => {
  assert.equal(codemeta["@context"], "https://w3id.org/codemeta/4.0");
  assert.equal(codemeta["@type"], "SoftwareSourceCode");
  assert.equal(codemeta.name, citation.match(/^title: "(.+)"$/m)?.[1]);
});

test("CodeMeta software identity and version agree with Zenodo and CFF", () => {
  const conceptDoi = citation.match(/^    value: "([^"]+)"$/m)?.[1];
  assert.ok(conceptDoi, "CITATION.cff must identify the Concept DOI");
  assert.equal(codemeta["@id"], `https://doi.org/${conceptDoi}`);
  assert.equal(codemeta.identifier, `https://doi.org/${conceptDoi}`);
  assert.equal(codemeta.version, packageJson.version);
  assert.equal(codemeta.version, zenodo.version);
  assert.equal(codemeta.version, citation.match(/^version: (.+)$/m)?.[1]);
});

test("CodeMeta author, repository and issue tracker resolve to the CFF identities", () => {
  const cffOrcid = citation.match(/orcid: "([^"]+)"/)?.[1];
  const cffRepository = citation.match(/^repository-code: "([^"]+)"$/m)?.[1];
  assert.equal(codemeta.author.length, 1);
  assert.equal(codemeta.author[0]["@type"], "Person");
  assert.equal(codemeta.author[0]["@id"], cffOrcid);
  assert.equal(codemeta.maintainer["@id"], cffOrcid);
  assert.equal(codemeta.codeRepository, cffRepository);
  assert.equal(codemeta.issueTracker, `${cffRepository}/issues`);
});

test("CodeMeta distinguishes MIT software from CC BY 4.0 bundled reference content", () => {
  assert.equal(codemeta.license, "https://spdx.org/licenses/MIT");
  assert.equal(packageJson.license, "MIT");
  assert.equal(zenodo.license, "MIT");
  assert.equal(citation.match(/^license: (.+)$/m)?.[1], "MIT");
  assert.equal(codemeta.hasPart["@type"], "Dataset");
  assert.equal(codemeta.hasPart.license, "https://creativecommons.org/licenses/by/4.0/");
  assert.match(codemeta.description, /software implementation is MIT-licensed/i);
  assert.match(codemeta.description, /separate CC BY 4\\.0 license/i);
});

test("CodeMeta exports the complete canonical ordered MCP keyword profile", () => {
  const canonical = keywordRegistry.work_profiles?.["mcp-server"]?.resolved_keywords;
  assert.equal(keywordRegistry.status, "canonical-approved");
  assert.equal(keywordRegistry.registry_version, "2.13.1");
  assert.equal(canonical.length, 51);
  assert.deepEqual(codemeta.keywords, canonical);
  assert.deepEqual(codemeta.keywords, zenodo.keywords);
  assert.deepEqual(readCffKeywords(citation), canonical);
  assert.equal(codemeta.keywords.some((keyword) => keyword.includes("K6")), false);
});

test("CodeMeta describes the deployed MCP runtime and service endpoints", () => {
  assert.equal(codemeta.url, "https://mcp.danielberanek.cz/");
  assert.ok(codemeta.relatedLink.includes("https://mcp.danielberanek.cz/mcp"));
  assert.ok(codemeta.relatedLink.includes("https://mcp.danielberanek.cz/.well-known/api-catalog"));
  assert.equal(codemeta.runtimePlatform, "Cloudflare Workers");
  assert.deepEqual(codemeta.programmingLanguage, ["TypeScript", "JavaScript"]);
});
