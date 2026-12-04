import CryptoJS from "crypto-js";

const DEEZER_API = "https://api.deezer.com";
const SAAVN_WEB_API = "https://www.jiosaavn.com/api.php";
const YTM_SEARCH_API = "https://music.youtube.com/youtubei/v1/search?prettyPrint=false";

const PIPED_INSTANCES = [
  "https://pipedapi.kavin.rocks",
  "https://api.piped.private.coffee",
  "https://pipedapi.adminforge.de",
  "https://pipedapi.ducks.party",
  "https://piped-api.garudalinux.org"
];

const INVIDIOUS_INSTANCES = [
  "https://inv.nadeko.net",
  "https://invidious.nerdvpn.de",
  "https://invidious.jing.rocks",
  "https://iv.ggtyler.dev"
];

const BROWSER_HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36",
  "Accept": "application/json, text/plain, */*",
  "Accept-Language": "en-US,en;q=0.9"
};

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Range"
};

// Reject bootleg / slowed / reverb / fake remastered uploads
const UNOFFICIAL_REGEX = /\b(slowed|reverb|lofi|lo-fi|remastered|sped\s*up|nightcore|8d\s*audio|karaoke|instrumental\s*cover|tribute|ringtone|mashup|bass\s*boosted|unplugged\s*cover|by\s+retro|by\s+indie)\b/i;

function isOfficialTitle(title = "", artist = "") {
  if (!title) return false;
  if (UNOFFICIAL_REGEX.test(title)) return false;
  if (UNOFFICIAL_REGEX.test(artist)) return false;
  return true;
}

function jsonResponse(data, status = 200, cacheSeconds = 300) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": cacheSeconds > 0 ? `public, max-age=${cacheSeconds}` : "no-store"
    }
  });
}

