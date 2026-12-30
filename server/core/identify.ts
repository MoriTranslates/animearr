/** Parse → alias lookup → numbering resolver, as one pure step. */
import type { AnimeListEntry } from "./animedata.js";
import type { AliasIndex, Candidate } from "./aliases.js";
import { parseRelease, type ParsedRelease } from "./parser.js";
import { resolveRelease, type LibEpisode, type NumberingRule, type Resolution } from "./resolver.js";

export interface IdentifyContext {
  index: AliasIndex;
  episodesFor(tvdbId: number): LibEpisode[];
  rulesFor?(tvdbId: number): NumberingRule[];
  entriesFor?(tvdbId: number): AnimeListEntry[];
  now?: number;
}

export interface Identification {
  parsed: ParsedRelease;
  candidate: Candidate | null;
  resolution: Resolution | null;
  /** Other series the title could also be. */
  others: { tvdbId: number; title: string; score: number }[];
  /** One-line summary, e.g. "Full-Time Magister S06E01 (93%)". */
  summary: string;
}

/**
 * The rest of a file name after the show's title at its start ("[HR] Taimadou Gakuen 35 Shiken Shoutai 01 [1080p].mkv"
 * → " 01 [1080p].mkv"): group tags before it are skipped, case and punctuation don't count, and the title must end on a
 * word boundary ("Ange Vierge" never matches "Ange ViergeX"). null when the name doesn't start with it.
 */
export function withoutTitle(name: string, title: string): string | null {
  const words = title.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  if (!words.length || words.join("").length < 3) return null;
  // Words are letters and digits only: nothing in them needs escaping.
  const m = new RegExp(`^(?:\\s*(?:\\[[^\\]]*\\]|\\([^)]*\\)))*[\\s._-]*${words.join("[^\\p{L}\\p{N}]+")}(?![\\p{L}\\p{N}])`, "iu").exec(
    name,
  );
  return m ? name.slice(m[0].length) : null;
}

/** The season a folder inside a download names ("Season 2", "S02", "Series 3"), deepest first; null when none does. */
export function folderSeason(dir: string | undefined): number | null {
  const parts = (dir ?? "")
    .split(/[\\/]+/)
    .filter(Boolean)
    .reverse();
  for (const p of parts) {
    const m = /^(?:season|series|s)[\s._-]*0*(\d{1,2})(?![\d])/i.exec(p);
    if (m) return Number(m[1]);
  }
  return null;
}

const EXTRA_WORD =
  /\b(?:ovas?|oads?|ovd|recap|preview|commentary|trailer|teaser|movie|film|specials?|sp|pv|cm|menu|bonus|extras?|omake|interview|season \d+)\b/i;
const EXTRA_DIR = /^(?:ova|oad|movie|film|special|sp\d*$|extra|bonus|preview|trailer|recap|omake|menu|nc|creditless)/i;

/** A file that says it isn't a regular episode ("03 Preview", "OVA/Episode 01"). `rel` is the path inside the download. */
export function looksLikeExtra(rel: string): boolean {
  const dirs = rel.split(/[\\/]/);
  const file = dirs.pop() ?? "";
  return EXTRA_WORD.test(file.replace(/[._]+/g, " ")) || dirs.some((d) => EXTRA_DIR.test(d.trim()));
}

