/**
 * Four real "Replace season" grabs stuck in "Needs you" on the user's server (2026-11-08), with mocks and throwaway
 * folders only:
 *  A. "Taimadou Gakuen 35 Shiken Shoutai": the number in the title made the parser read "Taimadou Gakuen", absolute 35.
 *  B. "[DmonHiro] Ange Vierge S01 (BD, 720p)": files named "01 - Starting Potential.mkv", no show name at all.
 *  C. "Absolute.Duo.S01...-YURASUKA": the new files failed the language check; the old files rightly stayed, but the
 *     only button was "Retry import", which repeats the same check.
 *  D. "[MTBB] Ascendance of a Bookworm S1 ...": a pack of part 1 of a 60-episode season; the rest "kept their old file
 *     (not in the pack)" and the grab waited for the user although nothing went wrong.
 * A and B read the file names against the grabbed show only inside a download picked for it (`inPack`): a search result
 * or RSS name without the show's title still never matches.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { sparseFile } from "./sparse.js";

process.env.ANIMEARR_CONFIG = fs.mkdtempSync(path.join(os.tmpdir(), "animearr-packstall-"));
process.env.ANIMEARR_NO_LOCK = "1";

const { cache, db } = await import("../server/system/db.js");
const { patchSettings } = await import("../server/system/settings.js");
const { importAndVerify, keepAsIs } = await import("../server/grabs/pipeline.js");
const { identify, withoutTitle, folderSeason } = await import("../server/core/identify.js");
const { identifyContext } = await import("../server/search/search.js");
const { fixesFor, liveFixesFor } = await import("../server/system/fixes.js");
const { attentionSummary } = await import("../server/system/summary.js");
type Deps = import("../server/grabs/pipelineState.js").PipelineDeps;
type Row = import("../server/grabs/pipelineState.js").GrabRow;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "animearr-ps-"));
const LIB = path.join(tmp, "lib");
const DL = path.join(tmp, "dl");
const BIN = path.join(tmp, "recycle");
const write = (p: string, s = "x") => (fs.mkdirSync(path.dirname(p), { recursive: true }), fs.writeFileSync(p, s));
const big = (p: string) => sparseFile(p, 31e6);
const pad = (n: number) => String(n).padStart(2, "0");

const TAIMA = 900101;
const ANGE = 900102;
const DUO = 900103;
const WORM = 900104;
const TAIMA_PACK = "[HR] Taimadou Gakuen 35 Shiken Shoutai S01 (BD Batch) [1080p][HEVC][x265][10bit] HR-SR";
const taimaFile = (n: number) => `[HR] Taimadou Gakuen 35 Shiken Shoutai ${pad(n)} [1080p][x265].mkv`;
const ANGE_PACK = "[DmonHiro] Ange Vierge S01 (BD, 720p)";
const ANGE_TITLES = ["Starting Potential", "Second Episode", "Third Episode"];
const angeFile = (n: number) => `${pad(n)} - ${n === 12 ? "I Wish To Evolve With You" : ANGE_TITLES[n - 1]}`;
const DUO_PACK = "Absolute.Duo.S01.1080p.BluRay.10-Bit.Dual-Audio.FLAC5.1.x265-YURASUKA";
const WORM_PACK = "[MTBB] Ascendance of a Bookworm S1 (BD 1080p) | Honzuki no Gekokujou";

/** A show with `count` season-1 episodes; `old` = those that already have a file in the library. */
function addShow(sid: number, tvdb: number, title: string, count: number, old: number[] = []) {
  cache
    .prepare(
      "INSERT INTO series (id, tvdb_id, title, year, series_type, path, root_folder, monitored, synced_at) VALUES (?, ?, ?, 2016, 'anime', ?, '/media/Anime', 1, 0)",
    )
    .run(sid, tvdb, title, `/media/Anime/${title}`);
  for (let e = 1; e <= count; e++) {
    let fileId: number | null = null;
    if (old.includes(e)) {
      fileId = sid * 1000 + e;
      write(path.join(LIB, title, "Season 01", `old E${pad(e)}.mkv`), `old${e}`);
      cache
        .prepare("INSERT INTO files (id, series_id, season, path, size) VALUES (?, ?, 1, ?, 4)")
        .run(fileId, sid, `/media/Anime/${title}/Season 01/old E${pad(e)}.mkv`);
    }
    cache
      .prepare(
        "INSERT INTO episodes (id, series_id, season, episode, absolute, title, monitored, has_file, file_id, runtime) VALUES (?, ?, 1, ?, ?, ?, 1, ?, ?, 24)",
      )
      .run(sid * 1000 + e, sid, e, e, `Episode ${e}`, fileId ? 1 : 0, fileId);
  }
}
const ids = (sid: number, eps: number[]) => eps.map((e) => sid * 1000 + e);