function decodeHtml(str = "") {
  if (!str || typeof str !== "string") return "";
  return str
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&#039;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

async function fetchJson(url, options = {}, timeoutMs = 6500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...options,
      headers: { ...BROWSER_HEADERS, ...(options.headers || {}) },
      signal: controller.signal
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

// ============================================================================
// 1. DEEZER OFFICIAL CATALOG (100% Authentic Studio Releases & Albums)
// ============================================================================
function normalizeDeezerTrack(item, fallbackAlbum = null) {
  if (!item || !item.id) return null;
  const title = item.title || item.title_short || "Untitled";
  const artist = item.contributors?.length
    ? item.contributors.map((c) => c.name).join(", ")
    : (item.artist?.name || "Unknown Artist");

  const albumObj = item.album || fallbackAlbum || {};
  const image = (
    albumObj.cover_xl ||
    albumObj.cover_big ||
    albumObj.cover_medium ||
    item.artist?.picture_xl ||
    item.artist?.picture_big ||
    ""
  ).replace(/^http:\/\//i, "https://");

  return {
    id: `dz_${item.id}`,
    deezerId: String(item.id),
    title,
    artist,
    album: albumObj.title || "Single",
    albumId: albumObj.id ? `dz_${albumObj.id}` : "",
    year: (albumObj.release_date || item.release_date || "").slice(0, 4),
    duration: Number(item.duration || 0),
    image,
    isOfficial: true,
    needsResolve: true,
    source: "Official Studio"
  };
}

function normalizeDeezerAlbum(item, defaultArtist = "") {
  if (!item || !item.id) return null;
  const image = (item.cover_xl || item.cover_big || item.cover_medium || "").replace(/^http:\/\//i, "https://");
  return {
    id: `dz_${item.id}`,
    title: item.title || "Album",
    artist: item.artist?.name || defaultArtist || "Artist",
    year: (item.release_date || "").slice(0, 4),
    songCount: Number(item.nb_tracks || 0),
    recordType: item.record_type || "album",
    image
  };
}

async function deezerSearchTracks(q, limit = 30) {
  const data = await fetchJson(`${DEEZER_API}/search/track?q=${encodeURIComponent(q)}&limit=${limit}`);
  const list = Array.isArray(data?.data) ? data.data : [];
  return list
    .map((t) => normalizeDeezerTrack(t))
    .filter((t) => t && isOfficialTitle(t.title, t.artist));
}

async function deezerSearchAlbums(q, limit = 16) {
  const data = await fetchJson(`${DEEZER_API}/search/album?q=${encodeURIComponent(q)}&limit=${limit}`);
  const list = Array.isArray(data?.data) ? data.data : [];
  return list
    .map((a) => normalizeDeezerAlbum(a))
    .filter((a) => a && isOfficialTitle(a.title, a.artist));
}

async function deezerGetAlbum(rawId) {
  const cleanId = String(rawId).replace(/^dz_/, "");
  const data = await fetchJson(`${DEEZER_API}/album/${encodeURIComponent(cleanId)}`);
  if (!data || data.error) return null;
  const tracks = (data.tracks?.data || [])
    .map((t) => normalizeDeezerTrack(t, data))
    .filter(Boolean);
  return {
    id: `dz_${data.id}`,
    title: data.title || "Album",
    artist: data.artist?.name || "Artist",
    year: (data.release_date || "").slice(0, 4),
    image: (data.cover_xl || data.cover_big || data.cover_medium || "").replace(/^http:\/\//i, "https://"),
    songs: tracks
  };
}

async function deezerGetArtistProfile(artistName, limit = 45) {
  const search = await fetchJson(`${DEEZER_API}/search/artist?q=${encodeURIComponent(artistName)}&limit=5`);
  const candidates = search?.data || [];
  if (!candidates.length) return null;

  const exact = candidates.find((a) => a.name.toLowerCase() === artistName.toLowerCase()) || candidates[0];
  const [topRes, albumsRes] = await Promise.all([
    fetchJson(`${DEEZER_API}/artist/${exact.id}/top?limit=${limit}`),
    fetchJson(`${DEEZER_API}/artist/${exact.id}/albums?limit=40`)
  ]);

  const songs = (topRes?.data || [])
    .map((t) => normalizeDeezerTrack(t))
    .filter((t) => t && isOfficialTitle(t.title, t.artist));

  // Deduplicate studio albums cleanly (prefer original albums over redundant deluxe/clean duplicates if needed, keep all main studio albums)
  const rawAlbums = (albumsRes?.data || [])
    .filter((a) => isOfficialTitle(a.title, exact.name))
    .map((a) => normalizeDeezerAlbum(a, exact.name));

  // Sort albums: studio albums first, newest to oldest
  rawAlbums.sort((a, b) => {
    const scoreA = a.recordType === "album" ? 2 : (a.recordType === "ep" ? 1 : 0);
    const scoreB = b.recordType === "album" ? 2 : (b.recordType === "ep" ? 1 : 0);
    if (scoreB !== scoreA) return scoreB - scoreA;
    return (b.year || "").localeCompare(a.year || "");
  });

  return {
    artist: {
      id: `dz_${exact.id}`,
      name: exact.name,
      image: (exact.picture_xl || exact.picture_big || exact.picture_medium || "").replace(/^http:\/\//i, "https://"),
      fans: exact.nb_fan || 0,
      isVerified: true
    },
    songs,
    albums: rawAlbums
  };
}

// ============================================================================
// 2. JIOSAAVN STRICT OFFICIAL MATCHER (For 320kbps Instant Indian/Global Hits)
// ============================================================================
function decryptSaavnUrl(encryptedUrl) {
  if (!encryptedUrl || typeof encryptedUrl !== "string") return null;
  try {
    const key = CryptoJS.enc.Utf8.parse("38346591");
    const decrypted = CryptoJS.DES.decrypt(
      { ciphertext: CryptoJS.enc.Base64.parse(encryptedUrl.trim()) },
      key,
      { mode: CryptoJS.mode.ECB, padding: CryptoJS.pad.Pkcs7 }
    );
    const url = decrypted.toString(CryptoJS.enc.Utf8).trim().replace(/^http:\/\//i, "https://");
    return url.startsWith("http") ? url : null;
  } catch {
    return null;
  }
}

function buildQualityUrls(baseUrl, has320 = true) {
  if (!baseUrl) return null;
  const clean = baseUrl.replace(/^http:\/\//i, "https://");
  const low = clean.replace(/_(96|160|320)\.(mp4|m4a)/i, "_96.$2");
  const medium = clean.replace(/_(96|160|320)\.(mp4|m4a)/i, "_160.$2");
  const high = has320 ? clean.replace(/_(96|160|320)\.(mp4|m4a)/i, "_320.$2") : medium;
  return { low, medium, high };
}

function normalizeSaavnSong(item) {
  if (!item) return null;
  const enc = item?.more_info?.encrypted_media_url || item?.encrypted_media_url;
  const baseUrl = decryptSaavnUrl(enc);
  if (!baseUrl) return null;

  const title = decodeHtml(item.title || item.song || "");
  const primaryArtists = item?.more_info?.artistMap?.primary_artists?.map((a) => decodeHtml(a.name)) || [];
  const artist = primaryArtists.length
    ? primaryArtists.join(", ")
    : decodeHtml((item.subtitle || "").split(" - ")[0] || "Unknown Artist");

  if (!isOfficialTitle(title, artist)) return null;

  const has320 = String(item?.more_info?.["320kbps"] ?? item?.["320kbps"] ?? "true") !== "false";
  const urls = buildQualityUrls(baseUrl, has320);

  return {
    id: `sv_${item.id}`,
    title,
    artist,
    primaryArtists,
    album: decodeHtml(item?.more_info?.album || item.album || "Single"),
    year: String(item.year || ""),
    duration: Number(item?.more_info?.duration || item.duration || 0),
    image: String(item.image || "").replace(/^http:\/\//i, "https://").replace(/50x50|150x150/g, "500x500"),
    urls,
    audioUrl: urls.high,
    isOfficial: true,
    source: "320kbps Direct"
  };
}

async function findVerifiedSaavnStream(title, artist, expectedDuration = 0) {
  try {
    const primaryArtist = artist.split(",")[0].trim();
    const q = `${title} ${primaryArtist}`;
    const url = `${SAAVN_WEB_API}?__call=search.getResults&_format=json&_marker=0&api_version=4&ctx=web6dot0&q=${encodeURIComponent(q)}&p=1&n=8`;
    const data = await fetchJson(url, { Referer: "https://www.jiosaavn.com/" }, 4500);
    const results = (data?.results || []).map(normalizeSaavnSong).filter(Boolean);

    const normTitle = title.toLowerCase().replace(/[^a-z0-9]/g, "");
    const normArtist = primaryArtist.toLowerCase().replace(/[^a-z0-9]/g, "");

    for (const s of results) {
      const sTitle = s.title.toLowerCase().replace(/[^a-z0-9]/g, "");
      const sArtist = s.artist.toLowerCase().replace(/[^a-z0-9]/g, "");
      const titleMatches = sTitle === normTitle || sTitle.startsWith(normTitle) || normTitle.startsWith(sTitle);
      const artistMatches = sArtist.includes(normArtist) || normArtist.includes(sArtist);
      const durDiff = expectedDuration > 0 && s.duration > 0 ? Math.abs(s.duration - expectedDuration) : 0;

      if (titleMatches && artistMatches && durDiff <= 7) {
        return s.urls;
      }
    }
  } catch {
    // ignore and proceed to YouTube Music official resolver
  }
  return null;
}

// ============================================================================
// 3. YOUTUBE MUSIC OFFICIAL SONG RESOLVER (For All International / UMG Tracks)
// ============================================================================
function parseDurationStr(str = "") {
  const parts = String(str).trim().split(":").map(Number);
  if (parts.some(isNaN)) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

async function searchOfficialYtmVideoId(title, artist, expectedDuration = 0) {
  const primaryArtist = artist.split(",")[0].trim();
  const query = `${title} ${primaryArtist}`;

  // params "EgWKAQIIAWoKEAMQBBAJEAoQBQ%3D%3D" strictly filters YouTube Music to Official Songs
  const body = {
    context: {
      client: {
        clientName: "WEB_REMIX",
        clientVersion: "1.20240918.01.00",
        hl: "en",
        gl: "IN"
      }
    },
    query,
    params: "EgWKAQIIAWoKEAMQBBAJEAoQBQ%3D%3D"
  };

  try {
    const data = await fetchJson(
      YTM_SEARCH_API,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Origin": "https://music.youtube.com",
          "Referer": "https://music.youtube.com/"
        },
        body: JSON.stringify(body)
      },
      6000
    );

    const tabs = data?.contents?.tabbedSearchResultsRenderer?.tabs || [];
    const sections = tabs[0]?.tabRenderer?.content?.sectionListRenderer?.contents || [];
    const items = [];

    for (const sec of sections) {
      const shelfItems = sec?.musicShelfRenderer?.contents || [];
      for (const item of shelfItems) {
        const flex = item?.musicResponsiveListItemRenderer;
        const vid = flex?.playlistItemData?.videoId;
        if (!vid) continue;

        const cols = flex?.flexColumns || [];
        const tText = cols[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs?.map((r) => r.text).join("") || "";
        const subRuns = cols[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
        const subText = subRuns.map((r) => r.text).join("");
        const durMatch = subText.match(/(\d+:\d+(?::\d+)?)/);
        const dur = durMatch ? parseDurationStr(durMatch[1]) : 0;

        items.push({ videoId: vid, title: tText, subtitle: subText, duration: dur });
      }
    }

    if (!items.length) return null;

    // Pick best official studio match (closest duration & matching title, avoiding live/remix unless requested)
    const wantLive = /live/i.test(title);
    const wantRemix = /remix/i.test(title);

    let best = items[0];
    let bestScore = -999;

    for (const cand of items) {
      let score = 0;
      const ct = cand.title.toLowerCase();
      if (!wantLive && /\blive\b/.test(ct)) score -= 40;
      if (!wantRemix && /\bremix\b/.test(ct)) score -= 40;
      if (UNOFFICIAL_REGEX.test(ct)) score -= 80;
      if (ct.includes(title.toLowerCase())) score += 25;
      if (cand.subtitle.toLowerCase().includes(primaryArtist.toLowerCase())) score += 25;
      if (expectedDuration > 0 && cand.duration > 0) {
        const diff = Math.abs(cand.duration - expectedDuration);
        score -= diff * 2;
      }
      if (score > bestScore) {
        bestScore = score;
        best = cand;
      }
    }
    return best?.videoId || null;
  } catch {
    return null;
  }
}

async function extractAudioUrlsFromVideoId(videoId) {
  if (!videoId) return null;

  // 1) Try Piped instances
  for (const base of PIPED_INSTANCES) {
    try {
      const data = await fetchJson(`${base}/streams/${encodeURIComponent(videoId)}`, {}, 4500);
      const streams = Array.isArray(data?.audioStreams) ? data.audioStreams : [];
      const m4a = streams
        .filter((s) => (s.mimeType || "").includes("audio/mp4") && s.url)
        .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
      const anyAudio = streams
        .filter((s) => s.url)
        .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));

      const chosen = m4a[0] || anyAudio[0];
      if (chosen?.url) {
        const lowChosen = m4a[m4a.length - 1] || chosen;
        return {
          high: chosen.url,
          medium: chosen.url,
          low: lowChosen.url
        };
      }
    } catch {
      // try next instance
    }
  }

  // 2) Try Invidious instances
  for (const base of INVIDIOUS_INSTANCES) {
    try {
      const data = await fetchJson(`${base}/api/v1/videos/${encodeURIComponent(videoId)}`, {}, 4500);
      const formats = Array.isArray(data?.adaptiveFormats) ? data.adaptiveFormats : [];
      const audios = formats
        .filter((f) => (f.type || "").startsWith("audio/") && f.url)
        .sort((a, b) => Number(b.bitrate || 0) - Number(a.bitrate || 0));
      if (audios[0]?.url) {
        return {
          high: audios[0].url,
          medium: audios[0].url,
          low: audios[audios.length - 1]?.url || audios[0].url
        };
      }
    } catch {
      // try next instance
    }
  }

  return null;
}

function isAllowedStreamHost(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host.startsWith("127.") ||
      host.startsWith("10.") ||
      host.startsWith("192.168.") ||
      host.startsWith("169.254.") ||
      host.endsWith(".local") ||
      host.endsWith(".internal")
    ) {
      return false;
    }
    return (
      host.endsWith("saavncdn.com") ||
      host.endsWith("jiosaavn.com") ||
      host.endsWith("googlevideo.com") ||
      host.includes("piped") ||
      host.includes("invidious") ||
      host.includes("nadeko") ||
      host.includes("nerdvpn") ||
      host.includes("cobalt")
    );
  } catch {
    return false;
  }
}

function sanitizeFilename(name) {
  const cleaned = String(name || "CinnamonFM_Track")
    .replace(/[^a-zA-Z0-9\s\-_().,&']/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 100);
  return cleaned || "CinnamonFM_Track";
}

// ============================================================================
// MAIN HTTP HANDLER
// ============================================================================
export default async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const url = new URL(req.url);
  const action = (url.searchParams.get("action") || "search").toLowerCase();

  try {
    // Official Search (Deezer Official Studio Catalog)
    if (action === "search") {
      const q = (url.searchParams.get("q") || "").trim();
      if (!q) return jsonResponse({ songs: [] });
      const limit = Math.min(Number(url.searchParams.get("limit") || 30), 50);
      const songs = await deezerSearchTracks(q, limit);
      return jsonResponse({ songs, count: songs.length });
    }

    // Official Albums Search
    if (action === "albums") {
      const q = (url.searchParams.get("q") || "").trim();
      if (!q) return jsonResponse({ albums: [] });
      const limit = Math.min(Number(url.searchParams.get("limit") || 20), 40);
      const albums = await deezerSearchAlbums(q, limit);
      return jsonResponse({ albums, count: albums.length });
    }

    // Official Album Tracklist
    if (action === "album") {
      const id = (url.searchParams.get("id") || "").trim();
      if (!id) return jsonResponse({ error: "Missing album id" }, 400, 0);
      const album = await deezerGetAlbum(id);
      if (!album) return jsonResponse({ error: "Album not found" }, 404, 0);
      return jsonResponse({ album });
    }

    // Official Artist Discography (Songs + All Studio Albums)
    if (action === "artist") {
      const q = (url.searchParams.get("q") || "").trim();
      if (!q) return jsonResponse({ error: "Missing artist name" }, 400, 0);
      const limit = Math.min(Number(url.searchParams.get("limit") || 45), 60);
      const profile = await deezerGetArtistProfile(q, limit);
      if (!profile) return jsonResponse({ artist: { name: q }, songs: [], albums: [] });
      return jsonResponse(profile);
    }

    // Resolve Official Full-Length Audio Stream for Any Official Studio Track
    if (action === "resolve") {
      const title = (url.searchParams.get("title") || "").trim();
      const artist = (url.searchParams.get("artist") || "").trim();
      const duration = Number(url.searchParams.get("duration") || 0);
      if (!title) return jsonResponse({ error: "Missing title" }, 400, 0);

      // 1) Check if genuine official studio track exists in 320kbps on JioSaavn (instant for Arijit, Honey Singh, etc.)
      const saavnUrls = await findVerifiedSaavnStream(title, artist, duration);
      if (saavnUrls) {
        return jsonResponse({ urls: saavnUrls, engine: "saavn320" }, 200, 1800);
      }

      // 2) Otherwise find the official YouTube Music Studio Song videoId & extract full audio stream
      const videoId = await searchOfficialYtmVideoId(title, artist, duration);
      const ytUrls = videoId ? await extractAudioUrlsFromVideoId(videoId) : null;

      return jsonResponse(
        {
          videoId: videoId || null,
          urls: ytUrls || null,
          engine: ytUrls ? "ytm_direct" : "ytm_embed_or_client"
        },
        200,
        900
      );
    }

    // Proxy Stream or One-Click Attachment Download
    if (action === "download" || action === "stream") {
      const targetUrl = (url.searchParams.get("url") || "").trim();
      if (!targetUrl || !isAllowedStreamHost(targetUrl)) {
        return jsonResponse({ error: "Invalid or unsupported stream URL" }, 400, 0);
      }

      const fetchHeaders = {
        "User-Agent": BROWSER_HEADERS["User-Agent"]
      };
      const rangeHeader = req.headers.get("range");
      if (action === "stream" && rangeHeader) {
        fetchHeaders["Range"] = rangeHeader;
      }

      const upstream = await fetch(targetUrl, { headers: fetchHeaders });
      if (!upstream.ok && upstream.status !== 206) {
        return jsonResponse({ error: `Upstream returned ${upstream.status}` }, 502, 0);
      }

      const outHeaders = new Headers(CORS_HEADERS);
      const contentType = upstream.headers.get("content-type") || "audio/mp4";
      outHeaders.set("Content-Type", contentType);

      const contentLength = upstream.headers.get("content-length");
      if (contentLength) outHeaders.set("Content-Length", contentLength);

      const acceptRanges = upstream.headers.get("accept-ranges");
      if (acceptRanges) outHeaders.set("Accept-Ranges", acceptRanges);

      const contentRange = upstream.headers.get("content-range");
      if (contentRange) outHeaders.set("Content-Range", contentRange);

      if (action === "download") {
        const rawName = url.searchParams.get("name") || "CinnamonFM_Song";
        const ext = contentType.includes("webm") ? "webm" : (targetUrl.toLowerCase().includes(".mp3") ? "mp3" : "m4a");
        const safeName = `${sanitizeFilename(rawName)}.${ext}`;
        outHeaders.set("Content-Disposition", `attachment; filename="${safeName}"`);
        outHeaders.set("Cache-Control", "no-store");
      } else {
        outHeaders.set("Cache-Control", "public, max-age=3600");
      }

      return new Response(upstream.body, {
        status: upstream.status,
        headers: outHeaders
      });
    }

    return jsonResponse({ error: "Unknown action" }, 400, 0);
  } catch (err) {
    return jsonResponse(
      { error: "Server proxy error", detail: err?.message || "Unknown error" },
      500,
      0
    );
  }
};