export function identify(
  name: string,
  ctx: IdentifyContext,
  opts: {
    publishDate?: number | null;
    tvdbId?: number;
    parsed?: ParsedRelease;
    expect?: number[];
    inPack?: boolean;
    /** The file's folder inside the download (or show folder), for `inPack`: "Season 2/" limits it to season 2. */
    packDir?: string;
  } = {},
): Identification {
  const original = opts.parsed ?? parseRelease(name);
  let parsed = original;
  const lookup = (p: ParsedRelease) => {
    const found = ctx.index.lookup(p.title, p.altTitles);
    return opts.tvdbId !== undefined ? found.filter((c) => c.tvdbId === opts.tvdbId) : found;
  };
  let cands = lookup(parsed);
  // When the parsed title is unknown, two readings the parser can't settle without the library get a second try. A
  // fallback show is accepted only when its episodes confirm the reading (`confirm` says why not); otherwise the name
  // stays unknown, exactly as without the fallback, so a shorter title never pulls the release onto a decoy show.
  let confirm = null as ((r: Resolution) => string | null) | null;
  // A fallback that is only a guess from the library: its match is capped below the auto threshold (≤ 70%).
  let guess: string | null = null;
  const retry = (alt: ParsedRelease, check: (r: Resolution) => string | null, guessWhy: string | null = null) => {
    const altCands = lookup(alt);
    if (!altCands.length) return;
    parsed = alt;
    cands = altCands;
    confirm = check;
    guess = guessWhy;
  };
  // "One Piece 1050 S21E1050": the parser keeps a number before SxxEyy in the title ("Mob Psycho 100 S03E05"). Try
  // "Title" + absolute number; the resolved episode must have exactly that absolute number.
  const numbered =
    !cands.length && parsed.episodes.length === 1 && !parsed.absolute.length ? /^(.*\S)\s+(\d{1,4})$/.exec(parsed.title) : null;
  if (numbered) {
    const n = Number(numbered[2]);
    // A name whose N is also its own SxxEyy episode ("Golden Kamuy 4 S01E04") is a sequel, not an absolute number: only
    // a remapped episode (scene numbering) can prove the number.
    const season = parsed.season;
    const ep = parsed.episodes[0];
    retry({ ...parsed, title: numbered[1], absolute: [n] }, (r) =>
      r.episodes.length !== 1 || r.episodes[0].absolute !== n
        ? `${n} isn't the absolute number of ${r.label}`
        : r.episodes[0].season === season && r.episodes[0].episode === ep
          ? `"${numbered[1]} ${n}" is likely a sequel, not "${numbered[1]}" episode ${n}`
          : null,
    );
  }
  // "Show 0 - 12" with no batch word: the parser reads "Show 0", episode 12 ("Steins;Gate 0 - 05"). Try "Show",
  // episodes 0-12; the show must hold every one of them, and a human confirms it (a "Steins;Gate" with an episode 0
  // would also fit "Steins;Gate 0 - 05"). With a batch word the parser reads the range itself.
  const zero = !cands.length && !parsed.episodes.length && parsed.absolute.length === 1 ? /^(.*\S)\s+0$/.exec(parsed.title) : null;
  if (zero && parsed.absolute[0] > 0) {
    const last = parsed.absolute[0];
    retry(
      { ...parsed, title: zero[1], absolute: Array.from({ length: last + 1 }, (_, i) => i), batch: true, fullSeason: false },
      (r) => (r.episodes.length === last + 1 ? null : `the show doesn't hold episodes 0-${last}`),
      `read as episodes 0-${last} of "${zero[1]}" because "${parsed.title}" is not a known title: confirm it by hand`,
    );
  }
  // A file inside a download already grabbed (or picked) for this show (`inPack`): pack files often name the show in a
  // way the parser can't read alone. "Taimadou Gakuen 35 Shiken Shoutai 01" (a number in the title: the parser takes
  // "Taimadou Gakuen", absolute 35) → the show's own title is cut off the name and the rest read for the episode.
  // "01 - Starting Potential", "[Group] 01 - Title", "Episode 01 - Title" and "S02E01 - Title" (no show name at all) →
  // that episode, only when the grab's episodes are known (`expect`).
  // Never for search results or RSS: there a name without the show's title must not match. The episode must be one the
  // grab is for, never a creditless opening/ending, and in a season folder ("Season 2/01 - x.mkv") of that season: a
  // multi-season pack's "01" is not season 1's episode 1.
  if (!cands.length && opts.inPack && opts.tvdbId !== undefined && !original.creditless) {
    const titles = ctx.index.titlesFor(opts.tvdbId).sort((a, b) => b.length - a.length);
    const dirSeason = folderSeason(opts.packDir);
    const check = (r: Resolution) =>
      !r.episodes.length
        ? "no episode number after the show's title"
        : opts.expect?.length && !r.episodes.every((e) => opts.expect!.includes(e.id))
          ? `${r.label} isn't one of the episodes this download is for`
          : dirSeason !== null && r.episodes.some((e) => e.season !== dirSeason)
            ? `${r.label} isn't in season ${dirSeason}, the season its folder names`
            : null;
    const stripped = titles.map((t) => [t, withoutTitle(name, t)] as const).find(([, rest]) => rest !== null);
    const stem = name.replace(/\.[a-z0-9]{2,4}$/i, "");
    // "07.5" (a recap), "01 & 02" and names that call themselves an extra are left for the user.
    const plain = (end: number) =>
      !/^(?:\.\d(?!\d)|\s*[&+,]\s*(?:e|ep|episode)?\s*\d)/i.test(stem.slice(end)) && !looksLikeExtra(`${opts.packDir ?? "."}/${stem}`);
    const bareM = /^((?:\s*\[[^\]]*\])*)\s*(\d{1,3})(?:v\d)?(?=$|[\s._-])/.exec(stem);
    // After a group tag the number must be set apart ("[G] 01 - Title"): "[G] 5 Centimeters" is a title.
    const tagged = !!bareM?.[1];
    const bare = bareM && plain(bareM[0].length) && (!tagged || /^\s*(?:$|[-[(])/.test(stem.slice(bareM[0].length))) ? bareM[2] : null;
    // The parser found the number itself and no title around it. An "OVA 01" or "PV 01" is not regular episode 1, and the
    // number must stand on its own at the start: a scrambled name ("e7e0a4d78cec...") is not episode 7.
    const untitledM = original.title
      ? null
      : /^(?:\s*\[[^\]]*\])*\s*(?:s\d{1,2}[\s._-]*e\d{1,3}(?:-?e\d{1,3})*|(?:episode|ep|e)[\s._-]*\d{1,3})(?:v\d)?(?=$|[\s._-])/i.exec(
          stem,
        );
    const untitled =
      !!untitledM &&
      plain(untitledM[0].length) &&
      ((original.season !== null && original.episodes.length > 0) || (original.absolute.length === 1 && !original.special));
    // Without the show's name nothing says whether "13" counts from season 1: it must be the season's own number.
    const checkNumber = (n: number) => (r: Resolution) =>
      check(r) ??
      (r.episodes.length === 1 && r.episodes[0].episode === n ? null : `${n} may count from the first season (${r.label}): can't tell`);
    if (stripped) {
      const alt = parseRelease(`Title${stripped[1]}`);
      if (!alt.creditless) retry({ ...alt, title: stripped[0], altTitles: [] }, check);
    } else if (untitled && opts.expect?.length && titles.length) {
      retry(
        { ...original, title: ctx.index.library(opts.tvdbId)?.title ?? titles[0], altTitles: [] },
        original.season === null ? checkNumber(original.absolute[0]) : check,
      );
    } else if (bare && opts.expect?.length && titles.length && !original.episodes.length && !original.absolute.length) {
      const alt = parseRelease(`Title - ${bare}`);
      retry(
        { ...alt, title: ctx.index.library(opts.tvdbId)?.title ?? titles[0], altTitles: [] },
        tagged ? checkNumber(Number(bare)) : check,
      );
    }
  }
  const others = cands
    .slice(1)
    .map((c) => ({ tvdbId: c.tvdbId, title: ctx.index.library(c.tvdbId)?.title ?? c.matchedTitle, score: c.score }));
  if (!cands.length)
    return {
      parsed,
      candidate: null,
      resolution: null,
      others,
      summary: `"${parsed.title}" is not a known title${opts.tvdbId !== undefined ? " for this show" : ""}`,
    };
  // Try candidates in order; the first that resolves wins (a library show that can't hold the episode loses to one that can).
  let first: { c: Candidate; r: Resolution } | null = null;
  for (const c of cands.slice(0, 4)) {
    let r = resolveRelease(parsed, c, ctx.episodesFor(c.tvdbId), {
      entries: ctx.entriesFor?.(c.tvdbId) ?? ctx.index.entriesFor(c.tvdbId),
      rules: ctx.rulesFor?.(c.tvdbId),
      publishDate: opts.publishDate ?? null,
      now: ctx.now,
      expect: opts.expect,
    });
    const notConfirmed = confirm && r.ok ? confirm(r) : null;
    if (notConfirmed) r = { ...r, ok: false, why: [...r.why, notConfirmed] };
    else if (guess && r.ok) r = { ...r, confidence: Math.min(r.confidence, Math.round(c.score * 0.7)), why: [...r.why, guess] };
    first ??= { c, r };
    if (r.ok) {
      const title = ctx.index.library(c.tvdbId)?.title ?? c.matchedTitle;
      return {
        parsed,
        candidate: c,
        resolution: r,
        others: others.filter((o) => o.tvdbId !== c.tvdbId),
        summary: `${title} ${r.label} (${r.confidence}%)`,
      };
    }
  }
  // The fallback found no show that confirms the number: the name stays unknown, as without it.
  if (confirm)
    return {
      parsed: original,
      candidate: null,
      resolution: null,
      others: [],
      summary: `"${original.title}" is not a known title${opts.tvdbId !== undefined ? " for this show" : ""}`,
    };
  const title = ctx.index.library(first!.c.tvdbId)?.title ?? first!.c.matchedTitle;
  return { parsed, candidate: first!.c, resolution: first!.r, others, summary: `${title}: ${first!.r.why.at(-1)}` };
}
