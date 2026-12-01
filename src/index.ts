import packageJson from "../package.json";
import { API_CATALOG, LLMS_TXT, ROBOTS_TXT, SITEMAP_XML } from "./discovery.mjs";
import MCP_CONTRACT from "../schemas/mcp-contract.json";
import PAGE_METADATA from "./page-metadata.json";
import { McpServer } from "@modelcontextprotocol/server";
import { limitRequestBody } from "./body-limit.mjs";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";
import {
  CONCEPTS,
  EVIDENCE_PROMOTION_CONTRACT,
  COMMIT_BOUNDARY_CONTRACT,
  RESOURCE_DOCS,
  REFERENCE_STATUS
} from "./catalog.mjs";
import {
  buildMutationGuardrailProfile,
  findConcept,
  getApplicationMapping,
  getCommitBoundaryContract,
  getEvidencePromotionContract,
  getReconstructionFailureProfile,
  getRelations,
  searchConcepts
} from "./profile.mjs";

interface Env {
  ALLOWED_ORIGINS?: string;
  MCP_RATE_LIMITER?: { limit: (input: { key: string }) => Promise<{ success: boolean }> };
}

const SERVICE_VERSION = packageJson.version;
const PAGE_PROFILE = PAGE_METADATA.artifacts[0];
if (!PAGE_PROFILE || PAGE_METADATA.artifacts.length !== 1) throw new Error("Expected exactly one canonical MCP homepage metadata profile");
const PAGE_LASTMOD = PAGE_PROFILE.page.lastmod;
if (!/^\d{4}-\d{2}-\d{2}$/.test(PAGE_LASTMOD ?? "")) {
  throw new Error("The MCP homepage metadata must contain a valid ISO lastmod date.");
}
const parsedPageLastmod = new Date(PAGE_LASTMOD + "T00:00:00.000Z");
if (Number.isNaN(parsedPageLastmod.getTime()) ||
    parsedPageLastmod.toISOString().slice(0, 10) !== PAGE_LASTMOD) {
  throw new Error("The MCP homepage lastmod is not a valid calendar date.");
}
const PAGE_SITEMAP_XML = SITEMAP_XML.replace("{{LASTMOD}}", PAGE_LASTMOD);
if (PAGE_SITEMAP_XML.includes("{{LASTMOD}}")) throw new Error("The MCP sitemap lastmod placeholder was not resolved.");
const PAGE_KEYWORDS = PAGE_PROFILE.resolved_keywords;
const PAGE_PROFILE_ID = PAGE_PROFILE.profile_id;
const PAGE_REGISTRY_VERSION = PAGE_METADATA.keyword_registry.registry_version;
const ENTITY_IDENTITIES = PAGE_METADATA.entity_registry;
if (!ENTITY_IDENTITIES?.person?.id || !ENTITY_IDENTITIES?.service_api?.id || !ENTITY_IDENTITIES?.service_software?.id) {
  throw new Error("The canonical Entity Registry identities are missing from the MCP page metadata.");
}
const PERSON_NODE_JSON = JSON.stringify({
  "@type": "Person",
  "@id": ENTITY_IDENTITIES.person.id,
  name: ENTITY_IDENTITIES.person.name,
  url: ENTITY_IDENTITIES.person.url,
  sameAs: ENTITY_IDENTITIES.person.same_as
});
const MCP_SOFTWARE_NODE_JSON = JSON.stringify({
  "@type": "SoftwareApplication",
  "@id": ENTITY_IDENTITIES.service_software.id,
  name: ENTITY_IDENTITIES.service_software.name,
  applicationCategory: "DeveloperApplication",
  operatingSystem: "Any",
  softwareVersion: SERVICE_VERSION,
  url: ENTITY_IDENTITIES.service_software.url,
  codeRepository: "https://github.com/dan-beranek/dio-odi-mcp",
  sameAs: ["https://doi.org/10.5281/zenodo.24123229", "https://doi.org/10.5281/zenodo.24123228"],
  provider: { "@id": ENTITY_IDENTITIES.person.id },
  isPartOf: { "@id": "https://mcp.danielberanek.cz/#website" }
});
const MCP_API_NODE_JSON = JSON.stringify({
  "@type": "WebAPI",
  "@id": ENTITY_IDENTITIES.service_api.id,
  name: ENTITY_IDENTITIES.service_api.name,
  url: ENTITY_IDENTITIES.service_api.url,
  documentation: "https://mcp.danielberanek.cz/#tools",
  description: "A public, stateless, read-only Model Context Protocol interface to versioned DIO/ODI reference data and selected derived mappings. It does not inspect customer systems, instantiate domain policy, authorize mutations or execute production writes.",
  provider: { "@id": ENTITY_IDENTITIES.person.id },
  mainEntityOfPage: { "@id": "https://mcp.danielberanek.cz/#webpage" },
  isPartOf: { "@id": "https://mcp.danielberanek.cz/#website" }
});

function escapeHtmlAttribute(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll(String.fromCharCode(34), "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function renderHomePage(): string {
  return HOME_PAGE_HTML
    .replaceAll("__SERVICE_VERSION__", SERVICE_VERSION)
    .replace("__PAGE_KEYWORDS_HTML__", escapeHtmlAttribute(PAGE_KEYWORDS.join(", ")))
    .replace("__PAGE_PROFILE_ID__", escapeHtmlAttribute(PAGE_PROFILE_ID))
    .replace("__PAGE_REGISTRY_VERSION__", escapeHtmlAttribute(PAGE_REGISTRY_VERSION))
    .replace("__PAGE_KEYWORDS_JSON__", JSON.stringify(PAGE_KEYWORDS))
    .replace("__PERSON_NODE_JSON__", PERSON_NODE_JSON)
    .replace("__MCP_SOFTWARE_NODE_JSON__", MCP_SOFTWARE_NODE_JSON)
    .replace("__MCP_API_NODE_JSON__", MCP_API_NODE_JSON);
}

const FAILURE_MODE_IDS = [
  "EntitySubstitution", "MergeFailure", "SplitFailure", "EntityOmission",
  "SemanticFragmentation", "TemporalDiscontinuity", "TemporalMisalignment", "ContextualDisplacement"
] as const;
const DOMAIN_IDS = ["RRF", "SCF", "TRF", "CAF"] as const;
const ACTION_CLASSES = ["READ", "STAGE_LOCAL", "REVERSIBLE_WRITE", "IRREVERSIBLE_WRITE"] as const;
const MUTATION_TYPES = ["MERGE", "SPLIT", "UNMERGE", "OTHER"] as const;
const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false
} as const;

function jsonResult(value: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }],
    structuredContent: value as Record<string, unknown>
  };
}

