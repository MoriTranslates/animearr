/**
 * TVDB counts Garo's recap "Daybreak" as absolute 13, release groups don't: a pack's bonus file "25" was imported over
 * the finale (TVDB absolute 25). And "Yosuga-hen (S1)" (TVDB season 5) was downloaded for season 1.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

process.env.ANIMEARR_CONFIG = fs.mkdtempSync(path.join(os.tmpdir(), "animearr-abs-special-"));
process.env.ANIMEARR_NO_LOCK = "1";
const { parseRelease } = await import("../server/core/parser.js");
const { resolveRelease } = await import("../server/core/resolver.js");

const WEEK = 7 * 86_400_000;
const START = Date.UTC(2014, 9, 4);
const ep = (id: number, season: number, episode: number, absolute: number | null, airUtc = START) => ({
  id,
  season,
  episode,
  absolute,
  sceneSeason: null,
  sceneEpisode: null,
  sceneAbsolute: null,
  airUtc,
  title: `Ep ${id}`,
});
/** Regular episode N has id N; the recap (absolute 13) has id 900, the bonus episode (absolute 26) id 901. */
const regular = Array.from({ length: 24 }, (_, i) => ep(i + 1, 1, i + 1, i < 12 ? i + 1 : i + 2, START + (i < 12 ? i : i + 1) * WEEK));
const garo = [...regular, ep(900, 0, 1, 13, START + 12 * WEEK), ep(901, 0, 2, 26, START + 50 * WEEK)];
const cand = (over: object = {}) =>
  ({
    tvdbId: 1,
    seriesId: 1,
    aid: null,
    impliedSeason: null,
    entry: null,
    score: 100,
    inLibrary: true,
    matchedTitle: "Garo",
    source: "library",
    inferred: false,
    why: [],
    ...over,
  }) as never;
const all = regular.map((e) => e.id);
const read = (n: number, lib = garo, opts: object = { expect: all }) =>
  resolveRelease(parseRelease(`[Group] Garo - ${String(n).padStart(2, "0")}.mkv`), cand(), lib, opts);
const ids = (r: { episodes: { id: number }[] }) => r.episodes.map((e) => e.id);

test("before the counted special nothing changes", () => {
  for (const n of [1, 12]) {
    const r = read(n);
    assert.deepEqual(ids(r), [n]);
    assert.ok(r.confidence >= 90, `${n}: ${r.confidence}`);
  }
});

test("a bonus file numbered 25 is never sure to be the finale", () => {
  const r = read(25);
  assert.ok(!r.ok || r.confidence <= 70, String(r.confidence));
});

test("after the special the two counts differ: never automatic without more evidence", () => {
  for (const n of [14, 20, 24]) assert.ok(read(n).confidence <= 70, `${n}: ${read(n).confidence}`);
});

test("13 is the recap by TVDB's count: a grab for the season takes episode 13", () => {
  assert.deepEqual(ids(read(13)), [13]);
  assert.ok(read(13, garo, {}).confidence <= 70, "without a grab it stays open");
});

test("a week between the readings is too close for the release date to settle it alone", () => {
  const r = read(14, garo, { publishDate: regular[13].airUtc });
  assert.deepEqual(ids(r), [14], "the episode that aired that day comes first");
  assert.ok(r.confidence <= 70, String(r.confidence));
});

test("specials numbered after the last episode, without a number, or sharing a regular number change nothing", () => {
  const plain = Array.from({ length: 24 }, (_, i) => ep(i + 1, 1, i + 1, i + 1));
  const lib = [...plain, ep(900, 0, 1, 25), ep(901, 0, 2, null), ep(902, 0, 3, 5)];
  for (const n of [5, 14, 24]) {
    const r = read(n, lib);
    assert.deepEqual(ids(r), [n]);
    assert.ok(r.confidence >= 90, `${n}: ${r.confidence}`);
  }
});

test("a later arc posted as (S1) is not season 1; the real season 1 and a matching season still are", () => {
  const lib = [ep(1, 1, 1, 1), ep(2, 1, 2, 2), ep(51, 5, 1, 50), ep(52, 5, 2, 51)];
  const pack = (name: string, over: object) => resolveRelease(parseRelease(name), cand(over), lib);
  const arc = "[EMBER] Garo Yosuga-hen (2025) (S1) [1080p] (Batch)";
  assert.equal(pack(arc, { impliedSeason: 5 }).ok, false);
  assert.equal(pack(arc, { entry: { aid: 9, season: 5, offset: 0 } }).ok, false);
  assert.deepEqual(ids(pack("[EMBER] Garo (2011) (S1) [1080p] (Batch)", {})), [1, 2]);
  assert.deepEqual(ids(pack("[EMBER] Garo Yosuga-hen (S5) [1080p] (Batch)", { impliedSeason: 5 })), [51, 52]);
});
