import { tool } from "ai";
import { MeilisearchApiError } from "meilisearch";
import { z } from "zod";
import { RETRIEVE } from "../config.js";
import { utf8Bytes } from "../lib/format.js";
import { toHit } from "../lib/hits.js";
import { summarizeSpans, type MeiliSpan } from "../lib/meili.js";
import { isRecord } from "../lib/records.js";
import { POST_RANKS, PRE_RANKS, rerankHits, scoreCurve, selectHits } from "../lib/rerank.js";
import type { AgentContext, SearchDetail } from "../state.js";

const HIT_FIELDS = ["id", "title", "page", "anchor", "breadcrumb", "content", "content_type", "tab", "group", "version_label", "released_on"] as const;

function rankingScore(hit: unknown): number | undefined {
  if (!isRecord(hit) || typeof hit._rankingScore !== "number") return undefined;
  return hit._rankingScore;
}

function federationIndexUid(hit: unknown): string | undefined {
  if (!isRecord(hit) || !isRecord(hit._federation) || typeof hit._federation.indexUid !== "string") return undefined;
  return hit._federation.indexUid;
}

export function createSearchTool(ctx: AgentContext, deps: { rerank: typeof rerankHits } = { rerank: rerankHits }) {
  return tool({
    description:
      "Search Meilisearch docs and changelog. Pass one short, keyword-rich query (~12 words), plus `language` when overriding the preset. Split two-part questions into two calls; include the earlier topic on follow-ups.",
    inputSchema: z.object({
      q: z.string().min(1).max(500).describe("The search query"),
      language: z
        .string()
        .min(1)
        .max(40)
        .optional()
        .describe('Reader language when overriding the preset, e.g. "JS", "Python", or "cURL".'),
    }),
    execute: async ({ q, language }, { toolCallId }) => {
      const spans: MeiliSpan[] = [];
      const docsQuery = {
        indexUid: ctx.config.docsIndex,
        q,
        hybrid: { embedder: ctx.config.embedder, semanticRatio: 0.5 },
        showRankingScore: true,
        attributesToRetrieve: [...HIT_FIELDS, "codes"],
      };
      const routesQuery = {
        indexUid: ctx.config.routesIndex,
        q,
        hybrid: { embedder: ctx.config.embedder, semanticRatio: 0.5 },
        showRankingScore: true,
        attributesToRetrieve: [...HIT_FIELDS],
      };
      const changelogQuery = {
        indexUid: ctx.config.changelogIndex,
        q,
        hybrid: { embedder: ctx.config.embedder, semanticRatio: 0.5 },
        showRankingScore: true,
        attributesToRetrieve: [...HIT_FIELDS, "release_section", "description"],
      };
      const searchIndexes = (queries: Array<typeof docsQuery | typeof routesQuery | typeof changelogQuery>) =>
        ctx.spans.run(spans, () =>
          ctx.meili.client.multiSearch({
            federation: { limit: RETRIEVE, showPerformanceDetails: true },
            queries,
          }),
        );
      let retrieved;
      try {
        retrieved = await searchIndexes([docsQuery, routesQuery, changelogQuery]);
      } catch (error) {
        if (!(error instanceof MeilisearchApiError) || error.cause?.code !== "index_not_found") throw error;
        console.error("[chat] changelog index missing; searching docs and routes only");
        retrieved = await searchIndexes([docsQuery, routesQuery]);
      }
      const rawHits = retrieved.hits;
      const docs = rawHits.filter((hit) => federationIndexUid(hit) === ctx.config.docsIndex).length;
      const routeHits = rawHits.filter((hit) => federationIndexUid(hit) === ctx.config.routesIndex).length;
      const changelogHits = rawHits.filter((hit) => federationIndexUid(hit) === ctx.config.changelogIndex).length;
      const pool = rawHits.map((hit) => toHit(hit, language ?? ctx.user.codeLanguage));
      const detail: SearchDetail = {
        q,
        meili: summarizeSpans(spans),
        rerankMs: 0,
        candidates: pool.length,
        reranked: 0,
        kept: 0,
        cutoff: null,
        dupes: 0,
        docs,
        routes: routeHits,
        changelog: changelogHits,
        meiliBytes: utf8Bytes(rawHits),
        resultBytes: utf8Bytes({ hits: [] }),
        pre: scoreCurve(
          rawHits.map((hit) => rankingScore(hit)),
          PRE_RANKS,
        ),
        post: scoreCurve([], POST_RANKS),
        hits: [],
      };
      ctx.details.searches.push(detail);
      ctx.details.byCall.set(toolCallId, detail);
      if (pool.length === 0) return { hits: [] };
      const reranked = await deps.rerank(q, pool, ctx.config);
      const selected = selectHits(reranked.ranked, ctx.pool.seenChunks);
      const kept = selected.kept;
      detail.rerankMs = reranked.ms;
      detail.reranked = reranked.ranked.length;
      detail.kept = kept.length;
      detail.cutoff = selected.cutoff;
      detail.dupes = selected.dupes;
      detail.post = scoreCurve(
        reranked.ranked.map((item) => item.score),
        POST_RANKS,
      );
      detail.hits = kept.flatMap((item) => (item.hit.page ? [{ page: item.hit.page, rank: item.voyageRank, meiliRank: item.originalIndex + 1 }] : []));
      detail.resultBytes = utf8Bytes({ hits: kept.map((item) => item.hit) });
      for (const item of kept) ctx.pool.rememberPage(item.hit, item.score);
      return { hits: kept.map((item) => item.hit) };
    },
  });
}