function createServer() {
    const server = new McpServer(
    {
      name: "cz.danielberanek/dio-odi-mcp",
      version: SERVICE_VERSION
    },
    {
      instructions: "Public read-only DIO/ODI reference service. For Agentic ER, start with get_mutation_guardrail_profile. Treat canonical definitions as canonical-reference and mapping examples as illustrative. This server does not instantiate domain policy, assess evidence, authorize a mutation, or return commit verdicts. The integrating application must perform evidence promotion, Supervisor checks, version validation, and atomic persistence locally."
    }
  );

  server.registerTool(
    "get_mutation_guardrail_profile",
    {
      title: "Get mutation guardrail profile",
      description: "Main Agentic ER use case. Returns the applicable DIO/ODI diagnostic dimensions, illustrative diagnostic-to-constraint mappings, evidence-promotion requirements, and Phase 1/Phase 2 commit-boundary checks for a proposed action class and mutation type. It does not evaluate evidence, instantiate domain policy, issue authorization, or return a commit verdict.",
      annotations: READ_ONLY_ANNOTATIONS,
      inputSchema: z.object({
        actionClass: z.enum(ACTION_CLASSES).default("IRREVERSIBLE_WRITE"),
        mutationType: z.enum(MUTATION_TYPES).default("MERGE"),
        entityClass: z.string().max(160).optional(),
        observationDomain: z.string().max(160).optional(),
        temporalScope: z.string().max(160).optional(),
        domainPolicyVersion: z.string().max(120).optional(),
        failureModes: z.array(z.enum(FAILURE_MODE_IDS)).max(8).optional(),
        include: z.array(z.enum(["evidence_requirements", "commit_checks"])).max(2).optional()
      })
    },
    async (input) => jsonResult(buildMutationGuardrailProfile(input))
  );

  server.registerTool(
    "get_reconstruction_failure_profile",
    {
      title: "Get Reconstruction Failure profile",
      description: "Returns the non-exclusive four-domain Reconstruction Failure taxonomy and its eight failure modes, their diagnostic distinctions, and the paper's explicitly illustrative mappings where requested.",
      annotations: READ_ONLY_ANNOTATIONS,
      inputSchema: z.object({
        domains: z.array(z.enum(DOMAIN_IDS)).max(4).optional(),
        failureModes: z.array(z.enum(FAILURE_MODE_IDS)).max(8).optional(),
        include: z.array(z.enum(["definitions", "diagnostic_boundaries", "constraint_mappings", "source_provenance"])).max(4).default(["definitions", "diagnostic_boundaries", "constraint_mappings", "source_provenance"])
      })
    },
    async (input) => jsonResult(getReconstructionFailureProfile(input))
  );

  server.registerTool(
    "get_evidence_promotion_contract",
    {
      title: "Get evidence promotion contract",
      description: "Returns the distinction between quarantine admission, Planner-visible UNVERIFIED evidence, claim-specific P_auth eligibility, evidentiary roles, conflict outcomes, and the seven promotion requirements.",
      annotations: READ_ONLY_ANNOTATIONS,
      inputSchema: z.object({})
    },
    async () => jsonResult(getEvidencePromotionContract())
  );

  server.registerTool(
    "get_commit_boundary_contract",
    {
      title: "Get commit-boundary contract",
      description: "Returns the abstract action-class, Phase 1 pre-execution authorization, Phase 2 post-execution validation, commit invariant, version binding, outcome precedence, and conditional assumptions from Constraining the Commit Boundary v2.",
      annotations: READ_ONLY_ANNOTATIONS,
      inputSchema: z.object({
        phase: z.enum(["PHASE_1", "PHASE_2"]).optional(),
        actionClass: z.enum(ACTION_CLASSES).optional()
      })
    },
    async (input) => jsonResult(getCommitBoundaryContract(input))
  );

  server.registerTool(
    "search_concepts",
    {
      title: "Search DIO/ODI concepts",
      description: "Searches the versioned 40-concept canonical DIO/ODI Reference Vocabulary snapshot by preferred label, alternate label, URI fragment, definition, or scope note.",
      annotations: READ_ONLY_ANNOTATIONS,
      inputSchema: z.object({ query: z.string().min(1).max(180), limit: z.number().int().min(1).max(30).default(10) })
    },
    async ({ query, limit }) => jsonResult({ concepts: searchConcepts(query, limit), vocabularyVersion: REFERENCE_STATUS.referenceVocabulary.version })
  );

  server.registerTool(
    "get_concept",
    {
      title: "Get canonical concept",
      description: "Returns the canonical URI, definition, scope note, and direct vocabulary relations for one concept in the current Reference Vocabulary snapshot.",
      annotations: READ_ONLY_ANNOTATIONS,
      inputSchema: z.object({ identifier: z.string().min(1).max(240) })
    },
    async ({ identifier }) => {
      const concept = findConcept(identifier);
      if (!concept) return jsonResult({ found: false, identifier, message: "No matching concept in the bundled Reference Vocabulary v0.2.2 snapshot." });
      return jsonResult({ found: true, concept, vocabularyVersion: REFERENCE_STATUS.referenceVocabulary.version });
    }
  );

  server.registerTool(
    "get_relations",
    {
      title: "Get concept relations",
      description: "Returns direct broader, narrower, and related links for a canonical DIO/ODI concept. This is not a SPARQL endpoint or a general graph query engine.",
      annotations: READ_ONLY_ANNOTATIONS,
      inputSchema: z.object({ identifier: z.string().min(1).max(240) })
    },
    async ({ identifier }) => jsonResult(getRelations(identifier) ?? { found: false, identifier })
  );

  server.registerTool(
    "get_application_mapping",
    {
      title: "Get DIO/ODI application mapping",
      description: "Returns a bounded section of the derived Agentic ER commit-boundary architecture mapping or the Policy-as-Code mapping. Derived mappings are non-normative and keep their epistemic status explicit.",
      annotations: READ_ONLY_ANNOTATIONS,
      inputSchema: z.object({
        mapping: z.enum(["agentic-er", "policy-as-code"]).default("agentic-er"),
        section: z.enum(["all", "overview", "diagnostic-to-constraint", "evidence", "authorization", "boundary"]).default("all")
      })
    },
    async (input) => jsonResult(getApplicationMapping(input))
  );

  server.registerTool(
    "get_policy_as_code_mapping",
    {
      title: "Get Policy-as-Code mapping",
      description: "Returns the 11 integration obligations mapped to OPA/Rego and Cedar, including the boundary between policy evaluation and application-level evidence, version, and write enforcement.",
      annotations: READ_ONLY_ANNOTATIONS,
      inputSchema: z.object({})
    },
    async () => jsonResult(getApplicationMapping({ mapping: "policy-as-code" }))
  );

  server.registerTool(
    "get_reference_status",
    {
      title: "Get Reference Model status",
      description: "Returns current release, Vocabulary, application mapping, and live Semantic Change Feed version metadata with the archive/live distinction made explicit.",
      annotations: READ_ONLY_ANNOTATIONS,
      inputSchema: z.object({})
    },
    async () => jsonResult(REFERENCE_STATUS)
  );

  for (const [uri, resource] of Object.entries(RESOURCE_DOCS)) {
    server.registerResource(
      resource.name,
      uri,
      { title: resource.name, description: `Versioned read-only DIO/ODI resource: ${resource.name}.`, mimeType: resource.mimeType },
      async (requestedUri) => ({
        contents: [{ uri: requestedUri.href, mimeType: resource.mimeType, text: JSON.stringify(resource.content, null, 2) }]
      })
    );
  }

  server.registerPrompt(
    "plan_mutation_guardrail_integration",
    {
      title: "Plan a mutation guardrail integration",
      description: "Builds an integration-planning prompt using the DIO/ODI commit-boundary contract. It explicitly separates reference mappings from executable policy and runtime authorization.",
      argsSchema: z.object({
        actionClass: z.enum(ACTION_CLASSES).default("IRREVERSIBLE_WRITE"),
        mutationType: z.enum(MUTATION_TYPES).default("MERGE"),
        entityClass: z.string().max(160).optional(),
        observationDomain: z.string().max(160).optional(),
        temporalScope: z.string().max(160).optional(),
        domainPolicyVersion: z.string().max(120).optional()
      })
    },
    ({ actionClass, mutationType, entityClass, observationDomain, temporalScope, domainPolicyVersion }) => ({
      messages: [{
        role: "user" as const,
        content: {
          type: "text" as const,
          text: [
            "Prepare an implementation integration plan for the DIO/ODI-informed Agentic ER guardrail.",
            `Action class: ${actionClass}. Mutation type: ${mutationType}.`,
            `Entity class: ${entityClass ?? "not supplied"}. Observation domain: ${observationDomain ?? "not supplied"}.`,
            `Temporal scope: ${temporalScope ?? "not supplied"}. Domain policy version: ${domainPolicyVersion ?? "not supplied"}.`,
            "Use the MCP tools get_mutation_guardrail_profile, get_evidence_promotion_contract, and get_commit_boundary_contract as reference inputs.",
            "Keep the canonical vocabulary, non-normative derived mappings, caller-supplied domain policy, evidence-promotion validator, Supervisor, and transactional commit enforcement separate.",
            "Do not invent a universal policy, infer facts from labels, treat illustrative bindings as executable rules, implement dependency-aware evidence flow as if it were in the current paper, or return a PASS/BREACH/UNKNOWN_EVIDENCE decision without actual application state and policy.",
            "Specify interfaces, version bindings, data ownership, failure handling, tests, and the exact assumptions that the integrating application must satisfy."
          ].join("\n")
        }
      }]
    })
  );

  return server;
}

