import CryptoJS from "crypto-js";

const SAAVN_WEB_API = "https://www.jiosaavn.com/api.php";
const MIRROR_APIS = [
  "https://saavn.sumit.co/api",
  "https://saavn.dev/api",
  "https://jiosaavn-api-privatecvc2.vercel.app"
];

const BROWSER_HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
  "Accept": "application/json, text/plain, */*",
  "Accept-Language": "en-US,en;q=0.9",
  "Referer": "https://www.jiosaavn.com/",
  "Origin": "https://www.jiosaavn.com"
};

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Range"
};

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

function upgradeImage(img) {
  if (!img) return "";
  if (Array.isArray(img)) {
    const best = img[img.length - 1];
    img = typeof best === "string" ? best : (best?.url || best?.link || "");
  }
  return String(img)
    .replace(/^http:\/\//i, "https://")
    .replace(/50x50|150x150/g, "500x500");
}

function decryptSaavnUrl(encryptedUrl) {
  if (!encryptedUrl || typeof encryptedUrl !== "string") return null;
  try {
    const key = CryptoJS.enc.Utf8.parse("38346591");
    const decrypted = CryptoJS.DES.decrypt(
      { ciphertext: CryptoJS.enc.Base64.parse(encryptedUrl.trim()) },
      key,
      { mode: CryptoJS.mode.ECB, padding: CryptoJS.pad.Pkcs7 }
    );
    let url = decrypted.toString(CryptoJS.enc.Utf8).trim();
    if (!url || !url.startsWith("http")) return null;
    url = url.replace(/^http:\/\//i, "https://");
    return url;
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

function extractArtistsFromDirect(item) {
  const map = item?.more_info?.artistMap;
  if (map?.primary_artists?.length) {
    return map.primary_artists.map((a) => decodeHtml(a.name)).filter(Boolean).join(", ");
  }
  if (map?.artists?.length) {
    return map.artists.slice(0, 3).map((a) => decodeHtml(a.name)).filter(Boolean).join(", ");
  }
  if (item?.more_info?.music) return decodeHtml(item.more_info.music);
  if (item?.subtitle) return decodeHtml(item.subtitle.split(" - ")[0]);
  return "Unknown Artist";
}

function normalizeDirectSong(item) {
  if (!item) return null;
  const enc = item?.more_info?.encrypted_media_url || item?.encrypted_media_url;
  const baseUrl = decryptSaavnUrl(enc);
  if (!baseUrl) return null;

  const has320 = String(item?.more_info?.["320kbps"] ?? item?.["320kbps"] ?? "true") !== "false";
  const urls = buildQualityUrls(baseUrl, has320);
  const duration = Number(item?.more_info?.duration || item?.duration || 0);

  return {
    id: String(item.id || ""),
    title: decodeHtml(item.title || item.song || "Untitled"),
    artist: extractArtistsFromDirect(item),
    album: decodeHtml(item?.more_info?.album || item.album || "Single"),
    albumId: String(item?.more_info?.album_id || item.albumid || ""),
    year: String(item.year || ""),
    duration,
    image: upgradeImage(item.image),
    urls,
    audioUrl: urls.high,
    source: "JioSaavn Direct"
  };
}

function normalizeDirectAlbum(item) {
  if (!item) return null;
  return {
    id: String(item.id || item.albumid || ""),
    title: decodeHtml(item.title || item.name || "Untitled Album"),
    artist: extractArtistsFromDirect(item),
    year: String(item.year || ""),
    songCount: Number(item?.more_info?.song_count || item.song_count || 0),
    image: upgradeImage(item.image)
  };
}

function normalizeMirrorSong(item) {
  if (!item) return null;
  const dlList = item.downloadUrl || item.download_url || [];
  const getByQuality = (q) => {
    const found = dlList.find((d) => String(d.quality || "").includes(q));
    return (found?.url || found?.link || "").replace(/^http:\/\//i, "https://");
  };
  const lastUrl = (dlList[dlList.length - 1]?.url || dlList[dlList.length - 1]?.link || "").replace(/^http:\/\//i, "https://");
  const high = getByQuality("320") || lastUrl;
  const medium = getByQuality("160") || high;
  const low = getByQuality("96") || medium;
  if (!high) return null;

  let artist = "Unknown Artist";
  if (item.artists?.primary?.length) {
    artist = item.artists.primary.map((a) => decodeHtml(a.name)).join(", ");
  } else if (typeof item.primaryArtists === "string" && item.primaryArtists) {
    artist = decodeHtml(item.primaryArtists);
  } else if (item.artists?.all?.length) {
    artist = item.artists.all.slice(0, 3).map((a) => decodeHtml(a.name)).join(", ");
  }

  return {
    id: String(item.id || ""),
    title: decodeHtml(item.name || item.title || "Untitled"),
    artist,
    album: decodeHtml(item.album?.name || item.album || "Single"),
    albumId: String(item.album?.id || ""),
    year: String(item.year || ""),
    duration: Number(item.duration || 0),
    image: upgradeImage(item.image),
    urls: { low, medium, high },
    audioUrl: high,
    source: "JioSaavn Proxy"
  };
}

function normalizeMirrorAlbum(item) {
  if (!item) return null;
  let artist = "";
  if (item.artists?.primary?.length) {
    artist = item.artists.primary.map((a) => decodeHtml(a.name)).join(", ");
  } else if (typeof item.artist === "string") {
    artist = decodeHtml(item.artist);
  }
  return {
    id: String(item.id || ""),
    title: decodeHtml(item.name || item.title || "Untitled Album"),
    artist: artist || "Various Artists",
    year: String(item.year || ""),
    songCount: Number(item.songCount || 0),
    image: upgradeImage(item.image)
  };
}

async function fetchJsonWithTimeout(url, timeoutMs = 6500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: BROWSER_HEADERS,
      signal: controller.signal
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    const cleaned = text.trim();
    return JSON.parse(cleaned);
  } finally {
    clearTimeout(timer);
  }
}

async function searchSongsDirect(q, limit = 25, page = 1) {
  const url = `${SAAVN_WEB_API}?__call=search.getResults&_format=json&_marker=0&api_version=4&ctx=web6dot0&q=${encodeURIComponent(q)}&p=${page}&n=${limit}`;
  const data = await fetchJsonWithTimeout(url);
  const raw = Array.isArray(data?.results) ? data.results : [];
  return raw.map(normalizeDirectSong).filter(Boolean);
}

async function searchSongsMirrors(q, limit = 25, page = 1) {
  for (const base of MIRROR_APIS) {
    try {
      const url = `${base}/search/songs?query=${encodeURIComponent(q)}&limit=${limit}&page=${page}`;
      const data = await fetchJsonWithTimeout(url, 5500);
      const raw = data?.data?.results || data?.results || [];
      const songs = raw.map(normalizeMirrorSong).filter(Boolean);
      if (songs.length > 0) return songs;
    } catch {
      // try next mirror
    }
  }
  return [];
}

async function searchAlbumsDirect(q, limit = 15) {
  const url = `${SAAVN_WEB_API}?__call=search.getAlbumResults&_format=json&_marker=0&api_version=4&ctx=web6dot0&q=${encodeURIComponent(q)}&p=1&n=${limit}`;
  const data = await fetchJsonWithTimeout(url);
  const raw = Array.isArray(data?.results) ? data.results : [];
  return raw.map(normalizeDirectAlbum).filter(Boolean);
}

async function searchAlbumsMirrors(q, limit = 15) {
  for (const base of MIRROR_APIS) {
    try {
      const url = `${base}/search/albums?query=${encodeURIComponent(q)}&limit=${limit}`;
      const data = await fetchJsonWithTimeout(url, 5500);
      const raw = data?.data?.results || data?.results || [];
      const albums = raw.map(normalizeMirrorAlbum).filter(Boolean);
      if (albums.length > 0) return albums;
    } catch {
      // try next mirror
    }
  }
  return [];
}

async function getAlbumDetails(albumId) {
  try {
    const url = `${SAAVN_WEB_API}?__call=content.getAlbumDetails&_format=json&_marker=0&api_version=4&ctx=web6dot0&albumid=${encodeURIComponent(albumId)}`;
    const data = await fetchJsonWithTimeout(url);
    const list = Array.isArray(data?.list) ? data.list : [];
    const songs = list.map(normalizeDirectSong).filter(Boolean);
    if (songs.length > 0) {
      return {
        id: String(data.id || albumId),
        title: decodeHtml(data.title || "Album"),
        artist: extractArtistsFromDirect(data),
        year: String(data.year || ""),
        image: upgradeImage(data.image),
        songs
      };
    }
  } catch {
    // fallback to mirrors
  }

  for (const base of MIRROR_APIS) {
    try {
      const url = `${base}/albums?id=${encodeURIComponent(albumId)}`;
      const data = await fetchJsonWithTimeout(url, 5500);
      const d = data?.data || data;
      const songs = (d?.songs || []).map(normalizeMirrorSong).filter(Boolean);
      if (songs.length > 0) {
        return {
          id: String(d.id || albumId),
          title: decodeHtml(d.name || d.title || "Album"),
          artist: d.artists?.primary?.map((a) => decodeHtml(a.name)).join(", ") || "Various Artists",
          year: String(d.year || ""),
          image: upgradeImage(d.image),
          songs
        };
      }
    } catch {
      // next mirror
    }
  }
  return null;
}

async function getArtistProfile(artistName, songLimit = 40) {
  let artistInfo = {
    name: artistName,
    image: "",
    followerCount: "",
    isVerified: true
  };
  let topSongs = [];
  let topAlbums = [];

  // 1) Try Direct JioSaavn Artist Token Flow
  try {
    const searchUrl = `${SAAVN_WEB_API}?__call=search.getArtistResults&_format=json&_marker=0&api_version=4&ctx=web6dot0&q=${encodeURIComponent(artistName)}&p=1&n=5`;
    const searchData = await fetchJsonWithTimeout(searchUrl);
    const match = (searchData?.results || []).find(
      (a) => decodeHtml(a.name || a.title).toLowerCase() === artistName.toLowerCase()
    ) || searchData?.results?.[0];

    if (match) {
      artistInfo.name = decodeHtml(match.name || match.title || artistName);
      artistInfo.image = upgradeImage(match.image);
      const permaUrl = match.perma_url || "";
      const token = permaUrl.split("/").filter(Boolean).pop();

      if (token) {
        const pageUrl = `${SAAVN_WEB_API}?__call=webapi.get&token=${encodeURIComponent(token)}&type=artist&p=0&n_song=${songLimit}&n_album=30&includeMetaTags=0&ctx=web6dot0&api_version=4&_format=json&_marker=0`;
        const pageData = await fetchJsonWithTimeout(pageUrl);
        if (pageData) {
          artistInfo.name = decodeHtml(pageData.name || artistInfo.name);
          artistInfo.image = upgradeImage(pageData.image || artistInfo.image);
          artistInfo.followerCount = pageData.follower_count ? String(pageData.follower_count) : "";
          artistInfo.isVerified = pageData.isVerified !== false;
          topSongs = (pageData.topSongs || []).map(normalizeDirectSong).filter(Boolean);
          topAlbums = (pageData.topAlbums || []).map(normalizeDirectAlbum).filter(Boolean);
        }
      }
    }
  } catch {
    // fallback below
  }

  // 2) Enrich or fallback via Direct/Mirror Search so artist page is always rich
  if (topSongs.length < 15) {
    let extraSongs = [];
    try {
      extraSongs = await searchSongsDirect(artistName, songLimit, 1);
    } catch {
      extraSongs = [];
    }
    if (!extraSongs.length) {
      extraSongs = await searchSongsMirrors(artistName, songLimit, 1);
    }
    const seen = new Set(topSongs.map((s) => s.id));
    for (const s of extraSongs) {
      if (!seen.has(s.id)) {
        seen.add(s.id);
        topSongs.push(s);
      }
    }
  }

  if (topAlbums.length < 6) {
    let extraAlbums = [];
    try {
      extraAlbums = await searchAlbumsDirect(artistName, 20);
    } catch {
      extraAlbums = [];
    }
    if (!extraAlbums.length) {
      extraAlbums = await searchAlbumsMirrors(artistName, 20);
    }
    const seen = new Set(topAlbums.map((a) => a.id));
    for (const a of extraAlbums) {
      if (!seen.has(a.id)) {
        seen.add(a.id);
        topAlbums.push(a);
      }
    }
  }

  if (!artistInfo.image && topSongs[0]?.image) {
    artistInfo.image = topSongs[0].image;
  }

  return {
    artist: artistInfo,
    songs: topSongs,
    albums: topAlbums
  };
}

function isAllowedAudioUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
    const host = parsed.hostname.toLowerCase();
    // Block localhost / private network SSRF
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
      host.includes("audius") ||
      host.includes("saavn")
    );
  } catch {
    return false;
  }
}

function sanitizeFilename(name) {
  const cleaned = String(name || "VibeFy_Track")
    .replace(/[^a-zA-Z0-9\s\-_().,&']/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 100);
  return cleaned || "VibeFy_Track";
}

export default async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const url = new URL(req.url);
  const action = (url.searchParams.get("action") || "search").toLowerCase();

  try {
    if (action === "search") {
      const q = (url.searchParams.get("q") || "").trim();
      if (!q) return jsonResponse({ songs: [] });
      const limit = Math.min(Number(url.searchParams.get("limit") || 25), 50);
      const page = Math.max(Number(url.searchParams.get("page") || 1), 1);

      let songs = [];
      try {
        songs = await searchSongsDirect(q, limit, page);
      } catch {
        songs = [];
      }
      if (!songs.length) {
        songs = await searchSongsMirrors(q, limit, page);
      }
      return jsonResponse({ songs, count: songs.length });
    }

    if (action === "albums") {
      const q = (url.searchParams.get("q") || "").trim();
      if (!q) return jsonResponse({ albums: [] });
      const limit = Math.min(Number(url.searchParams.get("limit") || 18), 40);

      let albums = [];
      try {
        albums = await searchAlbumsDirect(q, limit);
      } catch {
        albums = [];
      }
      if (!albums.length) {
        albums = await searchAlbumsMirrors(q, limit);
      }
      return jsonResponse({ albums, count: albums.length });
    }

    if (action === "album") {
      const id = (url.searchParams.get("id") || "").trim();
      if (!id) return jsonResponse({ error: "Missing album id" }, 400, 0);
      const album = await getAlbumDetails(id);
      if (!album) return jsonResponse({ error: "Album not found" }, 404, 0);
      return jsonResponse({ album });
    }

    if (action === "artist") {
      const q = (url.searchParams.get("q") || "").trim();
      if (!q) return jsonResponse({ error: "Missing artist name" }, 400, 0);
      const limit = Math.min(Number(url.searchParams.get("limit") || 40), 50);
      const profile = await getArtistProfile(q, limit);
      return jsonResponse(profile);
    }

    if (action === "download" || action === "stream") {
      const targetUrl = (url.searchParams.get("url") || "").trim();
      if (!targetUrl || !isAllowedAudioUrl(targetUrl)) {
        return jsonResponse({ error: "Invalid or unsupported audio URL" }, 400, 0);
      }

      const fetchHeaders = {
        "User-Agent": BROWSER_HEADERS["User-Agent"],
        "Referer": "https://www.jiosaavn.com/"
      };
      const rangeHeader = req.headers.get("range");
      if (action === "stream" && rangeHeader) {
        fetchHeaders["Range"] = rangeHeader;
      }

      const upstream = await fetch(targetUrl, { headers: fetchHeaders });
      if (!upstream.ok && upstream.status !== 206) {
        return jsonResponse({ error: `Audio CDN returned ${upstream.status}` }, 502, 0);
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
        const rawName = url.searchParams.get("name") || "VibeFy_Song";
        const ext = targetUrl.toLowerCase().includes(".mp3") ? "mp3" : "m4a";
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
