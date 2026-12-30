/**
 * One subtitle track without a language tag (every old HorribleSubs file): counted as English only when the release's
 * group is known for English subtitles and nothing says otherwise. 34 Hunter x Hunter episodes in a row were rejected and
 * blocklisted on the user's server for this (2026-12-29).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseRelease } from "../server/core/parser.js";
import { trackLang } from "../server/core/langs.js";
import { untaggedSubLang, type ProbeResult } from "../server/grabs/verify.js";

const file = (p: Partial<ProbeResult> = {}): ProbeResult => ({
  subs: [],
  audio: [],
  durationSec: 1440,
  sidecars: [],
  untagged: 1,
  untaggedFull: 1,
  forced: [],
  ...p,
});
const HS = "[HorribleSubs] Hunter X Hunter  - 88 [1080p].mkv";
const lang = (release: string, p: Partial<ProbeResult> = {}, want = ["en"]) => untaggedSubLang(file(p), parseRelease(release), want);

test("the real HorribleSubs file counts as English", () => assert.equal(lang(HS), "en"));

test("anything that leaves doubt keeps the strict check", () => {
  assert.equal(lang("[NobodyKnows] Hunter X Hunter - 88 [1080p].mkv"), null, "unknown group");
  assert.equal(lang("Hunter X Hunter - 88 [1080p].mkv"), null, "no group");
  assert.equal(lang(HS, { untagged: 2, untaggedFull: 2 }), null, "two tracks: which one?");
  assert.equal(lang(HS, { untaggedFull: 0 }), null, "an untagged signs/forced track");
  assert.equal(lang(HS, { untaggedFull: undefined }), null, "a probe that didn't say");
  assert.equal(lang(HS, { subs: ["es"] }), null, "a tagged Spanish track next to it");
  assert.equal(lang(HS, { forced: ["en"] }), null, "a tagged English signs track next to it");
  assert.equal(lang(HS, { untagged: 0, untaggedFull: 0 }), null, "no subtitles at all");
  assert.equal(lang(HS, {}, ["de"]), null, "the profile wants German");
  assert.equal(lang("[HorribleSubs] Show - 01 [English Dub][1080p].mkv"), null, "a dub: often signs only");
  assert.equal(lang("[Judas] Show - 01 [ITA][1080p].mkv"), null, "another language in the name");
  assert.equal(lang(HS, { audio: ["en"] }), null, "no Japanese audio");
  assert.equal(lang(HS, { audio: ["ja"] }), "en", "Japanese audio fits");
  assert.equal(lang("[Erai-raws] Show - 01 [1080p][Multiple Subtitle].mkv"), null, "Multi-Subs should be tagged");
});

test("track languages: codes, names in the language field, any letter case, then the title", () => {
  // Real tags of an old .ogm ("Tenchi Muyou! - 03 [zx]"): rejected as "no language tag" on 2026-12-30.
  assert.equal(trackLang({ LANGUAGE: "English" }), "en");
  assert.equal(trackLang({ LANGUAGE: "Japanese" }), "ja");
  assert.equal(trackLang({ LANGUAGE: "Deutsch" }), "de");
  assert.equal(trackLang({ language: "eng", title: "Deutsch" }), "en", "the language field wins");
  assert.equal(trackLang({ language: "und", title: "English (Full)" }), "en");
  assert.equal(trackLang({ title: "Spanish" }), "es");
  for (const none of [undefined, {}, { language: "und" }, { language: "" }]) assert.ok(["und", null, ""].includes(trackLang(none)));
});
