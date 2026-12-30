#!/usr/bin/env node
/**
 * Builds the offline catalog for the Grateful Dead player.
 *
 * Source: Relisten (api.relisten.net), which mirrors the Internet Archive's
 * Live Music Archive and jerrygarcia.com setlists. Audio streams from archive.org.
 *
 * Outputs:
 *   public/data/catalog.json   - every show (compact summary)
 *   public/data/shows/<date>.json - setlists + sources for one show
 *   public/data/songs.json     - song -> performances index
 *   public/data/meta.json      - build metadata
 *
 * Raw API responses are cached in .cache/ so rebuilds are cheap and resumable.
 */

import { mkdir, readFile, writeFile, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const CACHE = path.join(ROOT, ".cache", "relisten");
const DATA = path.join(ROOT, "public", "data");
const SHOWS_DIR = path.join(DATA, "shows");

const API = "https://api.relisten.net/api/v2/artists/grateful-dead";
const YEARS = Array.from({ length: 1995 - 1965 + 1 }, (_, i) => 1965 + i);
const CONCURRENCY = 7;
const TIMEOUT_MS = 45000;

const SEGUE_RE = /\s*(?:-{0,2}>|→|›)\s*/;
const TRAILING_SEGUE_RE = /\s*(?:-{0,2}>|→|›)\s*$/;

/** Strip track numbers, show ids, "Encore:"/"Filler -" prefixes. */
function cleanTrackTitle(raw) {
  let s = clean(raw);
  s = s.replace(/^\(x\)\s*/i, "");
  s = s.replace(/^[\/.]+\s*/, "");
  s = s.replace(/^\d{1,2}:\d{2}(?::\d{2})?\]\s*/, "");
  s = s.replace(/^\d{2}[\s.\-–—)]+/, "");
  s = s.replace(/^\d{1,2}\s*[-–—.)]\s+/, "");
  s = s.replace(/^gd\d{2}[-.]\d{2}[-.]\d{2}[a-z]?\s+/i, "");
  s = s.replace(/^0\d[\s.\-–—)]+/, "");
  s = s.replace(/^encore\s*[:\-–—]\s*/i, "");
  s = s.replace(/^filler\s*[-–—:]\s*/i, "");
  s = s.replace(/\\>/g, " > ");
  s = s.replace(SEGUE_RE, " > ");
  s = s.replace(/\s*\/\/+\s*/g, " / ");
  s = s.replace(/^(?:\/\s*)+/, "");
  s = s.replace(/\s*\/\s*$/, "");
  s = s.replace(/\(\s*\d+[.:]\d+\s*\)\s*$/g, "");
  s = s.replace(/\s*\*{2,}\(.*\)\s*$/g, "");
  return s.replace(TRAILING_SEGUE_RE, "").replace(/\s+/g, " ").trim();
}

// ---------------------------------------------------------------- utilities

async function ensureDirs() {
  for (const dir of [CACHE, DATA, SHOWS_DIR]) await mkdir(dir, { recursive: true });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJSON(url, cacheFile) {
  if (cacheFile && existsSync(cacheFile)) {
    try {
      return JSON.parse(await readFile(cacheFile, "utf8"));
    } catch {
      /* fall through to network */
    }
  }
  let lastErr;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
      const res = await fetch(url, {
        signal: ctrl.signal,
        headers: { "User-Agent": "gd-player-indexer/1.0 (personal project)" },
      });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      const json = await res.json();
      if (cacheFile) await writeFile(cacheFile, JSON.stringify(json));
      return json;
    } catch (err) {
      lastErr = err;
      await sleep(400 * 2 ** attempt + Math.random() * 300);
    }
  }
  throw lastErr;
}

/** Run tasks with a fixed concurrency, preserving order in results. */
async function pool(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  let done = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const i = cursor++;
      if (i >= items.length) return;
      results[i] = await worker(items[i], i);
      done++;
      if (done % 100 === 0 || done === items.length) {
        process.stdout.write(`\r  fetched ${done}/${items.length} shows`);
      }
    }
  });
  await Promise.all(runners);
  process.stdout.write("\n");
  return results;
}

const clean = (s) => (typeof s === "string" ? s.trim().replace(/\s+/g, " ") : "");

function ymd(value) {
  return String(value || "").slice(0, 10);
}

/** "Ithaca, NY, USA" -> { city, region, country } */
function parseLocation(location) {
  const parts = clean(location)
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return { city: "", region: "", country: "" };
  if (parts.length === 1) return { city: parts[0], region: "", country: "" };
  if (parts.length === 2) return { city: parts[0], region: parts[1], country: "" };
  return {
    city: parts.slice(0, -2).join(", "),
    region: parts[parts.length - 2],
    country: parts[parts.length - 1],
  };
}