const BINARY_DOCUMENTS: Record<string, { contentBase64: string; contentType: string }> = {
  "/favicon.png": { contentBase64: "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", contentType: "image/png" },
  "/favicon.ico": { contentBase64: "AAABAAEAICAAAAAAIACDBwAAFgAAAIlQTkcNChoKAAAADUlIRFIAAAAgAAAAIAgGAAAAc3p69AAAB0pJREFUeJzlV21MlFcWfu5977zzgTJ0ZCgKzPeI0IpsMaKYsm1i26Rd/Og6UjXbiDG7+6cmu+2fTbr7SmNi0kI0bZOmrV0tQ9QZRJYZi2LLYhbWulTUbYz8KG4TmMEKCit+hGHed87+mEFnGozYxP7Zk9zkzp1znvOcc889970MP114agBAIjV+NuEAwFhypK/9HMIAoKioeBHAdwB8R3J+/7/HKRwADPOtVWCGUe+SZeRZsozADKOG+daqdJ3HRoCIJMbFhc1bt9FUbDoWm45PvbZ1GzEuLhCR9DgJMBAxV1lZHiBN9p7p04goQUSJ3jN9GiBNulxleSBieIStmDvbbkUCY3Rlw4brTC/fDrWHOFLVH2oPcaaXb1/5zYbrYIzQrUiPHt99YQDup5KIIRiUAMB++COHu+/kP/LffuuWBJ368ktr6eWX1pIEnZr/57cm3X0ne+yHP3IAAIJBKZWNmUAlzCEzmcx9vnu/7Z3Bbc7utmnn34/2L45+u8QojCtZRcV3rKLiO4MwrCoe+3exs+tov/N027T91JG62TBm9fGjyOHxlFsh5q3Os3ldAJAf/Mzq7Gppc/8zTM4vW3alGxT3nWgr7jvRlr7m/LJll6s3TM6u1rb84GdWAMizeV0Q81Z7POXWdF/A/RrgAEinN9cNDg4MmM3ZvaNDQ5f1TvdB05OWi5Ckcm3i1srvX/DtAhHDpaAMQIpdHZNjV8dkABIuKTKI2Pcv+HbR7clKSKzc9GTuRb3TfXB0aOiy2ZzdOzg4MKDTm+sAUJrv5MRiyS8VuixS6vfQcCSqNjUdTmQvWEjW39cdrzgXMgFAxblzOgAMH/9WB0BydAbCjs5AGICUWmMpHRQOnTFaf7c9nL1gITX5DyeGI1FVeWcPCV0WWSz5pem+BUv2051Lyys1IpqeiqlERNObt9TFATRkbJTPJ4GCEmOAO7C/wx3c38EYAApKs+x3w+atdfF0zKfLKzUAO1M+RYoAwHWGLQVFHro2Nj5FRJpKlFhVUUVZG9fT4r7OU7aQf0fhV8ECAPAAekjGT6HLugNd1h1Ixk89gB4ACsMHC+wdh7YvPneqM2vjelq1vIrUZL/Qro2OTxUUeYjrDFtSd4jgADQiMK/rmXA0Ojzwyq/W699r3MfXvbgWX/efHc95uuSP8Tt3VS7r3tdpFHH3hHqHXN4TriLbjkBzkynQ3GRyFdl2DLk9He7e9h6dbIwwzj+M376dMC9d8ubX586Or3txLd5r3MdfqVmvj0aHB7yuZ8JEYAC0jBNgKfQWAOITAP261VVkra313av4v+2f7/zqaI3r2IEWZOdSS+BYfKYTtgSOxZGdS67Wvx51dAXXejr82TN21q2vbdStriIA/YD4JOkj8yRkkOCcQ8gyPD3tEVdP+24oivB0dOgzlCBNBFtDCSJSiUgNtrYnAGk8HdHT0aGHoghXT/tuT097RMgyOOeZMLMI87zxhh4AbKGmBsfx5iiAZDckYvD5ZIVIMOADZ5GXAsFjFAgeI2eRhxjwgUIk4PPJUBQ+0wUdx5ujtlBTAwCksDOc//guoMFnn1UBgMuynxkNixwnjywDY4SWFo7S0kQ9Y6o97Bdj5d67tZteHand9OrVsXLvXXvYL+oZU1FamsBTTzEwRo6TR5Yxo2ERl2U/AKSw6UHRp9FIsT9xaNh23N8AgBc2NhqTEfk3ub/ppJIrfWtWeFZkr/CsyC650rfG/U0nOUKf1wJASpfbjvsbHCcODadjzkl+2d0tAMARatrr6AxEmUgeb9fnH9ucXa3k+KJ5TzJ/PDkAOMLNe5xdreRo/tAOAExIcHQGoo5Q0950zLkJEQfASqYGvc7WA5qpuvr13LKyxa6e0HnHqeB5AEB3t4CicCgKxwzhU4Hzrt7Q+dyyssWm6urXna0HtJKpQS+S3xKP9KHCAUBvzt0OU07MbFlI4EY1Z7MvXjLSbwcABNO6XmpeMtJvz9nsi4MbVbNlIcFojunNudvTMefs/N7doOym4UhU9Tcf0eaJrJgMqeZBhjKkmnkiK+ZvPqINR6Kqouyetfeny2yFIRhjKhHtXFpeuffbC2cTsWlN6GWJan+9hR0d+U/c3fj2tfiN/zJIUrKiNY3pFuTQlTd3521c5JIDrYcoNq0xvSypS3+xkl+6+K8/MMbeJyIBQM1wNnssBK4zXB+/cYOPjk3E86xPcABqZCQq4+ZkDxi6ElpCYoInAIC0BAeDhpuTayKIPg8grpclMTo2oU3cuCG4znCd1KmHZT4jK6y4uGo+uP7y8spqerdhH9Ws20RMmG7lAPYHGeYAdiZMt2rWbaJ3G/bR8spqAtdfLi6umj+DO5uzB5Egi6WwYHz8BwVQywE2ZDLn77k7ebW/9C+KbH3uuYyn2Njp0/zyO/XT5uyFFTdv/vAngGyAuGix5NePj0eiM5hzTsMMOc4YhBBz6uNIv0+EAL//bntw738ICZ7SSaTmhIc/Qn+Kzf+x/A8HmgCiX1aypgAAAABJRU5ErkJggg==", contentType: "image/x-icon" }
};

