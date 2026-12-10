# Changelog

## 0.1.6 — 2026-12-10

- Add bounded, read-only ORKG label search and one-hop incoming/outgoing graph traversal through `search_orkg_records` and `get_orkg_record_graph`; queries are live and do not write to or mirror ORKG.
- Synchronize the bundled live Semantic Change Feed status with the canonical feed (v0.1.19 / schema v0.2.1 / 67 events through 2026-12-10), preserving the immutable Reference Model v0.9.0 archive snapshot.
- Keep the MCP Server Card description within the schema's 100-character limit.
- Clarify software-version DOI provenance so the v0.1.5 DOI is not presented as the v0.1.6 archive identifier.
- Correct the canonical keyword label to "Semantic Connectome", retaining the existing 51-keyword sequence without adding a new keyword.

## 0.1.5 — 2026-12-06

- Add the MCP server homepage and scalable SVG symbol to the registry metadata.
- Document every MCP tool input argument and the integration prompt arguments for clearer agent-side tool selection.
- Synchronize the bundled live SCF status metadata with the published feed (v0.1.15 / schema v0.2.1 / 63 events through 2026-11-25), while preserving the immutable v0.9.0 archive snapshot metadata.
- Make remote smoke tests compare live-feed metadata with the current public SCF registry and check the historical archive snapshot separately.
- Synchronize Zenodo and CFF metadata to the complete, ordered 51-keyword MCP software profile; the published service version remains 0.1.5.

## 0.1.1 — 2026-11-11

- Metadata-only archival follow-up to the initial public v0.1.0 release; no functional changes to the MCP service.
- Zenodo version DOI: https://doi.org/10.5281/zenodo.24123229
- Zenodo Concept DOI (all versions): https://doi.org/10.5281/zenodo.24123228


## 0.1.0 — 2026-11-10

- Initial read-only MCP MVP scaffold for Cloudflare Workers.
- Main `get_mutation_guardrail_profile` tool for Agentic ER integration.
- Four diagnostic domains and eight Reconstruction Failure Modes.
- Evidence-promotion and two-phase commit-boundary contracts.
- Canonical concept search/lookup, relation lookup, mapping extracts, and reference status.
- Resources and `plan_mutation_guardrail_integration` prompt.
- Origin allow-list, bounded inputs, and approximate Cloudflare rate limiting.
- Explicit non-implementation boundary for the MVDIO Supervisor and future dependency-aware evidence flow.
