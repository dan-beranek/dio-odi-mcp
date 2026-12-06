const ROBOTS_TXT = "User-agent: *\nAllow: /\nDisallow: /mcp\nAllow: /mcp/server-card\nDisallow: /healthz\n\nSitemap: https://mcp.danielberanek.cz/sitemap.xml\nAgentmap: https://vocab.danielberanek.cz/.well-known/ard.json\n";

const API_CATALOG = JSON.stringify({
  linkset: [
    {
      anchor: "https://mcp.danielberanek.cz/mcp",
      "service-desc": [
        {
          href: "https://mcp.danielberanek.cz/schemas/mcp-contract-v0.1.1.json",
          type: "application/json",
          title: "Machine-readable MCP interface contract (MCP-specific; not OpenAPI)"
        }
      ],
      "service-doc": [
        {
          href: "https://mcp.danielberanek.cz/#tools",
          type: "text/html",
          title: "DIO/ODI MCP service and tool documentation"
        }
      ],
      "service-meta": [
        {
          href: "https://mcp.danielberanek.cz/mcp/server-card",
          type: "application/mcp-server-card+json",
          title: "MCP Server Card"
        }
      ],
      status: [
        {
          href: "https://mcp.danielberanek.cz/healthz",
          type: "application/json",
          title: "Service health status"
        }
      ]
    }
  ]
}, null, 2) + "\n";

const SITEMAP_XML = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">\n  <url>\n    <loc>https://mcp.danielberanek.cz/</loc>\n    <lastmod>{{LASTMOD}}</lastmod>\n  </url>\n</urlset>\n";

