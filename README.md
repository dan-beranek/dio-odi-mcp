# DIO/ODI MCP

[![MCP Badge](https://lobehub.com/badge/mcp/dan-beranek-dio-odi-mcp)](https://lobehub.com/mcp/dan-beranek-dio-odi-mcp)
[![DIO/ODI MCP MCP server – quality and maintenance score on Glama](https://glama.ai/mcp/servers/dan-beranek/dio-odi-mcp/badges/card.svg)](https://glama.ai/mcp/servers/dan-beranek/dio-odi-mcp)
[![mcptry](https://mcptry.com/badge/io.github.dan-beranek/dio-odi-mcp)](https://mcptry.com/servers/io.github.dan-beranek/dio-odi-mcp)
[![DIO/ODI MCP connector on Glama](https://glama.ai/mcp/connectors/io.github.dan-beranek/dio-odi-mcp/badges/score.svg)](https://glama.ai/mcp/connectors/io.github.dan-beranek/dio-odi-mcp)
[![Add to Kiro](https://kiro.dev/images/add-to-kiro.svg)](https://kiro.dev/launch/mcp/add?name=DIO%2FODI%20MCP&config=%7B%22url%22%3A%22https%3A%2F%2Fmcp.danielberanek.cz%2Fmcp%22%2C%22disabled%22%3Afalse%2C%22autoApprove%22%3A%5B%5D%7D)

A public, read-only Model Context Protocol server for the DIO/ODI Reference Model, derived Agentic Entity Resolution mappings, and live discovery of its publication graph in ORKG.

**Primary use case:** an Agentic ER application asks for a mutation-specific DIO/ODI diagnostic profile, retrieves the relevant illustrative constraint mappings, and uses them as inputs to its own domain policy and local Supervisor implementation.

- MCP endpoint: `https://mcp.danielberanek.cz/mcp`
- RFC 9727 API Catalog: `https://mcp.danielberanek.cz/.well-known/api-catalog`
- Machine-readable MCP contract: `https://mcp.danielberanek.cz/schemas/mcp-contract-v0.1.2.json` (interface-contract snapshot v0.1.2; independent of the software release; MCP-specific, not OpenAPI)
- Human-readable service root: `https://mcp.danielberanek.cz/`
- Health: `https://mcp.danielberanek.cz/healthz`
- LLM-readable overview: `https://mcp.danielberanek.cz/llms.txt`
- Sitemap: `https://mcp.danielberanek.cz/sitemap.xml`
- Crawler rules: `https://mcp.danielberanek.cz/robots.txt`
- Resolved homepage keyword metadata: `https://mcp.danielberanek.cz/resolved-page-metadata.json` (canonical profile `dio-odi-mcp-home`)
- Canonical Reference Model: <https://vocab.danielberanek.cz/>
- Source paper: <https://arxiv.org/abs/2610.37407v2>
- Agentic ER architecture mapping: <https://vocab.danielberanek.cz/mappings/agentic-er-architecture/>

## Related published planning product

[Agentic Entity Resolution Guardrail Planner](https://apps.danielberanek.cz/agentic-entity-resolution-guardrail-planner/) is a separate design-time Agent Skill for preparing reviewable engineering plans for identity-changing operations ([Agensi distribution](https://www.agensi.io/r/DANIELBERANEK?to=/skills/agentic-entity-resolution-guardrail-planner)). In reference-backed mode, the product can use this public read-only MCP as an optional source of canonical concepts and mutation-specific guardrail profiles. The Skill does not execute mutations or authorize production writes, and this MCP does not receive customer records or perform application-side authorization.

## Service, privacy and support

- Privacy Policy: https://mcp.danielberanek.cz/privacy/
- Support: [dan@danielberanek.cz](mailto:dan@danielberanek.cz)

## What it does

The main tool, `get_mutation_guardrail_profile`, returns a bounded profile for an action class (`READ`, `STAGE_LOCAL`, `REVERSIBLE_WRITE`, `IRREVERSIBLE_WRITE`) and mutation type (`MERGE`, `SPLIT`, `UNMERGE`, `OTHER`). A typical call for a protected corporate-entity merge supplies the action/mutation class, entity class, observation domain, temporal scope, and current domain-policy version. It returns:

- the four non-exclusive diagnostic domains and selected failure modes;
- the paper's domain-level diagnostic-to-constraint examples, explicitly marked `illustrative`;
- evidence admission and claim-specific promotion requirements;
- Phase 1 and Phase 2 interface checks for protected identity-changing mutations;
- caller context fields that were not supplied (without assuming every field is mandatory for every operation) and source/version provenance.

`Entity Omission` remains part of the full eight-mode taxonomy, but is not included by default in a mutation-boundary profile: its defining condition concerns a reconstruction-stage omission despite sufficient available representational grounds, not simply a missing retrieval result.

The MVP also exposes tools for canonical concept search and lookup, direct SKOS relations, application mapping sections, the evidence-promotion contract, the commit-boundary contract, Policy-as-Code integration requirements, and reference status. Read-only resources and one integration-planning prompt are also registered. The machine-readable contract is in [`schemas/mcp-contract.json`](schemas/mcp-contract.json).

## What it deliberately does not do

This is not an MVDIO Supervisor and not an authorization service.

- It does not read an application's graph, evidence stores, policies, promotion records, or snapshots.
- It does not implement `μΩ`, generate executable domain policies, or derive a production `q_m` from a live mutation.
- It does not run `CheckAdmissionConflict`, `CheckClaimConflict`, or `EvaluateGraphConstraints` over application state.
- It does not issue `α_m`, perform Phase 1/Phase 2 authorization, commit or revert writes, or return a `PASS` / `BREACH` / `UNKNOWN_EVIDENCE` decision.
- It does not claim that dependency-aware evidence lineage or control of the full hypothesis-conditioned Plan–Act–Observe–Update loop is implemented. That remains future research in the paper.

The Reference Vocabulary provides canonical concepts. The Agentic ER and Policy-as-Code mappings are derived, non-normative application layers. Their example bindings are not universal domain policies.

## Web discovery

The service root is a single human-readable landing page. Its crawler and machine-discovery documents are served directly by the Worker:

- `/robots.txt` allows public documentation crawling, excludes the protocol and health endpoints, and points to the sitemap.
- `/sitemap.xml` lists the canonical homepage only, with `lastmod` derived from the latest Git change to its page sources; protocol and health endpoints are not indexable website pages.
- `/llms.txt` provides a concise service overview, endpoint guidance, tool/resource inventory, version context, and architectural boundaries.
- `/.well-known/api-catalog` serves an RFC 9727 Linkset catalog for the MCP endpoint, linking the machine-readable MCP contract, service documentation, Server Card, and health endpoint. The Linkset uses `application/linkset+json` with the RFC 9727 profile.
- `/schemas/mcp-contract-v0.1.2.json` serves the version-controlled MCP interface-contract snapshot (v0.1.2, independently versioned from the software release); it describes MCP tools, resources, prompts, and protocol boundaries and is not an OpenAPI document.
- `/mcp/server-card` serves a static Server Card describing the Streamable HTTP endpoint. It follows the experimental MCP Server Card profile (SEP-2127), which is not yet an accepted or official MCP extension.
- The service homepage advertises two separate domain-level discovery manifests hosted by the canonical Reference Model:
  - ARD v0.91: https://vocab.danielberanek.cz/.well-known/ard.json
  - Common AI Catalog v0.9: https://vocab.danielberanek.cz/.well-known/ai-catalog.json

ARD v0.91 is a proposal and Common AI Catalog v0.9 is a release candidate for v1.0. The manifests are separate representations, not aliases. The Server Card is protocol-specific connection metadata; it does not enumerate the live MCP tools, resources, or prompts, which remain discoverable through MCP at runtime. The card is advisory and does not establish trust, grant authorization, or change the service's read-only boundary.

The resolved metadata manifest describes the single human-readable homepage and is linked from its HTML head. It does not describe the MCP protocol or health endpoints as webpages. The full technical definitions remain in the API contract, machine-readable contract, and examples linked above. There is intentionally no separate `llms-full.txt`.

## Architecture

```text
MCP client / Agentic ER application
        |
        | Streamable HTTP (POST /mcp)
        v
Cloudflare Worker: dio-odi-mcp
        |
        +-- versioned, bundled Reference Vocabulary snapshot (40 concepts)
        +-- Reconstruction Failure taxonomy (4 domains / 8 modes)
        +-- curated Agentic ER mapping extracts
        +-- evidence-promotion and commit-boundary contracts
        +-- Policy-as-Code integration mapping

Application-owned systems remain outside this Worker:
  graph state | evidence stores | domain policy | promotion validator
  MVDIO Supervisor | version/snapshot checks | atomic persistence
```

The Worker is stateless and read-only. It uses Cloudflare's `createMcpHandler` with the MCP TypeScript SDK v2 and serves both modern MCP `2026-07-28` and legacy-era Streamable HTTP requests (through `2025-11-25`) in stateless compatibility mode (`legacy: "stateless"`). The legacy lane supports ordinary tools, resources, and prompts; it does not provide protocol sessions, standalone SSE, session recovery, or server-initiated sampling/elicitation. There are no Durable Objects, database, KV namespace, external LLM API, or runtime dependency on the Reference Model site. The bundled snapshot keeps each request bounded and avoids a network subrequest for each tool call.

## Tool inventory

| Tool | Purpose |
|---|---|
| `get_mutation_guardrail_profile` | Main Agentic ER integration use case |
| `get_reconstruction_failure_profile` | Four domains, eight modes, diagnostic distinctions |
| `get_evidence_promotion_contract` | Quarantine, `UNVERIFIED`, `P_auth`, roles and promotion rules |
| `get_commit_boundary_contract` | Action classes, Phase 1, Phase 2, invariant and assumptions |
| `search_concepts` | Search the bundled canonical vocabulary snapshot |
| `get_concept` | Read one concept by URI, ID, preferred label or alternate label |
| `get_relations` | Read direct broader/narrower/related vocabulary links |
| `get_application_mapping` | Read a bounded Agentic ER mapping section or Policy-as-Code mapping |
| `get_policy_as_code_mapping` | Read 11 OPA/Rego and Cedar integration obligations |
| `get_reference_status` | Read current reference, mapping and live SCF version metadata |
| `search_orkg_records` | Find public ORKG resource records by label substring |
| `get_orkg_record_graph` | Read one-hop incoming/outgoing ORKG statements with pagination |

Registered resources:

- `dio-odi://reference/status`
- `dio-odi://reference/vocabulary`
- `dio-odi://diagnostics/reconstruction-failure-taxonomy`
- `dio-odi://contracts/evidence-promotion`
- `dio-odi://contracts/commit-boundary`
- `dio-odi://mappings/agentic-er`
- `dio-odi://mappings/policy-as-code`

Registered prompt: `plan_mutation_guardrail_integration`.

## Local development

Requires Node.js 22 or newer.

```bash
npm install
npm run test
npm run typecheck
npm run dev
```

The local MCP endpoint is normally `http://localhost:8787/mcp`. The handler accepts native clients with no `Origin` header and checks browser `Origin` and request `Host` values against explicit allowlists. To add another browser-based client, update both `ALLOWED_ORIGINS` in `wrangler.jsonc` and `allowedOriginHostnames` in `src/index.ts`. Test it with:

The MCP Inspector 2.14.0 was tested against the pinned MCP revision `2026-07-28` but could not negotiate that revision. Do not use that Inspector version as a compatibility or release gate. The official MCP TypeScript SDK compatibility check is available as `node tests/sdk-client.mjs` after installing the test client dependency; it pins the modern protocol revision and verifies tools, resources, and the integration prompt. The remote smoke suites `npm run test:remote` and `npm run test:remote:legacy` exercise the modern and legacy stateless paths against the deployed endpoint.

## Deployment

The Worker has `workers_dev: false`; it is exposed through the production Cloudflare Custom Domain `mcp.danielberanek.cz`. The MCP handler validates `Host` and `Origin`; the configured browser-origin host allowlist is intentionally narrow and native clients without an `Origin` header remain supported.

### First deployment from a local terminal

```bash
npm install
npm run check
npx wrangler login
npx wrangler deploy
```

Cloudflare Custom Domains create the DNS record and certificate for the Worker when a hostname is attached. Before deploying the production hostname, verify that the active Cloudflare zone is `danielberanek.cz` and that `mcp.danielberanek.cz` does not already have a conflicting CNAME record. Cloudflare's Custom Domain workflow cannot attach a Worker over an existing CNAME on that hostname.

### GitHub Actions deployment

The workflow `.github/workflows/deploy.yml` deploys automatically on pushes to `main` that change Worker source, generated page metadata, its registry snapshot/generator, configuration, smoke tests, or the workflow itself. It can also be triggered manually through `workflow_dispatch`. Add these GitHub repository secrets:

- `CLOUDFLARE_API_TOKEN`
- `CLOUDFLARE_ACCOUNT_ID`

Use a narrowly scoped API token with Workers Scripts edit access and the permissions required to attach the Custom Domain/DNS record in the `danielberanek.cz` zone. Do not put tokens in the repository, `wrangler.jsonc`, or public issues.

### Rate limiting

The Worker defines an approximate Cloudflare Rate Limiting binding of 600 requests per minute per client IP, evaluated per Cloudflare location. This is an abuse guard, not a strict global quota or user identity system. Shared networks may share one IP key. The `namespace_id` in `wrangler.jsonc` must be unique within the Cloudflare account; change it if that number is already used by another rate-limit binding.

The initial free Workers plan has finite account-level request and CPU allowances. Check the current Cloudflare plan and account usage before treating the endpoint as unlimited public infrastructure.

## Testing

Run the local deterministic unit and contract checks:

```bash
npm ci --no-audit --no-fund
npm run check
```

Run the public production smoke suite against the deployed service:

```bash
npm run test:remote
```

The modern remote suite uses Node.js built-in `fetch` and the MCP `2026-07-28` Streamable HTTP request contract. It checks the service root and health endpoint, server discovery, all twelve tools, all seven resources, the integration prompt, selected semantic invariants, HTTP method handling, CORS behavior, and protocol-header validation. It also checks live ORKG label lookup and one-hop graph retrieval. The companion legacy suite performs the `initialize` handshake at `2025-11-25`, confirms the absence of a session ID, and exercises all twelve tools, seven resources, and the integration prompt. Run both with `npm run test:remote:all`.

To target another deployment, set `MCP_BASE_URL` to its base URL before running the command. The suite is deliberately sequential and low-volume; it is not a load test and does not deliberately exhaust the configured rate limiter. A manual GitHub Actions workflow, **Production MCP Smoke Tests**, runs both the local checks and this public-endpoint suite and uploads the JSON report.

The remote suite requires Node.js 22 or later and no additional package dependencies. It is safe to run from a normal desktop connection; network latency is measured separately from local test execution time.

## Client configuration examples

Modern remote MCP clients use the URL directly:

```json
{
  "mcpServers": {
    "dio-odi": {
      "url": "https://mcp.danielberanek.cz/mcp"
    }
  }
}
```

Some clients still require a local proxy or a different remote transport configuration. Use the configuration format documented by that client; the Worker exposes Streamable HTTP and does not provide stdio.

## Snapshot and provenance policy

The bundled snapshot in `src/catalog.mjs` identifies:

- Reference Model archive v0.9.0, DOI `10.5281/zenodo.24085589`;
- Reference Vocabulary v0.2.2;
- Agentic ER mapping v0.3.1 (120 local architecture concepts and 206 qualified relation assertions);
- live SCF v0.1.19 / schema v0.2.1 / 67 events through 2026-12-10;
- Policy-as-Code mapping last modified 2026-11-09.

The Reference Model archive and live SCF are intentionally distinct: the live feed was maintained after the v0.9.0 archive. A later vocabulary or mapping update must change the bundled snapshot and its tests through a reviewed pull request. Do not silently overwrite archival version metadata with live values.

The concept index bundles 40 canonical concepts. The Agentic ER architecture extract contains the bounded sections and five constraint examples used by the primary tool; it is not a replacement for the full 120-concept / 206-assertion machine-readable mapping. The exact full mapping remains available from the source links returned by the service.

## Citation and archival metadata

The software is versioned independently from the DIO/ODI Reference Model. `v0.1.0` was the initial public software release, and `v0.1.1` was a metadata-only archival follow-up. The current source version is **v0.1.6**, adding read-only ORKG discovery and graph traversal. It was archived on Zenodo on 10 December 2026 under version DOI [10.5281/zenodo.25073686](https://doi.org/10.5281/zenodo.25073686). The previous archived release is **v0.1.5** (published 6 December 2026).

The v0.1.6 version-specific Zenodo record is [10.5281/zenodo.25073686](https://doi.org/10.5281/zenodo.25073686). The previous archived records are v0.1.5 ([10.5281/zenodo.24883911](https://doi.org/10.5281/zenodo.24883911)) and v0.1.1 ([10.5281/zenodo.24123229](https://doi.org/10.5281/zenodo.24123229)). The Concept DOI [10.5281/zenodo.24123228](https://doi.org/10.5281/zenodo.24123228) identifies the software across versions.

Use the version DOI when citing a specific archived release. Use the Concept DOI when citing the software independently of a specific release. The repository-level `.zenodo.json` is the authoritative metadata projection for future GitHub → Zenodo releases; `CITATION.cff` provides GitHub-native citation metadata. The root `codemeta.json` supplies a CodeMeta 4.0 JSON-LD projection for software discovery and metadata exchange. All three are kept aligned with the package version and the canonical `mcp-server` keyword profile. Zenodo uses `.zenodo.json` for GitHub release archiving when both `.zenodo.json` and `CITATION.cff` are present. The top-level MIT license in the software metadata applies to the implementation; bundled DIO/ODI reference content retains its separate CC BY 4.0 license.

The machine-readable MCP contract is a separately versioned interface snapshot (`v0.1.1`); that contract version is independent of the software release version.
## Licensing

- Source code: MIT; see `LICENSE`.
- DIO/ODI concept definitions and derived reference content reproduced from the DIO/ODI corpus: CC BY 4.0, with attribution and source links; see `data/ATTRIBUTION.md`.
- Third-party dependencies retain their own licenses.

## Development phases

This repository implements Phase 1 (Free read-only MCP MVP). Agentic ER local integration examples and implementation kit belong to Phase 2. Dependency-aware evidence-flow control is not part of this implementation and must not be advertised as a delivered feature.