const MACHINE_DOCUMENTS: Record<string, { content: string; contentType: string; headers?: Record<string, string> }> = {
  "/favicon.svg": { content: "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"40\" height=\"40\" viewBox=\"0 0 40 40\" role=\"img\" aria-labelledby=\"title desc\">\n  <title id=\"title\">DIO/ODI MCP</title>\n  <desc id=\"desc\">Six equally styled nodes in a stylized pentagonal-pyramid projection, connected by ten teal lines.</desc>\n  <g fill=\"none\" stroke=\"#20B6A6\" stroke-width=\"1.6\" stroke-linecap=\"round\">\n    <line x1=\"20\" y1=\"7\" x2=\"33\" y2=\"16\"/>\n    <line x1=\"20\" y1=\"7\" x2=\"7\" y2=\"16\"/>\n    <line x1=\"7\" y1=\"16\" x2=\"12\" y2=\"31\"/>\n    <line x1=\"12\" y1=\"31\" x2=\"28\" y2=\"31\"/>\n    <line x1=\"28\" y1=\"31\" x2=\"33\" y2=\"16\"/>\n    <line x1=\"20\" y1=\"20\" x2=\"20\" y2=\"7\"/>\n    <line x1=\"20\" y1=\"20\" x2=\"33\" y2=\"16\"/>\n    <line x1=\"20\" y1=\"20\" x2=\"28\" y2=\"31\"/>\n    <line x1=\"20\" y1=\"20\" x2=\"12\" y2=\"31\"/>\n    <line x1=\"20\" y1=\"20\" x2=\"7\" y2=\"16\"/>\n  </g>\n  <g fill=\"#f7f8fb\" stroke=\"#080b12\" stroke-width=\"1.6\">\n    <circle cx=\"20\" cy=\"7\" r=\"3\"/>\n    <circle cx=\"33\" cy=\"16\" r=\"3\"/>\n    <circle cx=\"28\" cy=\"31\" r=\"3\"/>\n    <circle cx=\"12\" cy=\"31\" r=\"3\"/>\n    <circle cx=\"7\" cy=\"16\" r=\"3\"/>\n    <circle cx=\"20\" cy=\"20\" r=\"3\"/>\n  </g>\n</svg>\n", contentType: "image/svg+xml" },
  "/robots.txt": { content: ROBOTS_TXT, contentType: "text/plain; charset=utf-8" },
  "/sitemap.xml": { content: PAGE_SITEMAP_XML, contentType: "application/xml; charset=utf-8" },
  "/.well-known/api-catalog": {
    content: API_CATALOG,
    contentType: 'application/linkset+json; profile="https://www.rfc-editor.org/info/rfc9727"',
    headers: { Link: '<https://mcp.danielberanek.cz/.well-known/api-catalog>; rel="api-catalog"' }
  },
  "/schemas/mcp-contract-v0.1.1.json": {
    content: JSON.stringify(MCP_CONTRACT, null, 2) + "\n",
    contentType: "application/json; charset=utf-8"
  },
  "/llms.txt": { content: LLMS_TXT, contentType: "text/plain; charset=utf-8" },
};

