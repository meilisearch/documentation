import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { chunkRoute, renderRoute } from "../chunk/route-chunker.ts";
import { PROJECT_ROOT, DEFAULT_CHUNKING } from "../config.ts";
import { loadApiRoutes } from "../sources/openapi.ts";

const FIXTURE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../__fixtures__/docs");

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe("API route chunks", () => {
  it("renders the fixture route with its response example and lookup keys", async () => {
    const [route] = await loadApiRoutes({
      rootDir: FIXTURE_DIR,
      navigation: "navigation.json",
      chunking: DEFAULT_CHUNKING,
    });

    expect(route.page).toBe("reference/api/indexes/list-indexes");
    expect(route.lookupKeys).toEqual([
      "GET /indexes",
      "reference/api/indexes/list-indexes",
      "list-indexes",
      "/reference/api/indexes/list-indexes",
    ]);
    expect(route.parts.join("\n\n")).toContain('"results"');
    expect(route.parts.join("\n\n")).not.toContain("ResponseError");
    expect(route.codes).toEqual({ http: "curl -X GET 'MEILISEARCH_URL/indexes'" });
    expect(route.sdkMethods).toEqual([]);

    const chunks = chunkRoute(route);
    expect(chunks).toHaveLength(1);
    expect(chunks[0]).toMatchObject({
      content_type: "api_route",
      codes: route.codes,
      code_language: ["http"],
      sdk_methods: [],
    });
  });

  it("splits the large search route and keeps only the languages that route has", async () => {
    const routes = await loadApiRoutes({
      rootDir: PROJECT_ROOT,
      navigation: "config/navigation.json",
      chunking: DEFAULT_CHUNKING,
      only: ["reference/api/search/*"],
    });
    const get = routes.find((route) => route.method === "GET" && route.path === "/indexes/{index_uid}/search");
    const post = routes.find((route) => route.method === "POST" && route.path === "/indexes/{index_uid}/search");
    expect(get).toBeDefined();
    expect(post).toBeDefined();

    expect(Object.keys(get!.codes)).toEqual(["http", "cli", "js", "dart"]);
    expect(Object.keys(post!.codes).length).toBeGreaterThan(4);
    expect(get!.parts.length).toBeGreaterThan(1);
    expect(get!.parts.every((part) => part.startsWith("GET /indexes/{index_uid}/search"))).toBe(true);
    expect(get!.parts.every((part) => part.length <= DEFAULT_CHUNKING.maxChars)).toBe(true);

    const joined = get!.parts.join("\n\n");
    expect(joined).toContain("`filter`");
    expect(joined).toContain('"hits"');
    expect(joined).not.toContain("missing_authorization_header");
    expect(get!.codes.js).toContain("searchGet");
    expect(get!.sdkMethods).toContain("searchGet");
    expect(post!.sdkMethods).toEqual(expect.arrayContaining(["search", "SearchAsync", "with_query", "execute"]));

    const chunks = chunkRoute(get!);
    expect(chunks[0].codes).toEqual(get!.codes);
    expect(chunks[1].codes).toBeUndefined();
    expect(chunks.every((chunk) => chunk.lookup_keys?.includes("search-with-get"))).toBe(true);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) expect(chunk.sdk_methods).toEqual(get!.sdkMethods);
  });

  it("drops SDK method names shared by more than 10 routes", async () => {
    const routes = await loadApiRoutes({
      rootDir: PROJECT_ROOT,
      navigation: "config/navigation.json",
      chunking: DEFAULT_CHUNKING,
    });
    const embedders = routes.find(
      (route) => route.method === "PATCH" && route.path === "/indexes/{index_uid}/settings/embedders",
    );
    const post = routes.find((route) => route.method === "POST" && route.path === "/indexes/{index_uid}/search");

    expect(embedders).toBeDefined();
    expect(embedders!.page).toContain("update-embedders");
    expect(embedders!.sdkMethods).toEqual(expect.arrayContaining(["updateEmbedders", "update_embedders"]));
    expect(embedders!.sdkMethods).not.toContain("unwrap");
    expect(embedders!.sdkMethods).not.toContain("index");

    expect(post).toBeDefined();
    expect(post!.sdkMethods).toContain("execute");
    expect(post!.sdkMethods).not.toContain("success");
    expect(post!.sdkMethods).not.toContain("failure");
    expect(post!.sdkMethods).not.toContain("unwrap");
  });

  it("loads all operations from OpenAPI-only navigation groups like Management API Routes", async () => {
    const specPath = path.join(PROJECT_ROOT, "assets/cloud-assets/meilisearch-cloud-openapi-mintlify.json");
    const spec = JSON.parse(await fs.readFile(specPath, "utf8")) as {
      paths?: Record<string, Record<string, unknown>>;
    };
    const httpMethods = new Set(["get", "post", "put", "patch", "delete"]);
    const expectedCount = Object.values(spec.paths ?? {}).reduce(
      (sum, item) => sum + Object.keys(item ?? {}).filter((key) => httpMethods.has(key.toLowerCase())).length,
      0,
    );

    const routes = await loadApiRoutes({
      rootDir: PROJECT_ROOT,
      navigation: "config/navigation.json",
      chunking: DEFAULT_CHUNKING,
      only: ["reference/management-api/**"],
    });

    expect(expectedCount).toBeGreaterThanOrEqual(27);
    expect(routes).toHaveLength(expectedCount);
    const getMe = routes.find((route) => route.method === "GET" && route.path === "/api/v2/me");
    expect(getMe).toMatchObject({
      page: "reference/management-api/authentication/get-current-user",
      tab: "Reference",
      groupPath: "Management API Routes > Authentication",
      summary: "Get current user",
    });
  });

  it("falls back to the group name for untagged operations and ignores non-HTTP path keys", async () => {
    const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), "ingest-routes-"));
    tempDirs.push(rootDir);
    await fs.writeFile(
      path.join(rootDir, "navigation.json"),
      JSON.stringify({
        tabs: [
          {
            tab: "Reference",
            groups: [
              {
                group: "Custom API",
                openapi: { source: "spec.json", directory: "reference/custom" },
              },
            ],
          },
        ],
      }),
    );
    await fs.writeFile(
      path.join(rootDir, "spec.json"),
      JSON.stringify({
        paths: {
          "/items": {
            parameters: [{ name: "ignored", in: "header" }],
            get: { summary: "List items" },
            post: { summary: "Create item", tags: ["Items"] },
          },
        },
      }),
    );

    const routes = await loadApiRoutes({ rootDir, navigation: "navigation.json", chunking: DEFAULT_CHUNKING });

    expect(routes.map((route) => ({ method: route.method, page: route.page, groupPath: route.groupPath }))).toEqual([
      { method: "GET", page: "reference/custom/custom-api/list-items", groupPath: "Custom API" },
      { method: "POST", page: "reference/custom/items/create-item", groupPath: "Custom API > Items" },
    ]);
  });

  it("produces identical sdkMethods and pageHash with only filtering as a full load", async () => {
    const allRoutes = await loadApiRoutes({
      rootDir: PROJECT_ROOT,
      navigation: "config/navigation.json",
      chunking: DEFAULT_CHUNKING,
    });
    const filteredRoutes = await loadApiRoutes({
      rootDir: PROJECT_ROOT,
      navigation: "config/navigation.json",
      chunking: DEFAULT_CHUNKING,
      only: ["reference/api/search/*"],
    });

    expect(filteredRoutes.length).toBeGreaterThan(0);
    for (const filtered of filteredRoutes) {
      const full = allRoutes.find((route) => route.page === filtered.page);
      expect(full).toBeDefined();
      expect(filtered.sdkMethods).toEqual(full!.sdkMethods);
      expect(filtered.pageHash).toBe(full!.pageHash);
    }
  });

  it("prefers parameter.description over schema.description while keeping schema description for request bodies", () => {
    const parts = renderRoute(
      {
        method: "POST",
        path: "/indexes/{index_uid}/search",
        summary: "Search",
        description: "Run a search.",
        parameters: [
          {
            name: "index_uid",
            in: "path",
            required: true,
            description: "Unique identifier of the index.",
            schema: { type: "string", description: "Schema fallback description." },
          },
          {
            name: "q",
            in: "query",
            schema: { type: "string", description: "Query string from schema." },
          },
        ],
        requestBody: {
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  limit: { type: "integer", description: "Maximum number of hits." },
                },
              },
            },
          },
        },
        schemas: {},
      },
      DEFAULT_CHUNKING.maxChars,
    );

    const rendered = parts.join("\n\n");
    expect(rendered).toContain("- `index_uid` (string, required): Unique identifier of the index.");
    expect(rendered).not.toContain("Schema fallback description.");
    expect(rendered).toContain("- `q` (string): Query string from schema.");
    expect(rendered).toContain("- `limit` (integer): Maximum number of hits.");
  });
});