// ---------------------------------------------------------------- song index
// Relisten's canonical /songs list anchors the index; raw setlist titles are
// cleaned, alias-merged and fuzzy-matched onto those anchors so variants like
// "Scarlet Begonias*" or "s2t02 Scarlet Begonias" collapse into one song.

const normText = (s) =>
  String(s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[’‘`´]/g, "'");

function cleanSongTitle(raw) {
  let s = normText(raw).replace(/\\(?=['’`?*()])/g, "").replace(/_/g, " ").replace(/\s+/g, " ").trim();
  // "Don?t" -> "Don't"
  s = s.replace(/([A-Za-z])\?([A-Za-z])/g, "$1'$2");
  // prefixes: s2t02, t01, 03, Encore:, Filler, Set N:, timestamps
  for (let i = 0; i < 3; i++) {
    const before = s;
    s = s.replace(/^s\d+\s+t\d+\s+/i, "");
    s = s.replace(/^t\d{1,2}\s+(?=[A-Za-z])/i, "");
    s = s.replace(/^(?:s\d+t\d+|d\d+t\d+|disc\s*\d+\s*track\s*\d+)\s*[:.\-]?\s*/i, "");
    s = s.replace(/^enc\b\.?\s*[:\-]?\s+/i, "");
    s = s.replace(/^\d{1,2}:\d{2}(?::\d{2})?\s*/, "");
    s = s.replace(/^\d{1,2}\s*[.)\-–—:]\s*/, "");
    s = s.replace(/^\d{1,2}\s+(?=[A-Za-z])/, "");
    s = s.replace(/^(?:encore|e)\s*[:\-–—]\s*/i, "");
    s = s.replace(/^encore\s+(?=[A-Za-z])/i, "");
    s = s.replace(/^filler(?:\s+(?:from\s+)?set\s+\d+)?\s*[:\-–—]\s*/i, "");
    s = s.replace(/^set\s*\d+\s*[:\-–—]\s*/i, "");
    s = s.replace(/^\[[^\]]*\]\s*/, "");
    s = s.replace(/^[•*\-–—~]+\s*/, "");
    if (s === before) break;
  }
  // trailing notes in brackets/parens
  const NOTE_RE =
    /^(?:\d{1,2}:\d{2}(?::\d{2})?|\d+|encore.*|take\s*\d+|rehearsal(?:\s*\d+)?|fragment(?:\s*\d+)?|jam|tease|aud|sbd|patch|cut|fades?\s*(?:in|out)?|notes?|false start|live|bonus|track\s*\d+|#\d+|.*\btakes?\b.*|.*\binstr.*|.*\bversions?\b.*|.*\bmultiples?\b.*|.*\bpartial\b.*|.*\brehearsal\b.*|.*\bfragment\b.*|.*\bpatch\b.*|.*\baborted\b.*)$/i;
  for (let i = 0; i < 3; i++) {
    const m = s.match(/\s*[\[(]([^\[\]()]*)[\])]\s*$/);
    if (m && NOTE_RE.test(m[1].trim())) s = s.slice(0, m.index);
    else break;
  }
  const tailOpen = s.match(/\s*[\[(]([^\[\]()]*)$/);
  if (tailOpen && NOTE_RE.test(tailOpen[1].trim())) s = s.slice(0, tailOpen.index);
  s = s.replace(/[\s*~+\\/>→»›.,;:#\-–—]+$/g, "");
  s = s.replace(/^[\s"'`.,;:#\-–—]+/g, "");
  return s.replace(/\s+/g, " ").trim();
}

const SONG_JUNK_RE = new RegExp(
  [
    "^tuning\\b",
    "^crowd\\b",
    "\\btuning\\b.*(?:crowd|banter)",
    "^(?:crowd\\s*[&/]\\s*)?tuning\\b",
    "^encore break\\b",
    "^set break\\b",
    "^banter\\b",
    "\\bbanter\\b.*(?:tuning|crowd)",
    "^stage (?:banter|talk|announcements?)\\b",
    "^(?:introduction|intro)$",
    "^(?:jam|drums?|drumz|space)$",
    "^(?:drums?|space)\\s*(?:[/>&-]|\\bto\\b)\\s*(?:drums?|space)\\b",
    "\\bjam\\b",
    "\\btease\\b",
    "\\bsoundcheck\\b",
    "\\brehearsal\\b",
    "\\brehersal\\b",
    "^take a step back$",
    "^dead air$",
    "^technical difficulties$",
    "^(?:discussion|talk|check|test|tune ?up|tuning|crowd noise)$",
    "^(?:track|marker)\\s*\\d+$",
    "^\\(?fade (?:in|out)\\)?$",
    "^seastones\\b",
    "^unknown (?:title|blues)$",
    "\\bfalse start$",
    "\\btuning\\b",
    "\\btunig\\b",
    "\\btunning\\b",
    "\\bnoodl",
    "\\binterview",
    "\\bannouncement",
    "\\bapplause",
    "\\bintroduction\\b",
    "\\bintro\\b",
    "\\boutro\\b",
    "\\bstage talk\\b",
    "\\bstage preparations\\b",
    "\\bchatter\\b",
    "\\bdiscussion\\b",
    "\\btalk\\b",
    "\\bstory$",
    "\\brap\\b",
    "\\bbreak$",
    "\\bsolo\\b",
    "\\binstrumental\\b",
    "\\bexplains\\b",
    "\\brehears",
    "\\bsound collage\\b",
    "\\bradio\\b",
    "\\bequipment\\b",
    "\\bmic\\b",
    "\\bplayback\\b",
    "\\bvocals?\\b",
    "\\bencore call\\b",
    "\\bmidnight countdown\\b",
    "\\bstage\\b",
    "\\btape\\b",
    "\\bchanging\\b",
    "\\bchanges\\b",
    "\\bjam session\\b",
    "\\bsession\\b",
    "\\bunknown\\b",
    "\\bpartial\\b",
    "\\bpassword\\b",
    "^\\d+$",
    "^[^a-z]*$",
    "^part \\d+$",
    "\\bspace\\b",
    "\\bdrumz?\\b",
    "\\bdrummers?\\b",
    "\\brhythm devils\\b",
    "\\bjokes?\\b",
    "\\bhappy birthday\\b",
    "\\bhappy new year\\b",
    "\\bcountdown\\b",
    "\\bpre[- ]?show\\b",
    "\\btech(?:nical)?\\b",
    "\\bbroken string\\b",
    "\\baudience\\b",
    "\\bintroductions?\\b",
    "\\bdjs?\\b",
    "\\bconversation\\b",
    "\\btrivia\\b",
    "\\bwavy gravy\\b",
    "\\bfranken\\b",
    "\\bhamza\\b",
    "\\bchant\\b",
    "\\brant\\b",
    "\\bsetting\\b",
    "\\btransition\\b",
    "\\bfull song\\b",
    "\\bwe want phil\\b",
    "\\bcrowd\\b",
    "\\bcrowd_",
    "\\bjam_",
    "\\bend of\\b",
    "^told$",
    "^ellis$",
    "^part \\d+$",
    "^s\\.+pace$",
  ].join("|"),
  "i"
);
const ALLOW_SONG_JUNK = new Set(["spanish jam", "mind left body jam", "jam"]);

function songKey(s) {
  return normText(s)
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’`]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function isSongJunk(t) {
  const k = songKey(t);
  if (ALLOW_SONG_JUNK.has(k)) return k === "jam";
  return SONG_JUNK_RE.test(t);
}

// Common setlist misspellings / shorthands -> canonical song key.
const SONG_ALIASES = new Map(
  Object.entries({
    "playin in the band": "playing in the band",
    "playin in the band reprise": "playing in the band reprise",
    "st stephen": "saint stephen",
    "promised land": "the promised land",
    "minglewood blues": "new minglewood blues",
    "minglewood": "new minglewood blues",
    "lovelight": "turn on your lovelight",
    "turn on your love light": "turn on your lovelight",
    "cold rain snow": "cold rain and snow",
    "aiko aiko": "iko iko",
    "ai ko aiko": "iko iko",
    "women are smarter": "man smart woman smarter",
    "man smart women smarter": "man smart woman smarter",
    "lazy lightnin": "lazy lightning",
    "smokestack lightnin": "smokestack lightning",
    "goin down the road feelin bad": "goin down the road feeling bad",
    "going down the road feeling bad": "goin down the road feeling bad",
    "going down the road feelin bad": "goin down the road feeling bad",
    "throwin stones": "throwing stones",
    "sitting on top of the world": "sittin on top of the world",
    "top of the world": "sittin on top of the world",
    "the days between": "days between",
    "us blues": "u s blues",
    "cc rider": "c c rider",
    "see see rider": "c c rider",
    "corrina": "corinna",
    "bobby mcgee": "me and bobby mcgee",
    "me bobby mcgee": "me and bobby mcgee",
    "me my uncle": "me and my uncle",
    "all over now": "its all over now",
    "all over now baby blue": "its all over now baby blue",
    "mississippi half step": "mississippi half step uptown toodeloo",
    "terrapin": "terrapin station",
    "king bee": "im a king bee",
    "birdsong": "bird song",
    "good morning little schoolgirl": "good morning little school girl",
    "that s it for the other one": "the other one",
    "thats it for the other one": "the other one",
    "st of circumstance": "saint of circumstance",
    "china cat": "china cat sunflower",
    "scarlet": "scarlet begonias",
    "fire": "fire on the mountain",
    "weather report suite": "weather report suite part 1",
    "hurts me too": "it hurts me too",
    "eleven": "the eleven",
    "uncle john s band": "uncle johns band",
    "dancing in the streets": "dancin in the street",
    "dancing in the street": "dancin in the street",
    "wheel": "the wheel",
    "other one": "the other one",
    "satisfaction": "i cant get no satisfaction",
    "brother esau": "my brother esau",
    "masterpiece": "when i paint my masterpiece",
    "help": "help on the way",
    "slip": "slipknot",
    "music never stopped": "the music never stopped",
    "we bid you goodnight": "and we bid you good night",
    "playin reprise": "playing in the band reprise",
    "playing reprise": "playing in the band reprise",
    "day job": "keep your day job",
    "wrs prelude": "weather report suite prelude",
    "wrs part 1": "weather report suite part 1",
    "baby blue": "its all over now baby blue",
    "memphis blues": "stuck inside of mobile with the memphis blues again",
    "tom thumb blues": "just like tom thumbs blues",
    "tom thumbs blues": "just like tom thumbs blues",
    "last time": "the last time",
    "red rooster": "little red rooster",
    "woman smarter": "man smart woman smarter",
    "women smarter": "man smart woman smarter",
    "woman are smarter": "man smart woman smarter",
    "man smart women are smarter": "man smart woman smarter",
    "aiko": "iko iko",
    "quinn the eskimo": "the mighty quinn quinn the eskimo",
    "watchtower": "all along the watchtower",
    "same thing": "the same thing",
    "rubin and cherise": "reuben and cherise",
    "ruben and cherise": "reuben and cherise",
    "mathilda": "matilda matilda",
    "schoolgirl": "good morning little school girl",
    "me and bobbie mcgee": "me and bobby mcgee",
    "me and my bobby mcgee": "me and bobby mcgee",
    "gdtrfb": "goin down the road feeling bad",
    "nfa": "not fade away",
    "nfa chant": "not fade away",
    "not fade away reprise": "not fade away",
    "biodtl": "beat it on down the line",
    "tleo": "they love each other",
    "gset": "greatest story ever told",
    "stronger than dirt": "stronger than dirt or milkin the turkey",
    "milking the turkey": "stronger than dirt or milkin the turkey",
    "finiculi finicula": "funiculi funicula",
    "new new minglewood blues": "new minglewood blues",
    "cryptical reprise": "cryptical envelopment",
    "cryptical envelopment reprise": "cryptical envelopment",
    "eyes": "eyes of the world",
    "rider": "i know you rider",
    "rat": "wharf rat",
    "two souls in communion": "the stranger two souls in communion",
    "mister charlie": "mr charlie",
    "ive been around this world": "ive been all around this world",
    "all around this world": "ive been all around this world",
    "i ve been around this world": "ive been all around this world",
    "uncle johns band reprise": "uncle johns band",
    "good morning lil school girl": "good morning little school girl",
    "school girl": "good morning little school girl",
    "ain t no lie": "oh babe it aint no lie",
    "aint no lie": "oh babe it aint no lie",
    "fotd": "friend of the devil",
    "sugar mag": "sugar magnolia",
    "dew": "morning dew",
    "sat night": "one more saturday night",
    "saturday night": "one more saturday night",
    "west la": "west l a fadeaway",
    "m and m uncle": "me and my uncle",
    "a and a": "around and around",
    "imhbtr": "it must have been the roses",
    "big rxr blues": "big railroad blues",
    "my brother easu": "my brother esau",
    "prelude": "weather report suite prelude",
    "king solomon s marbles": "king solomons marbles",
    "deep elementary blues": "deep elem blues",
    "louisana lady": "louisiana lady",
    "honky tonk woman": "honky tonk women",
    "working mans blues": "workin man blues",
    "working man blues": "workin man blues",
    "watcha gonna do": "whatcha gonna do",
    "one kind favor see that my grave is kept clean": "one kind favor",
    "encore us blues": "u s blues",
    "weather report suite part one": "weather report suite part 1",
    "caution do not stop on the tracks": "caution do not stop on tracks",
    "workingmans blues": "workin man blues",
    "workingman s blues": "workin man blues",
    "big railraod blues": "big railroad blues",
    "blue suade shoes": "blue suede shoes",
    "row jimmy row": "row jimmy",
    "mississippi halfstep": "mississippi half step uptown toodeloo",
    "mississippi half step uptown toodleloo": "mississippi half step uptown toodeloo",
    "quinn the eskimo the mighty quinn": "the mighty quinn quinn the eskimo",
    "mighty quinn": "the mighty quinn quinn the eskimo",
    "stuck in mobile with the memphis blues again": "stuck inside of mobile with the memphis blues again",
    "the memphis blues again": "stuck inside of mobile with the memphis blues again",
    "we can run but we cant hide": "we can run",
    "all too much": "its all too much",
    "half step": "mississippi half step uptown toodeloo",
    "miracle": "i need a miracle",
    "babe it aint no lie": "oh babe it aint no lie",
    "sugarree": "sugar magnolia",
    "easy anserws": "easy answers",
    "the women are smarter": "man smart woman smarter",
    "this could be the last time": "the last time",
    "playin": "playing in the band",
    "we bid you good night": "and we bid you good night",
  })
);

// Preferred display spellings from the canonical list.
const SONG_DISPLAY = {
  "days between": "Days Between",
  "playing in the band": "Playing In The Band",
  "good lovin": "Good Lovin'",
  "new minglewood blues": "New Minglewood Blues",
  "corinna": "Corrina",
  "c c rider": "C.C. Rider",
  "u s blues": "U.S. Blues",
  "jack a roe": "Jack-A-Roe",
  "peggy o": "Peggy-O",
  "its all over now baby blue": "It's All Over Now, Baby Blue",
  "its all over now": "It's All Over Now",
  "dont ease me in": "Don't Ease Me In",
  "hes gone": "He's Gone",
  "im a king bee": "I'm A King Bee",
  "keep your day job": "Keep Your Day Job",
  "playing in the band reprise": "Playing In The Band Reprise",
};

function songLevenshtein(a, b) {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  if (!m || !n) return m || n;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  let cur = new Array(n + 1);
  for (let i = 1; i <= m; i++) {
    cur[0] = i;
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    [prev, cur] = [cur, prev];
  }
  return prev[n];
}

function songSimilarity(a, b) {
  const x = a.replace(/ /g, "");
  const y = b.replace(/ /g, "");
  return 1 - songLevenshtein(x, y) / Math.max(x.length, y.length);
}

function mostCommonTitle(titles) {
  return [...titles.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
}

// Anchors derived from Relisten's canonical song list (deduped by key).
function buildSongAnchors(canonicalSongs) {
  const anchorMap = new Map();
  for (const s of canonicalSongs || []) {
    const name = normText(s.name).replace(/\s*\(\d+\)\s*$/, "").trim();
    if (!name || isSongJunk(name)) continue;
    const k0 = songKey(name);
    const weight = Number(s.shows_played_at) || 0;
    let a = anchorMap.get(k0);
    if (!a) anchorMap.set(k0, (a = { key: k0, names: new Map(), weight: 0 }));
    a.names.set(name, (a.names.get(name) || 0) + weight);
    a.weight += weight;
  }
  const anchors = new Map();
  for (const [k0, a] of anchorMap) {
    const k = SONG_ALIASES.get(k0) || k0;
    const cur = anchors.get(k);
    if (!cur) {
      anchors.set(k, { key: k, names: new Map(a.names), weight: a.weight });
    } else {
      cur.weight += a.weight;
      for (const [n, w] of a.names) cur.names.set(n, (cur.names.get(n) || 0) + w);
    }
  }
  for (const a of anchors.values()) {
    a.name = [...a.names.entries()].sort((x, y) => y[1] - x[1] || y[0].length - x[0].length)[0][0];
    if (SONG_DISPLAY[a.key]) a.name = SONG_DISPLAY[a.key];
  }
  return anchors;
}

// Unmatched leftovers: reject stage chatter, fragments and obvious noise.
const SONG_REJECT_UNRESOLVED =
  /\b(babbs|ken|phil and|phil and billy|brent and|weir and|drums?|drumz|talking|commentary|commercials?|banter|step back|update|trivia|matrix|station|reel|acoustic|electric|guitar|piano|tmp|proto|snippet|falls apart|call|step|music|jones|peter|black|band|playing in the|tru|ckin|spa|ce|dru|ums|ms|dr|sapce|s p a c e|tuneing|beam|walk on|fade|continued|william tell|source|space|sugarree|stranger|dark star theme|equinox|hand jive|hamstrung)\b/i;

function buildSongIndex(shows, canonicalSongs) {
  const anchors = buildSongAnchors(canonicalSongs);
  const anchorList = [...anchors.values()];
  const anchorByKey = anchors;

  // Split every setlist track into song parts (medleys) and aggregate raw titles.
  const rawTracks = [];
  for (const show of shows) {
    show.sets.forEach((set, si) => {
      (set.tracks || []).forEach((track, ti) => {
        const parts = String(track.t || "")
          .split(/\s*(?:-{0,2}>|→|›|\/)\s*/)
          .map((p) => cleanSongTitle(p))
          .filter(Boolean);
        if (parts.length) rawTracks.push({ parts, date: show.date, si, ti });
      });
    });
  }

  const classifyTitle = (title) => {
    if (!title) return null;
    const k0 = songKey(title);
    if (!k0) return null;
    if (isSongJunk(title)) return { junk: true };
    if (anchorByKey.has(k0)) return { anchor: k0 };
    if (SONG_ALIASES.has(k0)) {
      const t = SONG_ALIASES.get(k0);
      return anchorByKey.has(t) ? { anchor: t } : { key: t };
    }
    return { key: k0 };
  };

  const titleAgg = new Map(); // key -> { key, titles: Map, count, anchor }
  for (const rt of rawTracks) {
    for (const title of rt.parts) {
      const c = classifyTitle(title);
      if (!c || c.junk) continue;
      const k = c.key || c.anchor;
      let a = titleAgg.get(k);
      if (!a) titleAgg.set(k, (a = { key: k, titles: new Map(), count: 0, anchor: c.anchor || null }));
      a.titles.set(title, (a.titles.get(title) || 0) + 1);
      a.count++;
    }
  }

  // Start with every canonical anchor, then resolve unmatched variants.
  const finalMap = new Map(); // finalKey -> { name, keys:Set, weight, anchor }
  for (const a of anchors.values()) {
    finalMap.set(a.key, { name: a.name, keys: new Set([a.key]), weight: a.weight, anchor: true });
  }

  let merged = 0;
  const unresolved = [];
  for (const [k, info] of titleAgg) {
    if (info.anchor) continue;
    let best = null;
    let bestSim = 0;
    for (const a of anchorList) {
      if (Math.abs(a.key.length - k.length) > 12) continue;
      const s = songSimilarity(k, a.key);
      if (s > bestSim) {
        bestSim = s;
        best = a;
      }
    }
    let target = null;
    if (best && bestSim >= 0.9) {
      target = best.key;
    } else if (k.length >= 5 && info.count <= 60) {
      // Unique prefix of an anchor ("scarlet begonias" -> "scarlet begonias > ...").
      const cands = anchorList.filter((a) => a.key.startsWith(k + " "));
      if (cands.length === 1) target = cands[0].key;
    }
    if (target) {
      finalMap.get(target).keys.add(k);
      merged++;
    } else unresolved.push({ k, info });
  }

  // Leftover real songs not in Relisten's list become their own entries.
  for (const { k, info } of unresolved) {
    if (info.count < 2) continue;
    const name = mostCommonTitle(info.titles);
    if (name.length > 48 || name.length < 4) continue;
    if (/[()[\]{}"?:;|]/.test(name) || / - /.test(name) || /\.\./.test(name)) continue;
    if (/ \d{2,}$/.test(name) || /, [A-Z]{2}$/.test(name) || /^part \d+$/i.test(k) || /\bpart \d+$/i.test(k)) continue;
    if (SONG_REJECT_UNRESOLVED.test(k)) continue;
    if (k === "the" || k === "black" || k === "peter" || k === "jones" || k === "china" || k === "miracle" || k === "half step") continue;
    finalMap.set("x:" + k, { name, keys: new Set([k]), weight: 0, anchor: false });
  }

  // Build play lists (date, setIndex, trackIndex) via key -> final entry.
  const songs = new Map();
  const keyToFinal = new Map();
  for (const [fk, fm] of finalMap) {
    songs.set(fk, { name: fm.name, plays: [], anchor: fm.anchor });
    for (const k of fm.keys) keyToFinal.set(k, fk);
  }
  for (const rt of rawTracks) {
    for (const title of rt.parts) {
      const c = classifyTitle(title);
      if (!c || c.junk) continue;
      const fk = keyToFinal.get(c.key || c.anchor);
      if (!fk) continue;
      songs.get(fk).plays.push([rt.date, rt.si, rt.ti]);
    }
  }

  const out = {};
  const usedNames = new Set();
  for (const s of [...songs.values()].sort((a, b) => a.name.localeCompare(b.name))) {
    const seen = new Set();
    const plays = [];
    for (const p of s.plays) {
      const sig = p.join("|");
      if (seen.has(sig)) continue;
      seen.add(sig);
      plays.push(p);
    }
    if (!plays.length) continue;
    let name = s.name;
    if (usedNames.has(name)) {
      let n = 2;
      while (usedNames.has(`${name} (${n})`)) n++;
      name = `${name} (${n})`;
    }
    usedNames.add(name);
    out[name] = plays;
  }
  return { songs: out, anchors: anchors.size, merged };
}

// ---------------------------------------------------------------- extraction

const DERIVATIVE_MP3_RE = /^(.*)_(?:vbr|\d+kb)\.mp3$/i;

/**
 * Relisten sometimes lists both archive.org derivatives of the same track
 * (e.g. "song_vbr.mp3" and "song.mp3") as separate tracks. Drop the derivative
 * copy when the plain file exists, otherwise shows play every song twice.
 */
function dedupeTracks(sets) {
  const files = new Set();
  for (const set of sets || []) {
    for (const t of set.tracks || []) {
      const url = String(t.mp3_url || "");
      if (url) files.add(decodeURIComponent(url.split("/").pop() || ""));
    }
  }
  const keep = (t) => {
    const url = String(t.mp3_url || "");
    const file = url ? decodeURIComponent(url.split("/").pop() || "") : "";
    const m = file.match(DERIVATIVE_MP3_RE);
    return !(m && files.has(`${m[1]}.mp3`));
  };
  return (sets || []).map((set) => ({
    ...set,
    tracks: (set.tracks || []).filter(keep),
  }));
}

function extractSets(sources) {
  // Prefer a soundboard with the most complete setlist.
  const candidates = sources
    .filter((s) => Array.isArray(s.sets) && s.sets.some((set) => set.tracks?.length))
    .sort((a, b) => {
      const sbd = Number(b.is_soundboard) - Number(a.is_soundboard);
      if (sbd) return sbd;
      const tracks = (b.sets || []).reduce((n, s) => n + (s.tracks?.length || 0), 0);
      const atracks = (a.sets || []).reduce((n, s) => n + (s.tracks?.length || 0), 0);
      if (tracks !== atracks) return tracks - atracks;
      return (b.avg_rating || 0) - (a.avg_rating || 0);
    });

  const chosen = candidates[0];
  if (!chosen) return { sourceId: null, sets: [] };

  const sets = dedupeTracks(chosen.sets).map((set, setIndex) => {
    let inEncore = !!set.is_encore;
    let inFiller = false;
    const tracks = (set.tracks || [])
      .slice()
      .sort((a, b) => (a.track_position || 0) - (b.track_position || 0))
      .map((t) => {
        const url = String(t.mp3_url || "");
        const file = url ? decodeURIComponent(url.split("/").pop() || "") : "";
        const raw = clean(t.title);
        if (/^encore\b/i.test(raw) || /^encore break$/i.test(raw)) inEncore = true;
        if (/^filler\b/i.test(raw)) inFiller = true;
        const segue = TRAILING_SEGUE_RE.test(raw);
        const title = cleanTrackTitle(raw) || "Untitled";
        const track = {
          t: title,
          d: Number(t.duration) || 0,
          f: file,
        };
        if (inEncore && !inFiller) track.e = 1;
        if (inFiller) track.x = 1; // bonus/filler track, outside the show proper
        if (segue) track.g = 1; // segues into next track
        return track;
      })
      .filter((t) => t.t);
    return {
      name: clean(set.name) || (set.is_encore ? "Encore" : `Set ${setIndex + 1}`),
      encore: !!set.is_encore,
      tracks,
    };
  });

  return { sourceId: chosen.id, sets };
}

// ---------------------------------------------------------------- main

async function main() {
  await ensureDirs();
  const t0 = Date.now();
  console.log("Grateful Dead index builder");
  console.log("---------------------------");

  // 1. Year listings
  const dates = new Set();
  const yearSummaries = [];
  for (const year of YEARS) {
    const cacheFile = path.join(CACHE, `year-${year}.json`);
    let data;
    try {
      data = await getJSON(`${API}/years/${year}`, cacheFile);
    } catch (err) {
      console.warn(`\n  ! year ${year}: ${err.message}`);
      continue;
    }
    const shows = Array.isArray(data?.shows) ? data.shows : [];
    for (const show of shows) {
      const d = ymd(show.date);
      if (d) dates.add(d);
    }
    yearSummaries.push({
      year,
      shows: shows.length,
      sources: data?.source_count ?? null,
      rating: data?.avg_rating ?? null,
    });
    process.stdout.write(`\r  years: ${year} (${shows.length} shows)   `);
  }
  process.stdout.write("\n");
  const allDates = [...dates].sort();
  console.log(`  ${allDates.length} unique show dates`);

  // 2. Show details
  console.log("  fetching show details...");
  const shows = [];
  await pool(allDates, CONCURRENCY, async (date) => {
    const cacheFile = path.join(CACHE, `show-${date}.json`);
    let raw;
    try {
      raw = await getJSON(`${API}/shows/${date}`, cacheFile);
    } catch (err) {
      console.warn(`\n  ! show ${date}: ${err.message}`);
      return null;
    }

    const venue = raw?.venue || {};
    const location = clean(venue.location);
    const loc = parseLocation(location);
    const sources = (raw?.sources || []).map((s, i) => ({
      i,
      id: s.id,
      sbd: !!s.is_soundboard,
      remaster: !!s.is_remaster,
      rating: Number(s.avg_rating) || 0,
      reviews: Number(s.num_reviews ?? s.review_count) || 0,
      taper: clean(s.taper),
      desc: clean(s.source),
      lineage: clean(s.lineage),
      identifier: clean(s.upstream_identifier),
      tracks: dedupeTracks(s.sets).reduce((n, set) => n + (set.tracks?.length || 0), 0),
    }));

    // Best source first for display.
    sources.sort(
      (a, b) =>
        Number(b.sbd) - Number(a.sbd) ||
        b.rating - a.rating ||
        b.reviews - a.reviews ||
        b.tracks - a.tracks
    );
    sources.forEach((s, i) => (s.i = i));

    const { sourceId, sets } = extractSets(raw?.sources || []);
    const chosen = sources.find((s) => s.id === sourceId);
    const trackCount = sets.reduce((n, set) => n + set.tracks.length, 0);

    const show = {
      date,
      displayDate: clean(raw?.display_date),
      venue: clean(venue.name) || "Unknown venue",
      location,
      city: loc.city,
      region: loc.region,
      country: loc.country,
      tour: clean(raw?.tour?.name || raw?.tour),
      era: clean(raw?.era?.name || raw?.era),
      rating: Number(raw?.avg_rating) || 0,
      sourceCount: Number(raw?.source_count) || sources.length,
      hasSbd: !!(raw?.has_soundboard_source || sources.some((s) => s.sbd)),
      sources,
      setSourceId: sourceId,
      setSourceIndex: chosen ? chosen.i : 0,
      sets,
    };

    shows.push(show);
    return show;
  });

  const good = shows.filter(Boolean).sort((a, b) => a.date.localeCompare(b.date));
  console.log(`  ${good.length} shows with details`);

  // 3. Per-show files + catalog
  console.log("  writing data files...");
  let written = 0;
  for (const show of good) {
    const detail = {
      date: show.date,
      venue: show.venue,
      location: show.location,
      city: show.city,
      region: show.region,
      country: show.country,
      tour: show.tour,
      era: show.era,
      rating: show.rating,
      sourceCount: show.sourceCount,
      hasSbd: show.hasSbd,
      setSourceId: show.setSourceId,
      sources: show.sources.map((s) => ({
        id: s.id,
        sbd: s.sbd,
        remaster: s.remaster,
        rating: Number(s.rating.toFixed(3)),
        reviews: s.reviews,
        taper: s.taper,
        desc: s.desc,
        lineage: s.lineage,
        identifier: s.identifier,
        tracks: s.tracks,
      })),
      sets: show.sets,
    };
    await writeFile(path.join(SHOWS_DIR, `${show.date}.json`), JSON.stringify(detail));
    written++;
    if (written % 250 === 0) process.stdout.write(`\r  wrote ${written}/${good.length} show files`);
  }
  process.stdout.write(`\r  wrote ${written}/${good.length} show files\n`);

  const catalog = {
    generated: new Date().toISOString(),
    artist: "Grateful Dead",
    count: good.length,
    years: yearSummaries,
    shows: good.map((s) => ({
      d: s.date,
      v: s.venue,
      l: s.location,
      c: s.city,
      g: s.region,
      o: s.country,
      r: Number(s.rating.toFixed(3)),
      n: s.sourceCount,
      b: s.hasSbd ? 1 : 0,
      t: s.tour,
      e: s.era,
      k: s.sets.reduce((n, set) => n + set.tracks.length, 0),
    })),
  };
  await writeFile(path.join(DATA, "catalog.json"), JSON.stringify(catalog));

  // Canonical song list (anchors for the song index; cached after first fetch).
  let canonicalSongs = [];
  try {
    canonicalSongs = await getJSON(`${API}/songs`, path.join(CACHE, "songs.json"));
  } catch (err) {
    console.warn(`  ! canonical songs list: ${err.message} (song index will be sparse)`);
  }
  if (!Array.isArray(canonicalSongs)) canonicalSongs = [];

  const built = buildSongIndex(good, canonicalSongs);
  const songIndex = built.songs;
  await writeFile(
    path.join(DATA, "songs.json"),
    JSON.stringify({ generated: catalog.generated, songs: songIndex })
  );
  console.log(
    `  song index: ${Object.keys(songIndex).length} songs from ${built.anchors} anchors (${built.merged} variants merged)`
  );

  const songCount = Object.keys(songIndex).length;
  const playCount = Object.values(songIndex).reduce((n, p) => n + p.length, 0);
  const meta = {
    generated: catalog.generated,
    shows: good.length,
    sources: good.reduce((n, s) => n + s.sources.length, 0),
    songs: songCount,
    performances: playCount,
    years: yearSummaries,
    firstShow: good[0]?.date,
    lastShow: good[good.length - 1]?.date,
  };
  await writeFile(path.join(DATA, "meta.json"), JSON.stringify(meta, null, 2));

  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(
    `  done in ${secs}s — ${good.length} shows, ${songCount} songs, ${playCount} performances`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