const LLMS_TXT = "# DIO/ODI MCP\n\n> Public, stateless, read-only Model Context Protocol service exposing a bounded DIO/ODI Reference Model snapshot and selected derived Agentic Entity Resolution and Policy-as-Code integration mappings.\n\n## Service\n\n- Homepage: https://mcp.danielberanek.cz/\n- Privacy Policy: https://mcp.danielberanek.cz/privacy/\n- MCP endpoint: https://mcp.danielberanek.cz/mcp\n- Health: https://mcp.danielberanek.cz/healthz\n- Source repository: https://github.com/dan-beranek/dio-odi-mcp\n- README: https://github.com/dan-beranek/dio-odi-mcp/blob/main/README.md\n- API contract: https://github.com/dan-beranek/dio-odi-mcp/blob/main/docs/API-CONTRACT.md\n- Machine-readable MCP contract: https://mcp.danielberanek.cz/schemas/mcp-contract-v0.1.1.json (MCP-specific; not OpenAPI)\n- Agentic ER merge-flow example: https://github.com/dan-beranek/dio-odi-mcp/blob/main/examples/agentic-er-merge-flow.md\n\nThe service uses MCP Streamable HTTP at `/mcp`. It accepts modern MCP revision `2026-07-28` and 2025-era legacy Streamable HTTP requests through `2025-11-25` in stateless compatibility mode. Legacy compatibility covers ordinary tools, resources, and prompts but does not provide protocol sessions, standalone SSE, session recovery, or server-initiated sampling/elicitation. MCP requests use HTTP POST. Opening `/mcp` in a browser is not a supported way to inspect the protocol endpoint; GET returns HTTP 405.\n\n## Purpose and capabilities\n\nThe MCP service distributes versioned reference material for integrating applications. Its primary use case is an Agentic ER application retrieving a mutation-specific diagnostic profile for MERGE, SPLIT, or UNMERGE and using that material as one input to its own domain policy and local Supervisor.\n\nA related design-time application is the [Agentic Entity Resolution Guardrail Planner](https://apps.danielberanek.cz/agentic-entity-resolution-guardrail-planner/). Its optional reference-backed mode can use this MCP as a read-only source of canonical concepts and mutation-specific profiles. The Planner prepares reviewable engineering plans; it does not execute customer mutations or authorize production writes.\n\nIt exposes ten read-only tools:\n\n- `get_mutation_guardrail_profile`\n- `get_reconstruction_failure_profile`\n- `get_evidence_promotion_contract`\n- `get_commit_boundary_contract`\n- `search_concepts`\n- `get_concept`\n- `get_relations`\n- `get_application_mapping`\n- `get_policy_as_code_mapping`\n- `get_reference_status`\n\nIt also exposes seven read-only resources:\n\n- `dio-odi://reference/status`\n- `dio-odi://reference/vocabulary`\n- `dio-odi://diagnostics/reconstruction-failure-taxonomy`\n- `dio-odi://contracts/evidence-promotion`\n- `dio-odi://contracts/commit-boundary`\n- `dio-odi://mappings/agentic-er`\n- `dio-odi://mappings/policy-as-code`\n\nOne integration-planning prompt is available: `plan_mutation_guardrail_integration`.\n\n## Architectural boundaries\n\nDIO/ODI MCP is a reference and integration-data interface. It is not an MVDIO Supervisor and is not an authorization service.\n\n- It does not read an integrating application's graph, evidence stores, domain policy, promotion records, or snapshots.\n- It does not verify evidence or perform claim-specific evidence promotion.\n- It does not run application-side graph constraints or authorize Phase 1 / Phase 2 mutations.\n- It does not issue authorization tokens or return `PASS`, `BREACH`, or `UNKNOWN_EVIDENCE` verdicts.\n- It does not commit or revert writes in an integrating application.\n- Illustrative diagnostic-to-constraint mappings are examples, not universal or executable domain policies.\n\nThe integrating application remains responsible for its domain policy, evidence validation and promotion, local Supervisor, version/snapshot validation, and protected persistence.\n\n## Reference data and versions\n\nThe current published software release is v0.1.5 (6 December 2026), archived on Zenodo under https://doi.org/10.5281/zenodo.24883911. Use the Concept DOI https://doi.org/10.5281/zenodo.24123228 when citing the software independently of a specific version. The previous archived v0.1.1 release remains available under https://doi.org/10.5281/zenodo.24123229.\n\nThe bundled reference metadata identifies:\n\n- DIO/ODI Reference Model archive: v0.9.0 — https://doi.org/10.5281/zenodo.24085589\n- Reference Vocabulary: v0.2.2 — https://vocab.danielberanek.cz/dio-odi/\n- Agentic ER architecture mapping: v0.3.1 — https://vocab.danielberanek.cz/mappings/agentic-er-architecture/\n- Policy-as-Code mapping: derived and non-normative — https://vocab.danielberanek.cz/mappings/commit-boundary-policy/\n- Live Semantic Change Feed metadata: v0.1.15, schema v0.2.1, 63 events through 2026-11-25.\n- Archived Reference Model v0.9.0 feed snapshot: v0.1.1, schema v0.2.0, 45 events through 2026-11-09.\n\nThe live Semantic Change Feed is published separately at https://vocab.danielberanek.cz/semantic-change-feed/events.json. The MCP bundle contains its version/status metadata; it does not expose the complete feed as an MCP resource. The immutable Reference Model archive and the later live feed are distinct states. Live-feed updates do not modify the historical archive.\n\nThe canonical Reference Vocabulary and derived application mappings are separate layers. Derived mappings do not redefine canonical concepts.\n\n## Discovery documents\n\n- Crawler rules: https://mcp.danielberanek.cz/robots.txt\n- Sitemap: https://mcp.danielberanek.cz/sitemap.xml\n- This LLM-oriented overview: https://mcp.danielberanek.cz/llms.txt\n- Resolved homepage keyword metadata: https://mcp.danielberanek.cz/resolved-page-metadata.json\n- ARD v0.91 manifest: https://vocab.danielberanek.cz/.well-known/ard.json\n- AI Catalog v0.9 manifest: https://vocab.danielberanek.cz/.well-known/ai-catalog.json\n- Experimental MCP Server Card: https://mcp.danielberanek.cz/mcp/server-card\n- RFC 9727 API Catalog: https://mcp.danielberanek.cz/.well-known/api-catalog\n- Machine-readable MCP interface contract: https://mcp.danielberanek.cz/schemas/mcp-contract-v0.1.1.json (MCP-specific; not OpenAPI)\n\nThe API Catalog describes the MCP endpoint and links its machine-readable interface contract, human-readable documentation, Server Card, and health resource. The resolved keyword manifest describes the human-facing homepage only; `/mcp` and `/healthz` remain separate non-page service endpoints.\n\n## Licensing\n\nThe software implementation is MIT-licensed. Embedded and adapted DIO/ODI reference content remains subject to CC BY 4.0. Attribution: https://github.com/dan-beranek/dio-odi-mcp/blob/main/data/ATTRIBUTION.md\n";

export { API_CATALOG, LLMS_TXT, ROBOTS_TXT, SITEMAP_XML };