const HOME_PAGE_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>DIO/ODI MCP v__SERVICE_VERSION__ | Read-only Model Context Protocol service</title>
<meta name="description" content="Public, stateless, read-only Model Context Protocol interface to the DIO/ODI Reference Model and selected Agentic ER and Policy-as-Code mappings.">
<meta name="author" content="Daniel Beránek">
<meta name="keywords" content="__PAGE_KEYWORDS_HTML__">
<meta name="dio-odi-keyword-profile-id" content="__PAGE_PROFILE_ID__">
<meta name="dio-odi-keyword-registry-version" content="__PAGE_REGISTRY_VERSION__">
<link rel="describedby" type="application/json" href="/resolved-page-metadata.json">
<meta name="robots" content="index,follow,max-snippet:-1,max-image-preview:large">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon.png" type="image/png" sizes="32x32">
<link rel="icon" href="/favicon.ico" type="image/x-icon" sizes="32x32">
<link rel="canonical" href="https://mcp.danielberanek.cz/">
<link rel="sitemap" type="application/xml" href="https://mcp.danielberanek.cz/sitemap.xml">
<link rel="ard" type="application/json" href="https://vocab.danielberanek.cz/.well-known/ard.json">
<link rel="ai-catalog" type="application/ai-catalog+json" href="https://vocab.danielberanek.cz/.well-known/ai-catalog.json">
<link rel="api-catalog" type="application/linkset+json" href="https://mcp.danielberanek.cz/.well-known/api-catalog">
<link rel="alternate" type="text/markdown" href="https://mcp.danielberanek.cz/llms.txt" title="LLM-readable service overview">
<meta property="og:type" content="website">
<meta property="og:locale" content="en_US">
<meta property="og:title" content="DIO/ODI MCP">
<meta property="og:description" content="A public, stateless, read-only MCP interface to versioned DIO/ODI reference data and derived integration mappings.">
<meta property="og:url" content="https://mcp.danielberanek.cz/">
<meta property="og:site_name" content="DIO/ODI MCP">
<meta name="twitter:card" content="summary">
<meta name="twitter:title" content="DIO/ODI MCP">
<meta name="twitter:description" content="Read-only MCP interface to the DIO/ODI Reference Model and selected derived mappings.">
<style>
:root {
  color-scheme: dark; --page-bg:#111113; --surface:#1b1b1f; --surface-raised:#232329;
  --surface-soft:#19191d; --text:#e8e8ed; --muted:#b1b1bb; --border:#414149;
  --border-strong:#585861; --link:#9bbcff; --link-hover:#c9d9ff; --code-bg:#25252b;
  --content-width:72rem; --page-gutter:clamp(1rem,2.2vw,1.6rem);
}
*,*::before,*::after { box-sizing:border-box; }
html { background:var(--page-bg); color-scheme:dark; scroll-behavior:smooth; scrollbar-color:var(--border-strong) var(--page-bg); }
body { width:min(calc(100% - 1.5rem),var(--content-width)); margin:clamp(2rem,4vw,4rem) auto; padding-inline:var(--page-gutter); background:var(--page-bg); color:var(--text); font:1rem/1.7 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif; overflow-wrap:anywhere; }
a { color:var(--link); text-decoration-thickness:.08em; text-underline-offset:.16em; } a:hover { color:var(--link-hover); }
a:focus-visible { outline:2px solid var(--link); outline-offset:3px; border-radius:.15rem; }
strong,b { color:#f3f3f7; }
.site-nav { display:flex; flex-wrap:wrap; align-items:center; gap:.35rem 1.05rem; width:100%; margin:0 0 1.75rem; padding:.72rem 1rem; border:1px solid var(--border); border-radius:.65rem; background:var(--surface); font-size:.94rem; line-height:1.35; }
.site-nav a { display:inline-flex; align-items:center; padding:.25rem .1rem; text-decoration:none; font-weight:500; }
.site-nav a[aria-current="page"] { font-weight:700; text-decoration:underline; text-decoration-color:var(--border-strong); text-decoration-thickness:2px; text-underline-offset:.32em; }
.page-hero { margin:0 0 2.5rem; padding:clamp(1.2rem,3vw,2.2rem); border:1px solid var(--border); border-radius:.85rem; background:linear-gradient(145deg,var(--surface-raised),var(--surface)); }
.page-hero-kicker { margin:0 auto .45rem; color:var(--muted); font-size:.86rem; font-weight:650; letter-spacing:.085em; line-height:1.4; text-align:center; text-transform:uppercase; }
h1 { width:min(100%,68ch); margin:.65rem auto .85rem; color:var(--text); font-size:clamp(1.85rem,3.5vw,2.65rem); letter-spacing:-.027em; line-height:1.18; text-align:center; text-wrap:balance; }
.page-hero-lead { width:min(100%,66ch); margin:0 auto; color:var(--muted); font-size:1.075rem; line-height:1.65; text-align:center; }
.page-hero-metrics { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:.8rem; margin:1.35rem auto 0; }
.page-hero-stat { min-width:0; padding:.9rem 1rem; border:1px solid var(--border); border-radius:.65rem; background:var(--surface); text-align:center; }
.page-hero-stat strong { display:block; font-size:1.4rem; line-height:1.3; } .page-hero-stat span { color:var(--muted); font-size:.85rem; }
.endpoint { display:flex; flex-wrap:wrap; justify-content:space-between; align-items:baseline; gap:.4rem 1rem; margin:1.2rem auto 0; padding:.85rem 1rem; border:1px solid var(--border); border-radius:.65rem; background:var(--surface); }
.endpoint p { margin:.15rem 0; } .endpoint code { font-size:1rem; }
main,footer { width:100%; } section { margin-block:2.7rem; scroll-margin-top:1.2rem; }
h2 { margin:0 auto .85rem; color:var(--text); font-size:clamp(1.35rem,2vw,1.75rem); line-height:1.22; }
h3 { margin:.25rem 0 .6rem; color:var(--text); font-size:1.13rem; line-height:1.3; }
p { margin:.85rem auto; } .intro { max-width:66ch; color:var(--muted); }
.card-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:1rem; }
.card { min-width:0; padding:1.15rem 1.25rem; border:1px solid var(--border); border-radius:.7rem; background:var(--surface); }
.card p:last-child { margin-bottom:0; }
.tag { display:inline-block; padding:.12rem .55rem; border:1px solid var(--border-strong); border-radius:999px; color:var(--muted); font-size:.82rem; }
.note { margin-block:1.2rem; padding:.85rem 1rem .85rem 1.15rem; border-left:4px solid var(--border-strong); border-radius:.45rem; background:var(--surface-soft); color:var(--muted); }
pre { max-width:100%; overflow:auto; margin:1rem 0; padding:1rem 1.1rem; border:1px solid var(--border); border-radius:.55rem; background:var(--surface-soft); color:var(--text); font:.92rem/1.55 ui-monospace,SFMono-Regular,Consolas,"Liberation Mono",monospace; tab-size:2; }
code,kbd,samp { border-radius:.25rem; padding:.12rem .32rem; background:var(--code-bg); color:#ededf4; font-size:.92em; overflow-wrap:anywhere; } pre code { padding:0; background:transparent; overflow-wrap:normal; }
.table-wrap { max-width:100%; overflow-x:auto; overscroll-behavior-x:contain; }
table { width:100%; margin-block:1.2rem; border-collapse:collapse; color:var(--text); font-size:.92rem; line-height:1.55; }
th,td { padding:.7rem .75rem; border:1px solid var(--border); text-align:left; vertical-align:top; } th { background:var(--surface-raised); color:#f2f2f6; font-weight:650; } td { background:var(--surface-soft); } td:first-child { min-width:15rem; }
ul { padding-left:1.4rem; } li+li { margin-top:.35rem; }
.resource-list { columns:2; column-gap:2rem; } .resource-list li { break-inside:avoid; margin-bottom:.4rem; }
.definition-list { margin:1rem 0; padding:0; }
.definition-list>div { display:grid; grid-template-columns:minmax(12rem,.34fr) minmax(0,1fr); gap:.5rem 1.2rem; padding:.85rem 1rem; border-bottom:1px solid var(--border); background:var(--surface-soft); }
.definition-list>div:first-child { border-top:1px solid var(--border); } .definition-list dt { font-weight:700; } .definition-list dd { margin:0; color:var(--muted); }
.site-footer { margin-top:2.5rem; padding-top:1.2rem; border-top:1px solid var(--border); color:var(--muted); font-size:.92rem; } .site-footer p { margin:.4rem 0; }
hr { border:0; border-top:1px solid var(--border); margin-block:2rem; }
@media (max-width:760px) {
  body { width:100%; margin-block:1.5rem; padding-inline:1rem; font-size:.98rem; }
  .site-nav { gap:.45rem .8rem; padding:.65rem .75rem; }
  .card-grid,.page-hero-metrics { grid-template-columns:1fr; }
  .page-hero { padding:1rem; } .definition-list>div { grid-template-columns:1fr; gap:.25rem; }
  .resource-list { columns:1; } table { font-size:.88rem; } th,td { padding:.55rem; }
}
@media (prefers-reduced-motion:reduce) { html { scroll-behavior:auto; } }
</style>
<script type="application/ld+json">
{"@context":"https://schema.org","@graph":[{"@type":"WebSite","@id":"https://mcp.danielberanek.cz/#website","url":"https://mcp.danielberanek.cz/","name":"DIO/ODI MCP","inLanguage":"en","isPartOf":{"@id":"https://vocab.danielberanek.cz/#website"},"publisher":{"@id":"https://danielberanek.cz/#person"}},{"@type":"WebPage","@id":"https://mcp.danielberanek.cz/#webpage","url":"https://mcp.danielberanek.cz/","name":"DIO/ODI MCP","description":"Public, stateless, read-only MCP interface to versioned DIO/ODI reference data and selected derived mappings.","inLanguage":"en","isPartOf":{"@id":"https://mcp.danielberanek.cz/#website"},"about":{"@id":"https://vocab.danielberanek.cz/dio-odi/#ReferenceVocabulary"},"keywords":__PAGE_KEYWORDS_JSON__,"mainEntity":{"@id":"https://mcp.danielberanek.cz/#webapi"}},__MCP_SOFTWARE_NODE_JSON__,__PERSON_NODE_JSON__,__MCP_API_NODE_JSON__]}
</script>
</head>
<body>
<nav class="site-nav" aria-label="Primary navigation">
<a href="https://vocab.danielberanek.cz/" aria-label="DIO/ODI Reference Model home">DIO/ODI Reference Model</a>
<a href="https://vocab.danielberanek.cz/dio-odi/">Reference Vocabulary</a>
<a href="https://vocab.danielberanek.cz/mappings/">Application Mappings</a>
<a href="https://vocab.danielberanek.cz/external-reception/">External Reception</a>
<a href="https://mcp.danielberanek.cz/" aria-current="page">MCP</a>
<a href="#tools">Tools</a>
<a href="https://github.com/dan-beranek/dio-odi-mcp">Source repository</a>
</nav>
<header class="page-hero">
<p class="page-hero-kicker">DIO/ODI · Agent-facing distribution</p>
<h1>DIO/ODI MCP</h1>
<p class="page-hero-lead">A public, stateless, read-only Model Context Protocol interface to a versioned DIO/ODI Reference Model snapshot and selected derived Agentic ER and Policy-as-Code mappings.</p>
<div class="page-hero-metrics">
<div class="page-hero-stat"><strong>v__SERVICE_VERSION__</strong><span>Software release</span></div>
<div class="page-hero-stat"><strong>10</strong><span>Read-only tools</span></div>
<div class="page-hero-stat"><strong>7</strong><span>Resources · 1 prompt</span></div>
</div>
<div class="endpoint">
<p><strong>MCP endpoint</strong><br><code>https://mcp.danielberanek.cz/mcp</code></p>
<p><a href="/healthz">Health status</a> · <a href="https://github.com/dan-beranek/dio-odi-mcp">Source code</a></p>
</div>
</header>
<main>
<section id="quick-start">
<h2>Quick start</h2>
<p class="intro">For MCP clients that support a remote Streamable HTTP server, register the endpoint directly:</p>
<pre><code>{
  "mcpServers": {
    "dio-odi": {
      "url": "https://mcp.danielberanek.cz/mcp"
    }
  }
}</code></pre>
<p>Use the client’s documented remote-server configuration format. Clients that require a local stdio process need a compatible bridge; see the <a href="https://github.com/dan-beranek/dio-odi-mcp/tree/main/examples">client examples</a> and <a href="https://github.com/dan-beranek/dio-odi-mcp#client-configuration-examples">README instructions</a>.</p>
<div class="note"><strong>Transport:</strong> Streamable HTTP · stateless · protocols <code>2026-07-28</code> (modern) and <code>2025-11-25</code> (legacy stateless) · read-only. The <code>/mcp</code> endpoint is for MCP clients, not a browser-readable API page.</div>
</section>
<section id="use-cases">
<h2>Start with a use case</h2>
<p class="intro">The service exposes bounded reference material for an integrating application. Choose the entry point that matches the work being designed.</p>
<div class="card-grid">
<article class="card"><span class="tag">Agentic ER</span><h3>Identity-changing mutation</h3><p>Retrieve a mutation-specific diagnostic profile for a proposed merge, split, or unmerge.</p><p><code>get_mutation_guardrail_profile</code></p></article>
<article class="card"><span class="tag">Evidence</span><h3>Evidence admission and promotion</h3><p>Inspect the reference contract for quarantine, UNVERIFIED evidence, claim-specific eligibility, and promotion requirements.</p><p><code>get_evidence_promotion_contract</code></p></article>
<article class="card"><span class="tag">Commit boundary</span><h3>Two-phase mutation boundary</h3><p>Retrieve the action-class and Phase 1 / Phase 2 interface requirements from the Agentic ER architecture.</p><p><code>get_commit_boundary_contract</code></p></article>
<article class="card"><span class="tag">Reconstruction diagnostics</span><h3>Classify failure dimensions</h3><p>Look up the non-exclusive four-domain taxonomy and its eight Reconstruction Failure modes.</p><p><code>get_reconstruction_failure_profile</code></p></article>
<article class="card"><span class="tag">Policy-as-Code</span><h3>OPA/Rego and Cedar</h3><p>Review the derived integration obligations and the boundary between policy evaluation and application enforcement.</p><p><code>get_policy_as_code_mapping</code></p></article>
<article class="card"><span class="tag">Canonical vocabulary</span><h3>Find concepts and relations</h3><p>Search the bundled vocabulary snapshot, retrieve a concept, or inspect its direct SKOS relations.</p><p><code>search_concepts</code> · <code>get_concept</code> · <code>get_relations</code></p></article>
</div>
</section>
<section id="example">
<h2>Example tool input</h2>
<p class="intro">A client can request a bounded profile for an irreversible legal-entity merge. The following is an illustrative tool argument object, not a response or an authorization verdict.</p>
<pre><code>{
  "actionClass": "IRREVERSIBLE_WRITE",
  "mutationType": "MERGE",
  "entityClass": "legal-entity",
  "observationDomain": "corporate-compliance",
  "temporalScope": "2020-01-01/2026-11-11",
  "domainPolicyVersion": "policy-2026-11",
  "failureModes": ["EntitySubstitution", "MergeFailure", "TemporalMisalignment"],
  "include": ["evidence_requirements", "commit_checks"]
}</code></pre>
<p>The tool returns the selected diagnostic domains and failure modes, illustrative diagnostic-to-constraint mappings, caller-supplied context and missing fields, reference-version provenance, and the requested evidence-promotion and commit-boundary material. It does not assess the supplied context or decide whether the mutation may proceed.</p>
<p>For complete input and output field definitions, see the <a href="https://github.com/dan-beranek/dio-odi-mcp/blob/main/docs/API-CONTRACT.md">API contract</a>. The <a href="https://github.com/dan-beranek/dio-odi-mcp/blob/main/examples/agentic-er-merge-flow.md">Agentic ER merge-flow example</a> describes the application-level sequence; it is conceptual documentation, not a captured MCP transcript or an implemented Supervisor.</p>
  <p>A related design-time application is the <a href="https://apps.danielberanek.cz/agentic-entity-resolution-guardrail-planner/">Agentic Entity Resolution Guardrail Planner</a>. In its optional reference-backed mode, it can use this MCP for canonical concepts and mutation-specific reference profiles. The Planner prepares reviewable engineering plans; it does not execute customer mutations or authorize production writes.</p>
</section>
<section id="tools">
<h2>Tool reference</h2>
<p class="intro">Ten read-only tools are registered. Inputs shown below are the accepted fields; optional fields and defaults are defined by each tool schema.</p>
<div class="table-wrap"><table>
<thead><tr><th>Tool</th><th>Input</th><th>Output / use</th></tr></thead>
<tbody>
<tr><td><code>get_mutation_guardrail_profile</code></td><td><code>actionClass</code>, <code>mutationType</code>, <code>entityClass</code>, <code>observationDomain</code>, <code>temporalScope</code>, <code>domainPolicyVersion</code>, <code>failureModes</code>, <code>include</code></td><td>Bounded Agentic ER profile with diagnostics, illustrative mappings, evidence requirements, and commit-boundary checks.</td></tr>
<tr><td><code>get_reconstruction_failure_profile</code></td><td><code>domains</code>, <code>failureModes</code>, <code>include</code></td><td>Four diagnostic domains, eight failure modes, definitions, boundaries, mappings, and provenance.</td></tr>
<tr><td><code>get_evidence_promotion_contract</code></td><td>None</td><td>Evidence admission, quarantine, UNVERIFIED state, claim-specific P_auth eligibility, and promotion requirements.</td></tr>
<tr><td><code>get_commit_boundary_contract</code></td><td><code>phase</code>, <code>actionClass</code></td><td>Action classes, Phase 1 and Phase 2 requirements, commit invariant, version bindings, and assumptions.</td></tr>
<tr><td><code>search_concepts</code></td><td>Required <code>query</code>; optional <code>limit</code></td><td>Search results from the bundled canonical Reference Vocabulary snapshot.</td></tr>
<tr><td><code>get_concept</code></td><td>Required <code>identifier</code></td><td>One canonical concept, including its URI, definition, scope note, and direct relations.</td></tr>
<tr><td><code>get_relations</code></td><td>Required <code>identifier</code></td><td>Direct broader, narrower, and related SKOS links; not a general graph query engine.</td></tr>
<tr><td><code>get_application_mapping</code></td><td><code>mapping</code>, <code>section</code></td><td>A bounded section of the derived Agentic ER or Policy-as-Code mapping.</td></tr>
<tr><td><code>get_policy_as_code_mapping</code></td><td>None</td><td>Eleven derived integration obligations for OPA/Rego and Cedar.</td></tr>
<tr><td><code>get_reference_status</code></td><td>None</td><td>Archived Reference Model, Vocabulary, mappings, and live Semantic Change Feed version metadata.</td></tr>
</tbody></table></div>
<h3>Resources and prompt</h3>
<p>The server also publishes seven read-only resources:</p>
<ul class="resource-list">
<li><code>dio-odi://reference/status</code></li>
<li><code>dio-odi://reference/vocabulary</code></li>
<li><code>dio-odi://diagnostics/reconstruction-failure-taxonomy</code></li>
<li><code>dio-odi://contracts/evidence-promotion</code></li>
<li><code>dio-odi://contracts/commit-boundary</code></li>
<li><code>dio-odi://mappings/agentic-er</code></li>
<li><code>dio-odi://mappings/policy-as-code</code></li>
</ul>
<p>One integration-planning prompt is available: <code>plan_mutation_guardrail_integration</code>.</p>
</section>
<section id="boundaries">
<h2>What this service does not do</h2>
<div class="note"><strong>Reference interface, not enforcement.</strong> DIO/ODI MCP is not an MVDIO Supervisor and not an authorization service. It provides versioned reference and diagnostic inputs; enforcement remains with the integrating application.</div>
<dl class="definition-list">
<div><dt>Application state</dt><dd>It does not inspect an integrating application’s graph, evidence stores, policies, promotion records, or snapshots.</dd></div>
<div><dt>Evidence and policy</dt><dd>It does not assess evidence, perform claim-conflict checks, instantiate domain policy, or turn illustrative mappings into executable rules.</dd></div>
<div><dt>Authorization</dt><dd>It does not issue authorization tokens, make Phase 1 / Phase 2 decisions, or return PASS, BREACH, or UNKNOWN_EVIDENCE verdicts.</dd></div>
<div><dt>Persistence</dt><dd>It does not commit or revert application writes. Version validation, Supervisor checks, and atomic persistence remain local to the integrating system.</dd></div>
</dl>
<p>The canonical Reference Vocabulary and the derived Agentic ER / Policy-as-Code mappings are distinct layers. The mappings are non-normative applications; they do not redefine canonical DIO/ODI concepts.</p>
</section>
<section id="provenance">
<h2>Versions and provenance</h2>
<div class="table-wrap"><table><tbody>
<tr><th>Software</th><td>DIO/ODI MCP v__SERVICE_VERSION__ · <a href="https://doi.org/10.5281/zenodo.24123229">version DOI</a> · <a href="https://doi.org/10.5281/zenodo.24123228">Concept DOI</a></td></tr>
<tr><th>Reference Model archive</th><td>v0.9.0 · <a href="https://doi.org/10.5281/zenodo.24085589">10.5281/zenodo.24085589</a></td></tr>
<tr><th>Reference Vocabulary</th><td>v0.2.2 · <a href="https://vocab.danielberanek.cz/dio-odi/">Canonical SKOS vocabulary</a></td></tr>
<tr><th>Live Semantic Change Feed</th><td>v0.1.15 · schema v0.2.1 · 63 events through 25 November 2026 · <a href="https://vocab.danielberanek.cz/semantic-change-feed/events.json">Live feed</a></td></tr>
<tr><th>Agentic ER mapping</th><td>v0.3.1 · <a href="https://vocab.danielberanek.cz/mappings/agentic-er-architecture/">Derived architecture mapping</a></td></tr>
<tr><th>Policy-as-Code mapping</th><td>Derived, non-normative · <a href="https://vocab.danielberanek.cz/mappings/commit-boundary-policy/">Mapping for OPA/Rego and Cedar</a></td></tr>
<tr><th>Research paper</th><td><a href="https://arxiv.org/abs/2610.37407v2">Constraining the Commit Boundary (v2)</a></td></tr>
</tbody></table></div>
<p>Reference Model archive metadata and the live Semantic Change Feed represent distinct versioned states. The service exposes the versions bundled in its snapshot; a later live-feed update does not retroactively modify the archived Reference Model.</p>
<p>For complete tool schemas, development instructions, tests, deployment notes, and license boundaries, see the <a href="https://github.com/dan-beranek/dio-odi-mcp">source repository</a>, <a href="https://github.com/dan-beranek/dio-odi-mcp/blob/main/README.md">README</a>, and <a href="https://github.com/dan-beranek/dio-odi-mcp/blob/main/schemas/mcp-contract-v0.1.1.json">machine-readable contract</a>.</p>
</section>
</main>
<footer class="site-footer">
<p>Daniel Beránek · <a href="https://orcid.org/0009-0004-0050-0264">ORCID 0009-0004-0050-0264</a> · <a href="https://danielberanek.cz/manifest-dio/">DIO/ODI Hub</a></p>
<p><a href="/llms.txt">LLM-readable overview</a> · <a href="/.well-known/api-catalog">API Catalog</a> · <a href="/sitemap.xml">Sitemap</a> · <a href="/robots.txt">Crawler rules</a></p>
<p><a href="https://github.com/dan-beranek/dio-odi-mcp">Source repository</a> · <a href="/healthz">Health status</a> · <a href="https://vocab.danielberanek.cz/">DIO/ODI Reference Model</a></p>
<p>Software implementation: MIT · Embedded DIO/ODI reference content: CC BY 4.0</p>
</footer>
</body>
</html>`;

const handler = createMcpHandler(createServer, {
  route: "/mcp",
  legacy: "stateless",
  allowedHostnames: ["mcp.danielberanek.cz", "localhost", "127.0.0.1"],
  allowedOriginHostnames: [
    "mcp.danielberanek.cz",
    "chatgpt.com",
    "chat.openai.com",
    "claude.ai",
    "localhost",
    "127.0.0.1"
  ]
});

function allowedOrigins(env: Env): Set<string> {
  const raw = env.ALLOWED_ORIGINS ?? "https://mcp.danielberanek.cz,http://localhost:5173,http://127.0.0.1:5173";
  return new Set(raw.split(",").map((x) => x.trim()).filter(Boolean));
}

function corsHeaders(origin: string | null, allowed: boolean): Headers {
  const headers = new Headers();
  if (origin && allowed) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Vary", "Origin");
    headers.set("Access-Control-Allow-Credentials", "false");
  }
  headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  headers.set("Access-Control-Allow-Headers", "Content-Type, Accept, Mcp-Protocol-Version, Mcp-Method, Mcp-Name");
  headers.set("Access-Control-Expose-Headers", "Mcp-Protocol-Version");
  headers.set("Cache-Control", "no-store");
  return headers;
}

function jsonResponse(data: unknown, status = 200, headers?: HeadersInit): Response {
  const out = new Headers(headers);
  out.set("Content-Type", "application/json; charset=utf-8");
  return new Response(JSON.stringify(data), { status, headers: out });
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/" && (request.method === "GET" || request.method === "HEAD")) {
      return new Response(request.method === "HEAD" ? null : renderHomePage(), {
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "public, max-age=300",
          Link: '<https://mcp.danielberanek.cz/.well-known/api-catalog>; rel="api-catalog"'
        }
      });
    }

    if (url.pathname === "/healthz" && (request.method === "GET" || request.method === "HEAD")) {
      const health = { status: "ok", service: "dio-odi-mcp", version: SERVICE_VERSION, mode: "read-only", referenceModel: REFERENCE_STATUS.referenceModel.archivedVersion, vocabulary: REFERENCE_STATUS.referenceVocabulary.version, mapping: REFERENCE_STATUS.applicationMappings.agenticEr.version };
      return request.method === "HEAD" ? new Response(null, { status: 200, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } }) : jsonResponse(health);
    }

    if (url.pathname === "/mcp/server-card") {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return new Response(JSON.stringify({ error: "method_not_allowed", detail: "Use GET or HEAD to retrieve the MCP Server Card." }), {
          status: 405,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            Allow: "GET, HEAD",
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff"
          }
        });
      }

      const card = {
        "$schema": "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json",
        name: "cz.danielberanek/dio-odi-mcp",
        title: "DIO/ODI MCP Reference Service",
        description: "Read-only DIO/ODI MCP reference service for canonical vocabulary and Agentic ER mappings.",
        version: SERVICE_VERSION,
        websiteUrl: "https://mcp.danielberanek.cz/",
        repository: {
          source: "github",
          url: "https://github.com/dan-beranek/dio-odi-mcp"
        },
        remotes: [
          {
            type: "streamable-http",
            url: "https://mcp.danielberanek.cz/mcp",
            supportedProtocolVersions: ["2026-07-28", "2025-11-25"]
          }
        ]
      };

      return new Response(request.method === "HEAD" ? null : JSON.stringify(card, null, 2) + "\n", {
        headers: {
          "Content-Type": "application/mcp-server-card+json; charset=utf-8",
          "Cache-Control": "public, max-age=3600",
          "X-Content-Type-Options": "nosniff"
        }
      });
    }

    if (url.pathname === "/resolved-page-metadata.json") {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return jsonResponse({ error: "method_not_allowed", detail: "Use GET or HEAD for the resolved homepage metadata manifest." }, 405, {
          Allow: "GET, HEAD",
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
          "X-Robots-Tag": "noindex"
        });
      }
      return new Response(request.method === "HEAD" ? null : JSON.stringify(PAGE_METADATA, null, 2) + "\n", {
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "public, max-age=3600",
          "X-Content-Type-Options": "nosniff",
          "X-Robots-Tag": "noindex"
        }
      });
    }

    const binaryDocument = BINARY_DOCUMENTS[url.pathname];
    if (binaryDocument) {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return jsonResponse({ error: "method_not_allowed", detail: "Use GET or HEAD to retrieve this favicon." }, 405, {
          Allow: "GET, HEAD",
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
          "X-Robots-Tag": "noindex"
        });
      }
      const binary = atob(binaryDocument.contentBase64);
      const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
      return new Response(request.method === "HEAD" ? null : bytes, {
        headers: {
          "Content-Type": binaryDocument.contentType,
          "Cache-Control": "public, max-age=86400",
          "X-Content-Type-Options": "nosniff",
          "X-Robots-Tag": "noindex"
        }
      });
    }

    const machineDocument = MACHINE_DOCUMENTS[url.pathname];
    if (machineDocument) {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return jsonResponse({ error: "method_not_allowed", detail: "Use GET or HEAD for this static discovery document." }, 405, {
          Allow: "GET, HEAD",
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
          ...(machineDocument.headers ?? {})
        });
      }
      return new Response(request.method === "HEAD" ? null : machineDocument.content, {
        headers: {
          "Content-Type": machineDocument.contentType,
          "Cache-Control": "public, max-age=3600",
          "X-Content-Type-Options": "nosniff",
          ...(machineDocument.headers ?? {})
        }
      });
    }

    if (url.pathname !== "/mcp") return jsonResponse({ error: "not_found" }, 404);

    const origin = request.headers.get("Origin");
    const allowed = !origin || allowedOrigins(env).has(origin);
    const headers = corsHeaders(origin, allowed);
    if (!allowed) return jsonResponse({ error: "origin_not_allowed" }, 403, headers);

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (request.method !== "POST") {
      headers.set("Allow", "POST, OPTIONS");
      return jsonResponse({ error: "method_not_allowed", detail: "Use an MCP client with Streamable HTTP POST on /mcp." }, 405, headers);
    }

    const contentLength = Number(request.headers.get("Content-Length") ?? "0");
    if (Number.isFinite(contentLength) && contentLength > 65536) return jsonResponse({ error: "request_too_large", maxBytes: 65536 }, 413, headers);

    if (env.MCP_RATE_LIMITER) {
      const ip = request.headers.get("CF-Connecting-IP") ?? "anonymous";
      const { success } = await env.MCP_RATE_LIMITER.limit({ key: `mcp-public:${ip}` });
      if (!success) return jsonResponse({ error: "rate_limited", retryable: true }, 429, headers);
    }

    let boundedRequest: Request;
    try {
      const limited = await limitRequestBody(request, 65536);
      if (!limited) return jsonResponse({ error: "request_too_large", maxBytes: 65536 }, 413, headers);
      boundedRequest = limited;
    } catch {
      return jsonResponse({ error: "invalid_request_body" }, 400, headers);
    }

    const response = await handler(boundedRequest, env, ctx);
    const mergedHeaders = new Headers(response.headers);
    for (const [key, value] of headers.entries()) mergedHeaders.set(key, value);
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers: mergedHeaders });
  }
};
