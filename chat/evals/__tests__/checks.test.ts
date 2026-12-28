import { describe, expect, it } from "vitest";
import { collectUrls, contentViolations, docsLinks, hasAnyPage, sampleLanguageViolations, unbackedLinks } from "../checks.ts";

describe("docsLinks", () => {
  it("collapses a markdown link and a bare docs URL to the same page key", () => {
    const answer = [
      "See [hybrid search](/docs/capabilities/hybrid_search/overview#configure).",
      "Also https://www.meilisearch.com/docs/capabilities/hybrid_search/overview;",
      "and [getting started](getting_started/overview).",
    ].join(" ");

    expect(docsLinks(answer)).toEqual([
      "capabilities/hybrid_search/overview",
      "getting_started/overview",
    ]);
  });

  it("ignores external URLs and asset links", () => {
    const answer = [
      "Read [filtering](/docs/capabilities/filtering), [GitHub](https://github.com/meilisearch/meilisearch),",
      "and [Wikipedia](https://en.wikipedia.org/wiki/Search).",
      "See https://example.com/docs/capabilities/filtering and https://www.meilisearch.com/pricing.",
      "Image: ![logo](/assets/logo.svg).",
      "Home: https://www.meilisearch.com/docs.",
    ].join(" ");

    expect(docsLinks(answer)).toEqual(["capabilities/filtering"]);
  });

  it("reads markdown links whose leading slash is backslash-escaped", () => {
    const answer = String.raw`Set [displayedAttributes](\/capabilities/full_text_search/how_to/configure_displayed_attributes).`;

    expect(docsLinks(answer)).toEqual(["capabilities/full_text_search/how_to/configure_displayed_attributes"]);
    expect(unbackedLinks(answer, ["/capabilities/full_text_search/how_to/configure_displayed_attributes"])).toEqual([]);
  });
});

describe("unbackedLinks", () => {
  it("flags a cited page that no tool URL covers", () => {
    const answer = [
      "Filtering is in [filtering](/docs/capabilities/filtering).",
      "Search is at https://www.meilisearch.com/docs/reference/search.",
      "See also [typo tolerance](capabilities/typo_tolerance).",
    ].join(" ");

    expect(
      unbackedLinks(answer, [
        "capabilities/filtering",
        "https://www.meilisearch.com/docs/reference/search#query",
      ]),
    ).toEqual(["capabilities/typo_tolerance"]);
  });
});

describe("collectUrls", () => {
  it("pulls url, page, and href from nested tool results and ignores other strings and a cycle", () => {
    const cycle: Record<string, unknown> = { href: "/docs/resources/faq" };
    cycle.self = cycle;

    const results = {
      query: "filter by facet",
      note: "https://www.meilisearch.com/docs/capabilities/filtering",
      url: "https://www.meilisearch.com/docs/capabilities/filtering",
      result: {
        page: "reference/search",
        hits: [
          { href: "https://www.meilisearch.com/docs/capabilities/filtering", text: "not a url field" },
          { page: "reference/search" },
          null,
          undefined,
          cycle,
        ],
      },
    };

    expect(collectUrls(results)).toEqual([
      "https://www.meilisearch.com/docs/capabilities/filtering",
      "reference/search",
      "/docs/resources/faq",
    ]);
  });
});

describe("hasAnyPage", () => {
  it("returns the earliest expected page and its rank", () => {
    expect(
      hasAnyPage(
        [
          "capabilities/missing",
          "https://meilisearch.com/docs/reference/search",
          "/docs/capabilities/filtering",
        ],
        [
          "/docs/capabilities/filtering",
          "https://www.meilisearch.com/docs/reference/search#query",
          "capabilities/filtering",
        ],
      ),
    ).toEqual({ hit: "reference/search", rank: 2 });
  });

  it("returns nulls when no expected page appears", () => {
    expect(hasAnyPage(["capabilities/filtering"], ["reference/search"])).toEqual({ hit: null, rank: null });
  });
});

describe("contentViolations", () => {
  it("reports missing and forbidden terms case-insensitively and literally", () => {
    expect(
      contentViolations("Meilisearch v1x10 supports hybrid search", {
        mustInclude: ["v1.10", "Hybrid"],
        mustNotInclude: ["v1.10", "HYBRID"],
      }),
    ).toEqual(["missing: v1.10", "forbidden: HYBRID"]);
  });

  it("returns no violations for empty rules", () => {
    expect(contentViolations("v1.10", {})).toEqual([]);
  });

  it("accepts an answer that uses any phrase from an include group", () => {
    expect(
      contentViolations("Changing stop words reindexes the documents", {
        mustInclude: [["re-index", "reindex", "reindexing"]],
      }),
    ).toEqual([]);
  });

  it("names every alternative when an include group is missing", () => {
    expect(
      contentViolations("Changing stop words rebuilds the documents", {
        mustInclude: [["re-index", "reindex", "reindexing"], "stop words"],
      }),
    ).toEqual(["missing: re-index | reindex | reindexing"]);
  });
});

describe("sampleLanguageViolations", () => {
  it("accepts a fence in the requested language", () => {
    expect(sampleLanguageViolations("```python\nclient.index('products')\n```", "Python")).toEqual([]);
  });

  it("accepts the cURL fallback note when no sample exists for the language", () => {
    const answer = "No Python sample for this route. Showing the cURL request.\n\n```bash\ncurl -X POST\n```";

    expect(sampleLanguageViolations(answer, "Python")).toEqual([]);
  });

  it("accepts a bash fence when the reader's language is HTTP/cURL", () => {
    expect(sampleLanguageViolations("```bash\ncurl -X POST\n```", "HTTP request")).toEqual([]);
    expect(sampleLanguageViolations("```bash\ncurl -X POST\n```", "cURL")).toEqual([]);
  });

  it("rejects a curl fence when the reader asked for Python", () => {
    expect(sampleLanguageViolations("```bash\ncurl -X POST\n```", "Python")).toEqual(["sample language bash"]);
  });

  it("rejects mixed fences when a non-requested code sample language is present", () => {
    const answer = "```python\nclient.index('products')\n```\n\n```javascript\nclient.index('products')\n```";

    expect(sampleLanguageViolations(answer, "Python")).toEqual(["sample language js"]);
  });

  it("allows data and output fences alongside a matching code sample", () => {
    const answer = "```python\nclient.index('products').search('botman')\n```\n\n```json\n{\"hits\": []}\n```";

    expect(sampleLanguageViolations(answer, "Python")).toEqual([]);
  });

  it("ignores an answer with no code fence", () => {
    expect(sampleLanguageViolations("Set the primaryKey query parameter.", "Python")).toEqual([]);
  });
});
