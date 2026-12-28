import { MeilisearchApiError, type EnqueuedTask, type Meilisearch, type Settings, type Task } from "meilisearch";
import type { Chunk, EmbedderConfig, Sink, SyncOperation } from "../types.ts";

export type IndexKind = "docs" | "routes" | "changelog";

function embedderSettings(kind: IndexKind, embedder: EmbedderConfig): NonNullable<Settings["embedders"]> {
  const documentTemplate =
    kind === "changelog"
      ? "{{doc.version_label}} — released {{doc.released_on}}. {{doc.breadcrumb}}\n{{doc.content}}"
      : kind === "docs"
        ? "{{doc.breadcrumb}}\n{{doc.content}}{% if doc.code_text %}\n{{doc.code_text}}{% endif %}"
        : "{{doc.breadcrumb}}\n{{doc.content}}";
  return {
    [embedder.name]: {
      source: "rest",
      apiKey: embedder.apiKey,
      url: "https://api.voyageai.com/v1/embeddings",
      request: { model: embedder.model, input: ["{{text}}", "{{..}}"] },
      response: { data: [{ embedding: "{{embedding}}" }, "{{..}}"] },
      documentTemplate,
      // A cap. Routes have no code samples; docs and changelog do, and a sample can exceed 4000 bytes.
      documentTemplateMaxBytes: kind === "routes" ? embedder.documentTemplateMaxBytes : 8000,
    },
  };
}

export function buildSettings(kind: IndexKind, embedder?: EmbedderConfig | null): Settings {
  const settings: Settings =
    kind === "routes"
      ? {
          filterableAttributes: ["page", "lookup_keys", "sdk_methods"],
          searchableAttributes: ["title", "content", "sdk_methods", "lookup_keys"],
          sortableAttributes: ["chunk_index"],
          typoTolerance: { disableOnAttributes: ["lookup_keys", "sdk_methods"] },
        }
      : kind === "changelog"
        ? {
            searchableAttributes: ["version_label", "title", "hierarchy", "description", "content"],
            filterableAttributes: ["page", "release_section", "content_type"],
            sortableAttributes: ["released_on", "chunk_index"],
            rankingRules: [
              "words",
              "typo",
              "proximity",
              "attributeRank",
              "sort",
              "wordPosition",
              "exactness",
              "released_on:desc",
            ],
            typoTolerance: { disableOnNumbers: true },
          }
        : {
            // `code_text` is last so a term found in prose outranks the same term found only in a sample.
            filterableAttributes: ["page", "tab", "group", "content_type", "code_language"],
            searchableAttributes: ["title", "hierarchy", "description", "content", "code_text"],
            sortableAttributes: ["chunk_index"],
          };
  if (embedder) settings.embedders = embedderSettings(kind, embedder);
  return settings;
}

const TASK_TIMEOUT_MS = 10 * 60 * 1000;
const FILTER_BATCH_SIZE = 100;

function batches<T>(items: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < items.length; i += size) result.push(items.slice(i, i + size));
  return result;
}

export function batchByPage(chunks: Chunk[], batchSize: number): Chunk[][] {
  const byPage = new Map<string, Chunk[]>();
  for (const chunk of chunks) {
    const list = byPage.get(chunk.page);
    if (list) list.push(chunk);
    else byPage.set(chunk.page, [chunk]);
  }

  const result: Chunk[][] = [];
  let current: Chunk[] = [];
  for (const pageChunks of byPage.values()) {
    if (current.length > 0 && current.length + pageChunks.length > batchSize) {
      result.push(current);
      current = [];
    }
    current.push(...pageChunks);
  }
  if (current.length > 0) result.push(current);
  return result;
}

function assertSucceeded(task: Task): void {
  if (task.status !== "succeeded") {
    throw new Error(`Meilisearch task ${task.uid} ${task.status}: ${task.error?.message ?? "no error message"}`);
  }
}

function isPermissionError(error: unknown): boolean {
  if (!(error instanceof MeilisearchApiError)) return false;
  return (
    error.response.status === 401 ||
    error.response.status === 403 ||
    error.cause?.code === "invalid_api_key" ||
    error.cause?.code === "missing_authorization_header"
  );
}

export type MeilisearchSinkOptions = {
  client: Meilisearch;
  indexUid: string;
  kind?: IndexKind;
  embedder?: EmbedderConfig | null;
  batchSize?: number;
};

export class MeilisearchSink implements Sink {
  readonly #client: Meilisearch;
  readonly #indexUid: string;
  readonly #kind: IndexKind;
  readonly #embedder: EmbedderConfig | null;
  readonly #batchSize: number;

  constructor(options: MeilisearchSinkOptions) {
    this.#client = options.client;
    this.#indexUid = options.indexUid;
    this.#kind = options.kind ?? "docs";
    this.#embedder = options.embedder ?? null;
    this.#batchSize = options.batchSize ?? 500;
  }

  async ensureSettings(): Promise<void> {
    try {
      const creation = await this.#client
        .createIndex(this.#indexUid, { primaryKey: "id" })
        .waitTask({ timeout: TASK_TIMEOUT_MS });
      if (creation.error?.code !== "index_already_exists") assertSucceeded(creation);
      const update = await this.#client
        .index(this.#indexUid)
        .updateSettings(buildSettings(this.#kind, this.#embedder))
        .waitTask({ timeout: TASK_TIMEOUT_MS });
      assertSucceeded(update);
    } catch (cause) {
      if (isPermissionError(cause)) {
        throw new Error(
          "MEILISEARCH_ADMIN_KEY lacks admin permissions (needs indexes.create, settings.update, documents.*, tasks.get)",
          { cause },
        );
      }
      throw cause;
    }
  }

  async existingHashes(): Promise<Map<string, string>> {
    const index = this.#client.index<Pick<Chunk, "page" | "page_hash">>(this.#indexUid);
    const hashes = new Map<string, string>();
    const limit = 1000;
    try {
      for (let offset = 0; ; offset += limit) {
        const response = await index.getDocuments({ fields: ["page", "page_hash"], limit, offset });
        for (const document of response.results) hashes.set(document.page, document.page_hash);
        if (response.results.length < limit) break;
      }
    } catch (error) {
      if (error instanceof MeilisearchApiError && error.cause?.code === "index_not_found") {
        return new Map();
      }
      throw error;
    }
    return hashes;
  }

  async apply(op: SyncOperation): Promise<void> {
    const index = this.#client.index<Chunk>(this.#indexUid);
    const enqueued: EnqueuedTask[] = [];
    for (const pages of batches(op.deletePages, FILTER_BATCH_SIZE)) {
      const values = pages.map((page) => `"${page.replace(/[\\"]/g, "\\$&")}"`).join(", ");
      enqueued.push(await index.deleteDocuments({ filter: `page IN [${values}]` }));
    }
    for (const chunks of batchByPage(op.chunks, this.#batchSize)) {
      enqueued.push(await index.addDocuments(chunks, { primaryKey: "id" }));
    }
    const tasks = await this.#client.tasks.waitForTasks(enqueued, { timeout: TASK_TIMEOUT_MS });
    for (const task of tasks) assertSucceeded(task);
  }
}
