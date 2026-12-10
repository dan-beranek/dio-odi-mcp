import test from "node:test";
import assert from "node:assert/strict";
import { getOrkgRecordGraph, searchOrkgRecords } from "../src/orkg.mjs";

function resource(id, label, extra = {}) {
  return {
    id,
    label,
    classes: [],
    uri: null,
    created_at: "2026-12-10T00:00:00Z",
    visibility: "DEFAULT",
    verified: false,
    ...extra
  };
}

function statement(id, subjectId, subjectLabel, predicateId, predicateLabel, objectId, objectLabel) {
  return {
    id,
    subject: { id: subjectId, label: subjectLabel, _class: "resource", classes: [] },
    predicate: { id: predicateId, label: predicateLabel, _class: "predicate" },
    object: { id: objectId, label: objectLabel, _class: "resource", classes: [] },
    created_at: "2026-12-10T00:00:00Z"
  };
}

function page(content, number = 0, size = 50, totalElements = content.length) {
  return {
    content,
    page: {
      number,
      size,
      total_elements: totalElements,
      total_pages: Math.ceil(totalElements / size)
    }
  };
}

test("searchOrkgRecords uses the fixed ORKG label lookup and normalizes results", async () => {
  let requested;
  const fetchImpl = async (url, options) => {
    requested = { url: new URL(url), options };
    return new Response(JSON.stringify(page([
      resource("R2001013", "DIO/ODI Reference Model (concept DOI)", {
        uri: "https://doi.org/10.5281/zenodo.23272897"
      })
    ], 0, 5, 1)), { status: 200 });
  };

  const result = await searchOrkgRecords({ query: " DIO/ODI Reference Model ", limit: 5 }, fetchImpl);
  assert.equal(requested.url.origin, "https://orkg.org");
  assert.equal(requested.url.pathname, "/api/resources");
  assert.equal(requested.url.searchParams.get("q"), "DIO/ODI Reference Model");
  assert.equal(requested.url.searchParams.get("exact"), "false");
  assert.equal(requested.url.searchParams.get("page"), "0");
  assert.equal(requested.url.searchParams.get("size"), "5");
  assert.equal(requested.options.method, "GET");
  assert.equal(result.records[0].id, "R2001013");
  assert.equal(result.records[0].uri, "https://doi.org/10.5281/zenodo.23272897");
  assert.equal(result.page.totalElements, 1);
});

test("getOrkgRecordGraph reads resource metadata and both edge directions with bounded page parameters", async () => {
  const urls = [];
  const fetchImpl = async (url) => {
    const parsed = new URL(url);
    urls.push(parsed);
    if (parsed.pathname === "/api/resources/R2001013") {
      return new Response(JSON.stringify(resource("R2001013", "DIO/ODI Reference Model (concept DOI)", {
        uri: "https://doi.org/10.5281/zenodo.23272897"
      })), { status: 200 });
    }
    if (parsed.pathname === "/api/statements" && parsed.searchParams.has("subject_id")) {
      return new Response(JSON.stringify(page([
        statement("S6839320", "R2001013", "DIO/ODI Reference Model (concept DOI)", "P17", "has part", "R2001050", "DIO/ODI Reference Vocabulary (SKOS ConceptScheme)")
      ], 2, 20, 41)), { status: 200 });
    }
    if (parsed.pathname === "/api/statements" && parsed.searchParams.has("object_id")) {
      return new Response(JSON.stringify(page([
        statement("S6839319", "R2001008", "Constraining the Commit Boundary", "P121000", "cites", "R2001013", "DIO/ODI Reference Model (concept DOI)")
      ], 2, 20, 41)), { status: 200 });
    }
    throw new Error("Unexpected ORKG request: " + parsed.href);
  };

  const result = await getOrkgRecordGraph({
    resourceId: "R2001013",
    direction: "both",
    page: 2,
    size: 20
  }, fetchImpl);

  assert.equal(urls.length, 3);
  assert.ok(urls.every((url) => url.origin === "https://orkg.org"));
  assert.equal(result.resource.id, "R2001013");
  assert.equal(result.recordUrl, "https://orkg.org/resource/R2001013");
  assert.equal(result.traversalDepth, 1);
  assert.equal(result.outgoing.statements[0].object.id, "R2001050");
  assert.equal(result.incoming.statements[0].subject.id, "R2001008");
  assert.equal(result.outgoing.page.totalElements, 41);
  assert.equal(result.incoming.statements[0].predicate.label, "cites");
  assert.ok(urls.filter((url) => url.pathname === "/api/statements").every((url) => url.searchParams.get("page") === "2"));
  assert.ok(urls.filter((url) => url.pathname === "/api/statements").every((url) => url.searchParams.get("size") === "20"));
});

test("getOrkgRecordGraph can request one direction without fetching the other", async () => {
  const paths = [];
  const fetchImpl = async (url) => {
    const parsed = new URL(url);
    paths.push(parsed.pathname + parsed.search);
    if (parsed.pathname === "/api/resources/R2001055") {
      return new Response(JSON.stringify(resource("R2001055", "DIO/ODI Reference Model v0.9.0")), { status: 200 });
    }
    if (parsed.pathname === "/api/statements") {
      assert.equal(parsed.searchParams.get("subject_id"), "R2001055");
      return new Response(JSON.stringify(page([])), { status: 200 });
    }
    throw new Error("Unexpected request");
  };

  const result = await getOrkgRecordGraph({ resourceId: "R2001055", direction: "outgoing" }, fetchImpl);
  assert.equal(paths.length, 2);
  assert.ok(result.outgoing);
  assert.equal(result.incoming, undefined);
});

test("ORKG client rejects unbounded or caller-controlled identifiers and queries", async () => {
  const noFetch = async () => {
    throw new Error("fetch must not be called for invalid input");
  };
  await assert.rejects(() => searchOrkgRecords({ query: "   " }, noFetch), /query must be a non-empty string/);
  await assert.rejects(() => searchOrkgRecords({ query: "valid", limit: 11 }, noFetch), /limit must be an integer from 1 to 10/);
  await assert.rejects(() => getOrkgRecordGraph({ resourceId: "https://attacker.example/" }, noFetch), /ORKG resource identifier/);
  await assert.rejects(() => getOrkgRecordGraph({ resourceId: "R1", page: 21 }, noFetch), /page must be an integer from 0 to 20/);
  await assert.rejects(() => getOrkgRecordGraph({ resourceId: "R1", size: 101 }, noFetch), /size must be an integer from 1 to 100/);
});

test("ORKG client surfaces bounded upstream HTTP errors", async () => {
  const fetchImpl = async () => new Response("not found", { status: 404 });
  await assert.rejects(() => getOrkgRecordGraph({ resourceId: "R9999999" }, fetchImpl), /ORKG API returned HTTP 404/);
});
