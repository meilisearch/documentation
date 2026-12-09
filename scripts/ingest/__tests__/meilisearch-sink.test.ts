import type { Meilisearch } from "meilisearch";
import { describe, expect, it, vi } from "vitest";
import { batchByPage, buildSettings, MeilisearchSink } from "../sinks/meilisearch.ts";
import type { Chunk } from "../types.ts";

function makeChunk(page: string, chunkIndex: number): Chunk {
  return {
    id: `${page.replaceAll("/", "__")}-${chunkIndex}`,
    page,
    page_hash: `hash-${page}`,
    anchor: null,
    title: page,
    description: "",
    tab: "Docs",
    group: "Group",
    hierarchy: [page],
    breadcrumb: page,
    content: `Content ${chunkIndex}`,
    content_type: "prose",
    chunk_index: chunkIndex,
  };
}

describe("buildSettings", () => {
  it("configures a Voyage REST embedder when an embedder is given", () => {
    const settings = buildSettings("docs", { name: "voyage", model: "voyage-3.5", apiKey: "secret", documentTemplateMaxBytes: 4000 });

    expect(settings).toEqual({
      filterableAttributes: ["page", "tab", "group", "content_type", "code_language"],
      searchableAttributes: ["title", "hierarchy", "description", "content", "code_text"],
      sortableAttributes: ["chunk_index"],
      embedders: {
        voyage: {
          source: "rest",
          apiKey: "secret",
          url: "https://api.voyageai.com/v1/embeddings",
          request: { model: "voyage-3.5", input: ["{{text}}", "{{..}}"] },
          response: { data: [{ embedding: "{{embedding}}" }, "{{..}}"] },
          documentTemplate: "{{doc.breadcrumb}}\n{{doc.content}}{% if doc.code_text %}\n{{doc.code_text}}{% endif %}",
          documentTemplateMaxBytes: 8000,
        },
      },
    });
  });

  it("keeps route identifiers and SDK method names exact by disabling typos on them", () => {
    const settings = buildSettings("routes");

    expect(settings.filterableAttributes).toEqual(["page", "lookup_keys", "sdk_methods"]);
    expect(settings.searchableAttributes).toEqual(["title", "content", "sdk_methods", "lookup_keys"]);
    expect(settings.sortableAttributes).toEqual(["chunk_index"]);
    expect(settings.typoTolerance).toEqual({ disableOnAttributes: ["lookup_keys", "sdk_methods"] });
  });

  it("ranks changelog releases by date and keeps version numbers exact", () => {
    const settings = buildSettings("changelog", {
      name: "voyage",
      model: "voyage-4",
      apiKey: "secret",
      documentTemplateMaxBytes: 4000,
    });

    expect(settings.searchableAttributes).toEqual(["version_label", "title", "hierarchy", "description", "content"]);
    expect(settings.filterableAttributes).toEqual(["page", "release_section", "content_type"]);
    expect(settings.sortableAttributes).toEqual(["released_on", "chunk_index"]);
    expect(settings.rankingRules).toEqual([
      "words",
      "typo",
      "proximity",
      "attributeRank",
      "sort",
      "wordPosition",
      "exactness",
      "released_on:desc",
    ]);
    expect(settings.typoTolerance).toEqual({ disableOnNumbers: true });
    expect(settings.embedders?.voyage).toMatchObject({
      documentTemplate: "{{doc.version_label}} — released {{doc.released_on}}. {{doc.breadcrumb}}\n{{doc.content}}",
      documentTemplateMaxBytes: 8000,
    });
  });
});

describe("batchByPage", () => {
  it("groups chunks by page and never splits a page across batches", () => {
    const chunks = [
      makeChunk("pages/a", 0),
      makeChunk("pages/a", 1),
      makeChunk("pages/b", 0),
      makeChunk("pages/b", 1),
      makeChunk("pages/b", 2),
      makeChunk("pages/c", 0),
    ];

    const grouped = batchByPage(chunks, 3);

    expect(grouped.map((batch) => batch.map((c) => c.id))).toEqual([
      ["pages__a-0", "pages__a-1"],
      ["pages__b-0", "pages__b-1", "pages__b-2"],
      ["pages__c-0"],
    ]);
  });

  it("keeps a single page larger than batchSize in one batch without splitting", () => {
    const chunks = [
      makeChunk("pages/large", 0),
      makeChunk("pages/large", 1),
      makeChunk("pages/large", 2),
      makeChunk("pages/large", 3),
      makeChunk("pages/small", 0),
    ];

    const grouped = batchByPage(chunks, 2);

    expect(grouped.map((batch) => batch.map((c) => c.id))).toEqual([
      ["pages__large-0", "pages__large-1", "pages__large-2", "pages__large-3"],
      ["pages__small-0"],
    ]);
  });
});

describe("MeilisearchSink.apply", () => {
  it("commits page-aligned batches to addDocuments", async () => {
    const addDocuments = vi.fn(async (_docs: Chunk[]) => ({ taskUid: 1 }));
    const deleteDocuments = vi.fn(async () => ({ taskUid: 0 }));
    const waitForTasks = vi.fn(async (tasks: { taskUid: number }[]) =>
      tasks.map((task) => ({ uid: task.taskUid, status: "succeeded" })),
    );
    const client = {
      index: () => ({ addDocuments, deleteDocuments }),
      tasks: { waitForTasks },
    } as unknown as Meilisearch;

    const sink = new MeilisearchSink({ client, indexUid: "docs", batchSize: 3 });
    await sink.apply({
      deletePages: [],
      chunks: [
        makeChunk("pages/a", 0),
        makeChunk("pages/a", 1),
        makeChunk("pages/b", 0),
        makeChunk("pages/b", 1),
      ],
    });

    expect(addDocuments).toHaveBeenCalledTimes(2);
    expect(addDocuments.mock.calls[0][0].map((c) => c.id)).toEqual(["pages__a-0", "pages__a-1"]);
    expect(addDocuments.mock.calls[1][0].map((c) => c.id)).toEqual(["pages__b-0", "pages__b-1"]);
  });
});