patchSettings((s) => ({
  ...s,
  allowedRoots: ["/media/Anime"],
  importer: { ...s.importer, engine: "animearr", allowReal: true, realBudget: -1, sourceRoots: ["/data/completed/animearr"] },
  localPathMappings: [
    { from: "/media/Anime", to: LIB },
    { from: "/data", to: DL },
    { from: "/media/Recycle", to: BIN },
  ],
  media: {
    ...s.media,
    recycleBin: "/media/Recycle/animearr/",
    renameEpisodes: true,
    animeEpisodeFormat: "{Series Title} - S{season:00}E{episode:00}",
  },
  managed: { ...s.managed, dryRun: false },
}));
addShow(81, TAIMA, "Taimadou Gakuen 35 Shiken Shoutai", 12);
addShow(82, ANGE, "Ange Vierge", 12);
addShow(83, DUO, "Absolute Duo", 3, [1, 2, 3]);
addShow(84, WORM, "Ascendance of a Bookworm", 10, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

const local = (p: string) => p.replace("/data", DL).replace("/media/Anime", LIB);
/** Every file under the download folder, as the importer's listing would see it. */
const listed = (folder: string) =>
  (fs.readdirSync(local(folder), { recursive: true }) as string[])
    .map((f) => String(f).split(path.sep).join("/"))
    .filter((f) => fs.statSync(path.join(local(folder), f)).isFile())
    .map((f) => ({ path: `${folder}/${f}`, size: /\.mkv$/.test(f) ? 5e8 : 1e3, quality: {}, languages: [] }));

type Probe = { subs: string[]; forced: string[] };
function deps(probeFor: (p: string) => Probe, counter: { cleanups: number }) {
  return {
    clients: {
      addNzb: async () => ({ client: "sabnzbd", ref: "x" }),
      addTorrent: async () => ({ client: "qbittorrent", ref: "h" }),
      remove: async () => undefined,
      status: async () => ({ state: "completed", progress: 1 }),
    },
    fetchRelease: async () => ({ data: Buffer.from(""), filename: "x" }),
    sonarr: {
      preview: async (folder: string) => listed(folder),
      importFiles: async () => ({ id: 1 }),
      command: async () => ({ id: 1, status: "completed" }),
      episode: async () => ({}),
      episodeFile: async () => ({}),
    },
    probe: async (p: string) => ({ durationSec: 1440, audio: ["ja", "en"], sidecars: [], untagged: 0, ...probeFor(p) }),
    localPath: local,
    sleep: async () => undefined,
    refreshSeries: async () => undefined,
    cleanup: async () => (counter.cleanups++, null),
  } as unknown as Deps;
}
const ENG: Probe = { subs: ["en"], forced: [] };

function addGrab(sid: number, tvdb: number, eps: number[], release: string, purpose: string | null = "replace") {
  const now = Date.now();
  return Number(
    db
      .prepare(
        "INSERT INTO grabs (at, updated_at, tvdb_id, series_id, episode_ids, release, guid, indexer_id, protocol, client, client_ref, state, dry_run, origin, why, candidates, purpose) VALUES (?, ?, ?, ?, ?, ?, 'g', 9, 'torrent', 'qbittorrent', 'h', 'importing', 0, 'manual', 'test', '[]', ?)",
      )
      .run(now, now, tvdb, sid, JSON.stringify(ids(sid, eps)), release, purpose).lastInsertRowid,
  );
}
const grab = (id: number) => db.prepare("SELECT * FROM grabs WHERE id = ?").get(id) as unknown as Row;
const all12 = Array.from({ length: 12 }, (_, i) => i + 1);

// ---- A: a number inside the show's title

test("A: the parser alone misreads the title (the bug), so search identification stays as it was", () => {
  const ctx = identifyContext();
  // Search/RSS: no inPack → unknown, exactly as before.
  const plain = identify(taimaFile(1), ctx, { tvdbId: TAIMA, expect: ids(81, all12) });
  assert.equal(plain.resolution?.ok ?? false, false, plain.summary);
  const free = identify(taimaFile(1), ctx);
  assert.equal(free.resolution?.ok ?? false, false, free.summary);
});

test("A: inside the grabbed pack, the show's title is cut off and every file maps to its episode", () => {
  const ctx = identifyContext();
  for (const n of [1, 5, 12]) {
    const r = identify(taimaFile(n), ctx, { tvdbId: TAIMA, expect: ids(81, all12), inPack: true });
    assert.ok(r.resolution?.ok, r.summary);
    assert.deepEqual(
      r.resolution!.episodes.map((e) => e.id),
      ids(81, [n]),
    );
    assert.ok(r.resolution!.confidence >= 80, `confident enough for the automatic import: ${r.summary}`);
  }
  // No episode list (the hand import's whole-folder plan): the title cut still works, the show is locked.
  const r = identify(taimaFile(7), ctx, { tvdbId: TAIMA, inPack: true });
  assert.deepEqual(
    r.resolution?.episodes.map((e) => e.id),
    ids(81, [7]),
  );
});

test("A: the title cut is case/punctuation-insensitive, needs the whole title, and never matches another show", () => {
  assert.equal(withoutTitle(taimaFile(3), "Taimadou Gakuen 35 Shiken Shoutai"), " 03 [1080p][x265].mkv");
  assert.equal(withoutTitle("taimadou.gakuen.35.shiken.shoutai.03.mkv", "Taimadou Gakuen 35 Shiken Shoutai"), ".03.mkv");
  assert.equal(withoutTitle("Ange ViergeX 01.mkv", "Ange Vierge"), null);
  assert.equal(withoutTitle("Other Show Ange Vierge 01.mkv", "Ange Vierge"), null, "only at the start of the name");
  const ctx = identifyContext();
  // Locked to Ange Vierge: a Taimadou file never maps there.
  const wrong = identify(taimaFile(1), ctx, { tvdbId: ANGE, expect: ids(82, all12), inPack: true });
  assert.equal(wrong.resolution?.ok ?? false, false, wrong.summary);
  // An episode the grab isn't for stays unmapped.
  const outside = identify(taimaFile(12), ctx, { tvdbId: TAIMA, expect: ids(81, [1, 2, 3]), inPack: true });
  assert.equal(outside.resolution?.ok ?? false, false, outside.summary);
  // A creditless opening is never a regular episode.
  const nc = identify("[HR] Taimadou Gakuen 35 Shiken Shoutai NCOP 01 [1080p][x265].mkv", ctx, {
    tvdbId: TAIMA,
    expect: ids(81, all12),
    inPack: true,
  });
  assert.ok(!nc.resolution?.ok || !nc.resolution.episodes.some((e) => e.season > 0), nc.summary);
});

test("A: the stuck Replace season imports all 12 files on Retry import", async () => {
  const folder = `/data/completed/animearr/${TAIMA_PACK}`;
  for (const n of all12) big(path.join(local(folder), taimaFile(n)));
  const id = addGrab(81, TAIMA, all12, TAIMA_PACK);
  const c = { cleanups: 0 };
  await importAndVerify(
    grab(id),
    folder,
    deps(() => ENG, c),
  );
  const after = grab(id);
  assert.equal(after.state, "done", after.error ?? "");
  const season = fs.readdirSync(path.join(LIB, "Taimadou Gakuen 35 Shiken Shoutai", "Season 01"));
  for (const n of all12) assert.ok(season.includes(`Taimadou Gakuen 35 Shiken Shoutai - S01E${pad(n)}.mkv`), season.join(", "));
});

// ---- B: files with no show name at all

test("B: '01 - Starting Potential' maps only inside the grabbed pack, only to an episode it was grabbed for", () => {
  const ctx = identifyContext();
  const name = `${angeFile(1)}.mkv`;
  assert.equal(identify(name, ctx, { tvdbId: ANGE, expect: ids(82, all12) }).resolution?.ok ?? false, false, "no inPack: unknown");
  assert.equal(identify(name, ctx).resolution?.ok ?? false, false, "search: unknown");
  // Without the grab's episodes there is nothing to hold a bare number against.
  assert.equal(identify(name, ctx, { tvdbId: ANGE, inPack: true }).resolution?.ok ?? false, false, "no expect: unknown");
  const r = identify(name, ctx, { tvdbId: ANGE, expect: ids(82, all12), inPack: true });
  assert.deepEqual(
    r.resolution?.episodes.map((e) => e.id),
    ids(82, [1]),
    r.summary,
  );
  const last = identify(`${angeFile(12)}.mkv`, ctx, { tvdbId: ANGE, expect: ids(82, all12), inPack: true });
  assert.deepEqual(
    last.resolution?.episodes.map((e) => e.id),
    ids(82, [12]),
    last.summary,
  );
  // An episode the grab isn't for (episode 13 doesn't exist; 12 when only 1-3 were grabbed) stays unmapped.
  assert.equal(identify("13 - Extra.mkv", ctx, { tvdbId: ANGE, expect: ids(82, all12), inPack: true }).resolution?.ok ?? false, false);
  assert.equal(
    identify(`${angeFile(12)}.mkv`, ctx, { tvdbId: ANGE, expect: ids(82, [1, 2, 3]), inPack: true }).resolution?.ok ?? false,
    false,
  );
  // "01 - Creditless Opening" is never episode 1.
  const nc = identify("01 - Creditless Opening.mkv", ctx, { tvdbId: ANGE, expect: ids(82, all12), inPack: true });
  assert.ok(!nc.resolution?.ok || !nc.resolution.episodes.some((e) => e.season > 0), nc.summary);
});

test("B: in a multi-season pack, 'Season 2/01 - x' is never season 1's episode 1", () => {
  const ctx = identifyContext();
  const name = `${angeFile(1)}.mkv`;
  const at = (packDir: string) =>
    identify(name, ctx, { tvdbId: ANGE, expect: ids(82, all12), inPack: true, packDir }).resolution?.episodes.map((e) => e.id) ?? [];
  assert.deepEqual(at("Season 2"), []);
  assert.deepEqual(at("S02/Disc 1"), []);
  assert.deepEqual(at("Season 1"), ids(82, [1]));
  assert.deepEqual(at("Season 01/Disc 2"), ids(82, [1]));
  assert.deepEqual(at("."), ids(82, [1]), "no season folder: as before");
  // The title-cut reading obeys the folder too.
  const taima = (packDir: string) =>
    identify(taimaFile(1), ctx, { tvdbId: TAIMA, expect: ids(81, all12), inPack: true, packDir }).resolution?.ok ?? false;
  assert.equal(taima("Season 2"), false);
  assert.equal(taima("Season 1"), true);
  for (const [dir, s] of [
    ["Season 2", 2],
    ["Series 3/x", 3],
    ["S02", 2],
    ["Specials", null],
    ["Scans", null],
    ["", null],
    [undefined, null],
  ] as const)
    assert.equal(folderSeason(dir), s, String(dir));
});

test("B: the stuck Replace season imports, subtitles travel with their video, extras and scans stay out", async () => {
  const folder = `/data/completed/animearr/${ANGE_PACK}`;
  const eps = [1, 2, 3];
  for (const n of eps) {
    big(path.join(local(folder), `${angeFile(n)}.mkv`));
    write(path.join(local(folder), `${angeFile(n)}.ass`), "[Script Info]");
  }
  write(path.join(local(folder), "Bluray Scans", "01.jpg"));
  // Extras that would otherwise look like episodes 1 and 2: never regular episodes, so no "two files" clash.
  big(path.join(local(folder), "Extras", "01 - Creditless Opening.mkv"));
  big(path.join(local(folder), "NC", "02.mkv"));
  const id = addGrab(82, ANGE, eps, ANGE_PACK);
  const c = { cleanups: 0 };
  await importAndVerify(
    grab(id),
    folder,
    deps(() => ENG, c),
  );
  const after = grab(id);
  assert.equal(after.state, "done", after.error ?? "");
  const season = fs.readdirSync(path.join(LIB, "Ange Vierge", "Season 01"));
  for (const n of eps) {
    assert.ok(season.includes(`Ange Vierge - S01E${pad(n)}.mkv`), season.join(", "));
    assert.ok(season.includes(`Ange Vierge - S01E${pad(n)}.ass`), `the .ass sidecar of E${n}: ${season.join(", ")}`);
  }
  assert.ok(!season.some((f) => /jpg|Creditless/i.test(f)), season.join(", "));
});

test("B: two files that both read as episode 1 still stop the import", async () => {
  const folder = `/data/completed/animearr/[DmonHiro] Ange Vierge dup`;
  big(path.join(local(folder), "01 - Starting Potential.mkv"));
  big(path.join(local(folder), "01 - Starting Potential v2.mkv"));
  big(path.join(local(folder), "02 - Second Episode.mkv"));
  const id = addGrab(82, ANGE, [1, 2], ANGE_PACK, null);
  await importAndVerify(
    grab(id),
    folder,
    deps(() => ENG, { cleanups: 0 }),
  );
  const after = grab(id);
  assert.equal(after.state, "needs-attention");
  assert.match(after.error ?? "", /two files in this download look like episode 1/);
});

// ---- C: the new files failed the language check

const DUO_OLD_MESSAGE =
  "Season 1 replace: 11 episodes kept their old file (only a forced/signs en track (not full dialogue subtitles); subtitles ja only). The others were replaced. Fix the cause, then press Retry import";

test("C: old files kept for a language reason: plain words, Keep as it is / Pick a version, no Retry", async () => {
  const folder = `/data/completed/animearr/${DUO_PACK}`;
  for (const n of [1, 2, 3])
    big(path.join(local(folder), `Absolute.Duo.S01E${pad(n)}.1080p.BluRay.10-Bit.Dual-Audio.FLAC5.1.x265-YURASUKA.mkv`));
  const id = addGrab(83, DUO, [1, 2, 3], DUO_PACK);
  const c = { cleanups: 0 };
  const probe = (p: string): Probe =>
    /S01E01/.test(p) ? ENG : /S01E02/.test(p) ? { subs: ["ja"], forced: ["en"] } : { subs: ["ja"], forced: [] };
  await importAndVerify(grab(id), folder, deps(probe, c));
  const after = grab(id);
  assert.equal(after.state, "needs-attention");
  const error = after.error ?? "";
  assert.match(error, /^Season 1 replace: 2 episodes kept their old file because the new files didn't pass the check \(/);
  assert.match(error, /only a forced\/signs en track \(not full dialogue subtitles\); subtitles ja only/);
  assert.doesNotMatch(error, /Fix the cause|Retry import/);
  assert.equal(c.cleanups, 0, "the download stays until the user decides");
  const season = fs.readdirSync(path.join(LIB, "Absolute Duo", "Season 01"));
  assert.ok(season.includes("Absolute Duo - S01E01.mkv") && season.includes("old E02.mkv") && season.includes("old E03.mkv"));

  const fixes = fixesFor(error, { grabId: id, tvdbId: DUO, episodeIds: ids(83, [1, 2, 3]) }).map((f) => f.action);
  assert.ok(fixes.includes("keepAsIs"), fixes.join(", "));
  assert.ok(fixes.includes("interactiveSearch"), fixes.join(", "));
  assert.ok(!fixes.includes("retryImport"), fixes.join(", "));
  assert.ok(!fixes.includes("tryNext"), "another season pack would swap the replaced episodes again");
  assert.equal(
    attentionSummary(error),
    "2 episodes kept the old file because the new ones didn't pass the check (it only has English signs, not full English subtitles); the others were replaced.",
  );

  assert.ok(
    liveFixesFor(error, { grabId: id, tvdbId: DUO }).some((f) => f.action === "keepAsIs"),
    "offered while it waits",
  );
  await keepAsIs(id, { cleanup: async () => (c.cleanups++, null) });
  assert.equal(grab(id).state, "done");
  assert.equal(grab(id).error, null);
  assert.equal(c.cleanups, 1);
  // Activity still shows the old line: once done, its button is gone.
  assert.ok(!liveFixesFor(error, { grabId: id, tvdbId: DUO }).some((f) => f.action === "keepAsIs"), "gone once done");
  const note = db.prepare("SELECT why FROM decisions WHERE why LIKE 'You kept the season as it is%' ORDER BY id DESC").get() as {
    why: string;
  };
  assert.match(note.why, /keep their old file/);
  // The old files are still there.
  assert.ok(fs.readdirSync(path.join(LIB, "Absolute Duo", "Season 01")).includes("old E02.mkv"));
  await assert.rejects(keepAsIs(id), /Only a season replace/, "only once, and only while it waits");
});

test("C: the grab stored before this fix (its real message) gets Keep as it is too", async () => {
  const id = addGrab(83, DUO, [1, 2, 3], DUO_PACK);
  db.prepare("UPDATE grabs SET state = 'needs-attention', error = ? WHERE id = ?").run(DUO_OLD_MESSAGE, id);
  const fixes = fixesFor(DUO_OLD_MESSAGE, { grabId: id, tvdbId: DUO }).map((f) => f.action);
  assert.ok(fixes.includes("keepAsIs"), fixes.join(", "));
  assert.ok(fixes.includes("interactiveSearch"), fixes.join(", "));
  await keepAsIs(id, { cleanup: async () => null });
  assert.equal(grab(id).state, "done");
});

test("C: Keep as it is is refused while an old file is stuck in the recycling bin, and for other grabs", async () => {
  const lost =
    "Season 1 replace: 1 episode kept its old file (subtitles ja only); the old file of S01E02 couldn't be put back: it is pinned in the recycling bin (see Activity). The others were replaced. Fix the cause, then press Retry import";
  const id = addGrab(83, DUO, [1, 2, 3], DUO_PACK);
  db.prepare("UPDATE grabs SET state = 'needs-attention', error = ? WHERE id = ?").run(lost, id);
  assert.ok(!fixesFor(lost, { grabId: id, tvdbId: DUO }).some((f) => f.action === "keepAsIs"));
  await assert.rejects(keepAsIs(id), /recycling bin/);
  assert.equal(grab(id).state, "needs-attention");
  const other = addGrab(83, DUO, [1], "Absolute Duo - 01", null);
  db.prepare("UPDATE grabs SET state = 'needs-attention', error = ? WHERE id = ?").run("couldn't tell which file is which episode", other);
  await assert.rejects(keepAsIs(other), /Only a season replace/);
});

// ---- D: a pack of part of a long season

test("D: a pack holding part of the season replaces what it has and finishes, with a note instead of 'Needs you'", async () => {
  // The grab keeps the real release name; its folder drops the "|" (Windows can't name a folder with it).
  const folder = `/data/completed/animearr/${WORM_PACK.replace(" | Honzuki no Gekokujou", "")}`;
  for (const n of [1, 2, 3, 4]) big(path.join(local(folder), `[MTBB] Ascendance of a Bookworm - ${pad(n)} [ABCD1234].mkv`));
  const all = Array.from({ length: 10 }, (_, i) => i + 1);
  const id = addGrab(84, WORM, all, WORM_PACK);
  const c = { cleanups: 0 };
  await importAndVerify(
    grab(id),
    folder,
    deps(() => ENG, c),
  );
  const after = grab(id);
  assert.equal(after.state, "done", after.error ?? "");
  assert.equal(after.error, null);
  assert.equal(c.cleanups, 1, "nothing more to take from the download");
  const note = db
    .prepare(
      "SELECT kind, why FROM decisions WHERE why LIKE 'Replace season: kept the old file%' AND why LIKE '%S01E05 (not in the pack)%'",
    )
    .get() as { kind: string; why: string };
  assert.equal(note.kind, "info", "an activity line, not a failure");
  const season = fs.readdirSync(path.join(LIB, "Ascendance of a Bookworm", "Season 01"));
  assert.ok(season.includes("Ascendance of a Bookworm - S01E04.mkv") && season.includes("old E05.mkv"), season.join(", "));
});

test("D: the grab stored before this fix (its real message) can be kept as it is", async () => {
  const old =
    "Season 1 replace: 46 episodes kept their old file (not in the pack). The others were replaced. Fix the cause, then press Retry import";
  const id = addGrab(84, WORM, [1, 2], WORM_PACK);
  db.prepare("UPDATE grabs SET state = 'needs-attention', error = ? WHERE id = ?").run(old, id);
  const fixes = fixesFor(old, { grabId: id, tvdbId: WORM }).map((f) => f.action);
  assert.ok(fixes.includes("keepAsIs") && fixes.includes("retryImport"), fixes.join(", "));
  await keepAsIs(id, { cleanup: async () => null });
  assert.equal(grab(id).state, "done");
});

test("mixed: some not in the pack and some failing the check: the check is the reason shown", () => {
  const why =
    "Season 1 replace: 11 episodes kept their old file because the new files didn't pass the check (subtitles ja only); 46 episodes weren't in the pack. The others were replaced. Your old files are fine: keep it as it is, or pick another version for those episodes";
  assert.equal(
    attentionSummary(why),
    "11 episodes kept the old file because the new ones didn't pass the check (subtitles ja only); the others were replaced.",
  );
  assert.ok(fixesFor(why, { grabId: 1, tvdbId: DUO }).some((f) => f.action === "keepAsIs"));
});
