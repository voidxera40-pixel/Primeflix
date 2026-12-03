package com.primeflix.app

import android.content.Context
import android.net.Uri
import android.util.Base64
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.net.HttpURLConnection
import java.net.URI
import java.net.URL
import java.net.URLEncoder
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.concurrent.Callable
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.regex.Matcher
import java.util.regex.Pattern
import javax.crypto.Cipher
import javax.crypto.spec.IvParameterSpec
import javax.crypto.spec.SecretKeySpec

object LocalApiHandler {

    private const val BROWSER_UA =
        "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"

    @Volatile
    private var cachedNxshaKey = "38c8cd65d781936f4b9fe1fd985234fd7335699855051abf76ea3493bcfc0120"

    private val PROVIDER_PRIORITY = mapOf(
        "castle" to 100,
        "watchout" to 96,
        "rive-citadel" to 94,
        "purstream" to 92,
        "awsind" to 88,
        "rive-hindicast" to 86,
        "streamflix" to 80,
        "mahalala" to 76,
        "vixolity" to 74,
        "toonstream" to 72,
        "tamilblasters" to 70,
        "rive-flowcast" to 64,
        "rive-primevids" to 60,
        "hdhub4u" to 52,
        "moviesdrive" to 50
    )

    private val secureRandom = SecureRandom()
    private val executor = Executors.newCachedThreadPool()
    private val cache = ConcurrentHashMap<String, CacheEntry>()

    @Volatile
    private var remoteBackendDisabled = false

    private data class CacheEntry(val body: String, val expiresAt: Long)

    fun handleApiRequest(
        context: Context,
        uri: Uri,
        request: WebResourceRequest
    ): WebResourceResponse {
        val path = uri.path ?: return jsonResponse(404, """{"success":false,"error":"Not found"}""")

        // Try configured remote backend first unless it already returned 404/unavailable
        if (!remoteBackendDisabled && BuildConfig.BASE_URL.startsWith("https://")) {
            val proxied = tryRemoteBackend(uri, request)
            if (proxied != null) return proxied
        }

        return try {
            when {
                path == "/api/sony/catalog" -> serveSonyCatalog(context)
                path == "/api/sony/episodes" -> jsonResponse(200, """{"success":true,"episodes":[]}""")
                path == "/api/desitv/catalog" -> serveDesiTvCatalog()
                path == "/api/music/home" -> serveMusicHome()
                path == "/api/music/search" -> serveMusicSearch(uri.getQueryParameter("q").orEmpty())
                path == "/api/music/browse" -> serveMusicBrowse(uri.getQueryParameter("category").orEmpty())
                path == "/api/net/home" -> serveNetHome()
                path == "/api/net/movies" -> serveNetMovies(
                    uri.getQueryParameter("category") ?: "top",
                    uri.getQueryParameter("genre").orEmpty(),
                    uri.getQueryParameter("skip")?.toIntOrNull() ?: 0
                )
                path == "/api/net/search" -> serveNetSearch(uri.getQueryParameter("q").orEmpty())
                path.startsWith("/api/net/movie/") -> serveNetDetail(
                    path.removePrefix("/api/net/movie/"),
                    uri.getQueryParameter("type") ?: "movie"
                )
                path == "/api/net/streams" -> serveNetStreams(
                    uri.getQueryParameter("tmdbId").orEmpty(),
                    uri.getQueryParameter("imdbId").orEmpty(),
                    uri.getQueryParameter("title").orEmpty(),
                    uri.getQueryParameter("type") ?: "movie",
                    uri.getQueryParameter("season")?.toIntOrNull() ?: 1,
                    uri.getQueryParameter("episode")?.toIntOrNull() ?: 1
                )
                path == "/api/net/hls-proxy" -> serveNetHlsProxy(
                    uri.getQueryParameter("url").orEmpty(),
                    request
                )
                path == "/api/net/subtitle" -> serveNetSubtitle(
                    uri.getQueryParameter("url").orEmpty()
                )
                path == "/api/anime/home" -> serveAnimeHome()
                path == "/api/anime/browse" -> serveAnimeBrowse(uri.getQueryParameter("category") ?: "series")
                path == "/api/anime/search" -> serveAnimeSearch(uri.getQueryParameter("q").orEmpty())
                path == "/api/anime/episodes" -> serveAnimeEpisodes(
                    uri.getQueryParameter("seriesId").orEmpty(),
                    uri.getQueryParameter("season") ?: "1"
                )
                path == "/api/anime/detail" -> serveAnimeDetail(
                    uri.getQueryParameter("kind") ?: "series",
                    uri.getQueryParameter("slug").orEmpty(),
                    uri.getQueryParameter("title").orEmpty()
                )
                path == "/api/subanime/home" -> serveSubAnimeHome()
                path == "/api/subanime/browse" -> serveSubAnimeBrowse(uri.getQueryParameter("category") ?: "anime")
                path == "/api/subanime/search" -> serveSubAnimeSearch(uri.getQueryParameter("q").orEmpty())
                path == "/api/subanime/detail" -> serveSubAnimeDetail(
                    uri.getQueryParameter("kind") ?: "series",
                    uri.getQueryParameter("slug").orEmpty(),
                    uri.getQueryParameter("title").orEmpty()
                )
                else -> jsonResponse(200, """{"success":false,"error":"Unsupported endpoint"}""")
            }
        } catch (e: Exception) {
            jsonResponse(200, JSONObject().apply {
                put("success", false)
                put("error", e.message ?: "Request failed")
            }.toString())
        }
    }

    private fun tryRemoteBackend(uri: Uri, request: WebResourceRequest): WebResourceResponse? {
        return try {
            val base = BuildConfig.BASE_URL.trimEnd('/')
            val query = uri.encodedQuery?.let { "?$it" } ?: ""
            val targetUrl = "$base${uri.path}$query"
            val conn = (URL(targetUrl).openConnection() as HttpURLConnection).apply {
                requestMethod = request.method ?: "GET"
                connectTimeout = 2500
                readTimeout = 4500
                instanceFollowRedirects = true
                setRequestProperty("User-Agent", BROWSER_UA)
                setRequestProperty("Origin", base)
                setRequestProperty("Referer", "$base/")
                setRequestProperty("Accept", "application/json,*/*")
            }
            val code = conn.responseCode
            val contentType = (conn.contentType ?: "").lowercase()
            if (code in 200..299 && !contentType.contains("text/html")) {
                val bytes = conn.inputStream.readBytes()
                val mime = contentType.substringBefore(';').ifBlank { "application/json" }
                val headers = mapOf(
                    "Access-Control-Allow-Origin" to "*",
                    "Cache-Control" to "no-store"
                )
                WebResourceResponse(mime, "UTF-8", code, "OK", headers, ByteArrayInputStream(bytes))
            } else {
                if (code == 404 || code >= 500) {
                    remoteBackendDisabled = true
                }
                conn.disconnect()
                null
            }
        } catch (_: Exception) {
            remoteBackendDisabled = true
            null
        }
    }

    private fun serveSonyCatalog(context: Context): WebResourceResponse {
        val text = context.assets.open("sonyCatalog.json").bufferedReader().use { it.readText() }
        return jsonResponse(200, text)
    }

    private fun serveDesiTvCatalog(): WebResourceResponse {
        val cached = getCached("desitv:catalog")
        if (cached != null) return jsonResponse(200, cached)

        val fallback = JSONObject().apply {
            put("success", true)
            put("shows", JSONArray())
            put("episodes", JSONArray())
        }.toString()

        val raw = fetchText("https://desitv.4umovies.site/api/catalog", 4500)
        if (raw != null && raw.trimStart().startsWith("{")) {
            putCached("desitv:catalog", raw, 10 * 60_000L)
            return jsonResponse(200, raw)
        }
        return jsonResponse(200, fallback)
    }

    // =========================================================================
    // SPOTIFY / MUSIC (JioSaavn)
    // =========================================================================
    private fun serveMusicHome(): WebResourceResponse {
        val cached = getCached("music:home")
        if (cached != null) return jsonResponse(200, cached)

        val f1 = executor.submit(Callable { searchSaavnSongs("Latest Hindi Hits 2026", 16) })
        val f2 = executor.submit(Callable { searchSaavnSongs("Top Punjabi Hits", 14) })
        val f3 = executor.submit(Callable { searchSaavnSongs("Arijit Singh Romantic Hits", 14) })
        val f4 = executor.submit(Callable { searchSaavnSongs("Bollywood Party Dance Hits", 14) })

        val trending = safeGet(f1, JSONArray())
        val punjabi = safeGet(f2, JSONArray())
        val romantic = safeGet(f3, JSONArray())
        val party = safeGet(f4, JSONArray())

        val quickPicks = JSONArray()
        for (i in 0 until minOf(8, trending.length())) {
            quickPicks.put(trending.getJSONObject(i))
        }

        val out = JSONObject().apply {
            put("success", true)
            put("quickPicks", quickPicks)
            put("trending", trending)
            put("punjabi", punjabi)
            put("romantic", romantic)
            put("party", party)
        }.toString()

        if (trending.length() > 0) putCached("music:home", out, 15 * 60_000L)
        return jsonResponse(200, out)
    }

    private fun serveMusicSearch(q: String): WebResourceResponse {
        val clean = q.trim()
        if (clean.isEmpty()) return jsonResponse(200, """{"success":true,"tracks":[]}""")
        val tracks = searchSaavnSongs(clean, 24)
        return jsonResponse(200, JSONObject().apply {
            put("success", true)
            put("tracks", tracks)
        }.toString())
    }

    private fun serveMusicBrowse(category: String): WebResourceResponse {
        val queryMap = mapOf(
            "Music" to "Top Indian Hits 2026",
            "Trending" to "Trending Bollywood Songs",
            "Hindi" to "Hindi Superhit Songs",
            "English" to "Top English Pop Hits",
            "Punjabi" to "Punjabi Trending Songs",
            "Tamil" to "Tamil Hit Songs Anirudh",
            "Telugu" to "Telugu Latest Hit Songs",
            "Pop" to "Global Pop Hits",
            "Romantic" to "Romantic Hindi Love Songs",
            "Dance" to "Bollywood Party Dance Hits",
            "Sad" to "Sad Hindi Emotional Songs",
            "Hip Hop" to "Desi Hip Hop Rap Hits",
            "Classical" to "Indian Classical Soulful Songs",
            "Rock" to "Hindi Rock Indie Hits",
            "Latest" to "Latest Hindi Releases 2026"
        )
        val q = queryMap[category] ?: "$category Songs"
        val tracks = searchSaavnSongs(q, 24)
        return jsonResponse(200, JSONObject().apply {
            put("success", true)
            put("category", category)
            put("tracks", tracks)
        }.toString())
    }

    private fun searchSaavnSongs(query: String, limit: Int): JSONArray {
        val out = JSONArray()
        val url = "https://saavn.sumit.co/api/search/songs?query=${enc(query)}&limit=$limit"
        val json = parseJsonObject(fetchText(url, 6000)) ?: return out
        val results = json.optJSONObject("data")?.optJSONArray("results") ?: return out
        for (i in 0 until results.length()) {
            val s = results.optJSONObject(i) ?: continue
            val downloads = s.optJSONArray("downloadUrl") ?: JSONArray()
            var audioUrl = ""
            for (dIdx in 0 until downloads.length()) {
                val d = downloads.optJSONObject(dIdx) ?: continue
                if (d.optString("quality") == "320kbps") {
                    audioUrl = d.optString("url")
                    break
                }
            }
            if (audioUrl.isEmpty() && downloads.length() > 0) {
                audioUrl = downloads.optJSONObject(downloads.length() - 1)?.optString("url").orEmpty()
            }
            if (audioUrl.isEmpty()) continue

            val images = s.optJSONArray("image") ?: JSONArray()
            val bestImg = if (images.length() > 0) {
                images.optJSONObject(images.length() - 1)?.optString("url").orEmpty()
            } else ""

            val primaryList = s.optJSONObject("artists")?.optJSONArray("primary")
            val artistNames = mutableListOf<String>()
            if (primaryList != null) {
                for (aIdx in 0 until primaryList.length()) {
                    val name = primaryList.optJSONObject(aIdx)?.optString("name").orEmpty()
                    if (name.isNotBlank()) artistNames.add(name)
                }
            }
            val artist = if (artistNames.isNotEmpty()) artistNames.joinToString(", ")
            else s.optString("primaryArtists", "Unknown Artist")

            out.put(JSONObject().apply {
                put("id", s.optString("id"))
                put("title", decodeEntities(s.optString("name", "Untitled Track")))
                put("artist", decodeEntities(artist))
                put("album", decodeEntities(s.optJSONObject("album")?.optString("name").orEmpty()))
                put("duration", s.optInt("duration", 0))
                put("year", s.optString("year"))
                put("language", s.optString("language", "hindi"))
                put("image", bestImg)
                put("audioUrl", audioUrl)
            })
        }
        return out
    }

    // =========================================================================
    // NETFLIX / MOVIES & SERIES (Cinemeta + WXDB)
    // =========================================================================
    private fun serveNetHome(): WebResourceResponse {
        val cached = getCached("net:home")
        if (cached != null) return jsonResponse(200, cached)

        val fTop = executor.submit(Callable { fetchCinemetaCatalog("movie", "top", "", 0) })
        val fSeries = executor.submit(Callable { fetchCinemetaCatalog("series", "top", "", 0) })
        val fAction = executor.submit(Callable { fetchCinemetaCatalog("movie", "top", "Action", 0) })
        val fAnim = executor.submit(Callable { fetchCinemetaCatalog("movie", "top", "Animation", 0) })
        val fHorror = executor.submit(Callable { fetchCinemetaCatalog("movie", "top", "Horror", 0) })
        val fSciFi = executor.submit(Callable { fetchCinemetaCatalog("movie", "top", "Sci-Fi", 0) })

        val top = safeGet(fTop, JSONArray())
        val series = safeGet(fSeries, JSONArray())
        val action = safeGet(fAction, JSONArray())
        val animation = safeGet(fAnim, JSONArray())
        val horror = safeGet(fHorror, JSONArray())
        val scifi = safeGet(fSciFi, JSONArray())

        val out = JSONObject().apply {
            put("success", true)
            put("top", top)
            put("trending", top)
            put("series", series)
            put("bollywood", top)
            put("action", action)
            put("animation", animation)
            put("horror", horror)
            put("scifi", scifi)
        }.toString()

        if (top.length() > 0) putCached("net:home", out, 10 * 60_000L)
        return jsonResponse(200, out)
    }

    private fun serveNetMovies(category: String, genre: String, skip: Int): WebResourceResponse {
        val kind = if (category.equals("webseries", true) || category.equals("series", true)) "series" else "movie"
        val movies = fetchCinemetaCatalog(kind, "top", genre, skip)
        return jsonResponse(200, JSONObject().apply {
            put("success", true)
            put("category", category)
            put("genre", genre)
            put("skip", skip)
            put("movies", movies)
        }.toString())
    }

    private fun serveNetSearch(q: String): WebResourceResponse {
        val clean = q.trim()
        if (clean.isEmpty()) return jsonResponse(200, """{"success":true,"movies":[]}""")

        val fMovie = executor.submit(Callable {
            fetchCinemetaFromUrl("https://v3-cinemeta.strem.io/catalog/movie/top/search=${enc(clean)}.json", "movie")
        })
        val fSeries = executor.submit(Callable {
            fetchCinemetaFromUrl("https://v3-cinemeta.strem.io/catalog/series/top/search=${enc(clean)}.json", "series")
        })

        val combined = JSONArray()
        val mArr = safeGet(fMovie, JSONArray())
        val sArr = safeGet(fSeries, JSONArray())
        for (i in 0 until mArr.length()) combined.put(mArr.getJSONObject(i))
        for (i in 0 until sArr.length()) combined.put(sArr.getJSONObject(i))

        return jsonResponse(200, JSONObject().apply {
            put("success", true)
            put("movies", combined)
        }.toString())
    }

    private fun serveNetDetail(id: String, typeHint: String): WebResourceResponse {
        val kind = if (typeHint == "series" || typeHint == "tv") "series" else "movie"
        val raw = fetchText("https://v3-cinemeta.strem.io/meta/$kind/${enc(id)}.json", 5000)
        val meta = parseJsonObject(raw)?.optJSONObject("meta")
        if (meta == null) {
            return jsonResponse(200, """{"success":false,"error":"Not found"}""")
        }
        val movie = normalizeCinemetaMeta(meta, kind)
        val resolvedTmdb = resolveTmdbFromImdb(id, kind == "series")
        if (resolvedTmdb.isNotEmpty()) movie.put("tmdb_id", resolvedTmdb)

        val rawVideos = meta.optJSONArray("videos")
        if (rawVideos != null) movie.put("videos", rawVideos)

        return jsonResponse(200, JSONObject().apply {
            put("success", true)
            put("movie", movie)
            put("related", JSONArray())
        }.toString())
    }

    private fun serveNetStreams(
        tmdbIdIn: String,
        imdbIdIn: String,
        title: String,
        rawType: String,
        season: Int,
        episode: Int
    ): WebResourceResponse {
        val isTv = rawType.equals("series", true) || rawType.equals("tv", true)
        val mediaType = if (isTv) "tv" else "movie"
        var tmdbId = tmdbIdIn.trim()
        var imdbId = imdbIdIn.trim()

        if (tmdbId.isEmpty() && imdbId.startsWith("tmdb-")) {
            tmdbId = imdbId.substringAfterLast("-")
            imdbId = ""
        }
        if ((tmdbId.isEmpty() || tmdbId.toIntOrNull() == null) && imdbId.startsWith("tt")) {
            val resolved = resolveTmdbFromImdb(imdbId, isTv)
            if (resolved.isNotEmpty()) tmdbId = resolved
        }
        if ((tmdbId.isEmpty() || tmdbId.toIntOrNull() == null) && title.isNotBlank()) {
            val resolved = resolveTmdbFromTitle(title, isTv)
            if (resolved.isNotEmpty()) tmdbId = resolved
        }

        val cacheKey = "net:streams:$tmdbId:$imdbId:$mediaType:$season:$episode"
        val cached = getCached(cacheKey)
        if (cached != null) return jsonResponse(200, cached)

        if (tmdbId.isEmpty() && !imdbId.startsWith("tt")) {
            return jsonResponse(200, """{"success":true,"tmdbId":"","imdbId":"","streams":[],"subtitles":[]}""")
        }

        val nxHeaders = mapOf(
            "User-Agent" to BROWSER_UA,
            "Referer" to "https://nxsha.space/embed/$mediaType/${tmdbId.ifEmpty { imdbId }}",
            "Origin" to "https://nxsha.space"
        )

        val subsFuture = executor.submit(Callable {
            val subParams = JSONObject().apply {
                put("tmdbId", tmdbId)
                put("type", mediaType)
                if (isTv) {
                    put("season", season)
                    put("episode", episode)
                }
            }
            fetchEncryptedNxsha("https://nxsha.space/api/subtitles?q=${enc(nxshaEncrypt(subParams))}", nxHeaders, 2200)
        })

        val baseParams = JSONObject().apply {
            put("tmdbId", tmdbId)
            put("imdb_id", imdbId)
            put("type", mediaType)
            if (isTv) {
                put("season", season)
                put("episode", episode)
            }
        }

        var serversPayload = fetchEncryptedNxsha(
            "https://nxsha.space/api/servers?q=${enc(nxshaEncrypt(baseParams))}",
            nxHeaders,
            2500
        )
        if (serversPayload?.optJSONArray("servers") == null) {
            refreshNxshaKey()
            serversPayload = fetchEncryptedNxsha(
                "https://nxsha.space/api/servers?q=${enc(nxshaEncrypt(baseParams))}",
                nxHeaders,
                2500
            )
        }

        val rawServers = serversPayload?.optJSONArray("servers") ?: JSONArray()
        val serverCandidates = mutableListOf<Pair<String, String>>() // (scraper, name)
        for (i in 0 until rawServers.length()) {
            val s = rawServers.optJSONObject(i) ?: continue
            if (s.optBoolean("isDisable", false)) continue
            val scraper = s.optString("scraper")
            if (scraper.isBlank() || scraper.startsWith("em-") || scraper == "nitro" || scraper == "vidapi") continue
            serverCandidates.add(scraper to s.optString("name", scraper))
        }
        serverCandidates.sortByDescending { PROVIDER_PRIORITY[it.first] ?: 40 }
        val topServers = serverCandidates.take(5)

        val candidateFutures = topServers.map { (scraper, name) ->
            executor.submit(Callable {
                val srcParams = JSONObject(baseParams.toString()).apply {
                    put("ex_lang", false)
                    put("provider", scraper)
                }
                val data = fetchEncryptedNxsha(
                    "https://nxsha.space/api/sources?q=${enc(nxshaEncrypt(srcParams))}",
                    nxHeaders,
                    2500
                )
                val arr = data?.optJSONArray("sources") ?: JSONArray()
                val found = mutableListOf<JSONObject>()
                for (j in 0 until arr.length()) {
                    val src = arr.optJSONObject(j) ?: continue
                    val u = src.optString("url")
                    if (src.optBoolean("isEmbed", false) || !u.startsWith("http")) continue
                    found.add(JSONObject().apply {
                        put("providerName", name)
                        put("scraper", scraper)
                        put("id", "$scraper-${src.optString("id", j.toString())}")
                        put("label", src.optString("label").ifBlank { src.optString("quality").ifBlank { name } })
                        put("quality", src.optString("quality", "HD"))
                        put("url", u)
                    })
                }
                found
            })
        }

        val flatCandidates = mutableListOf<JSONObject>()
        val seenUrls = HashSet<String>()
        for (fut in candidateFutures) {
            val list = safeGet(fut, emptyList())
            for (item in list) {
                val u = item.optString("url")
                if (seenUrls.add(u)) flatCandidates.add(item)
            }
        }

        // Fast parallel probe (one sample per scraper, 1150ms timeout)
        val firstByScraper = LinkedHashMap<String, JSONObject>()
        for (c in flatCandidates) {
            val sc = c.optString("scraper")
            if (!firstByScraper.containsKey(sc)) firstByScraper[sc] = c
        }

        data class ProbeStatus(val ok: Boolean, val needsProxy: Boolean, val kind: String)
        val probeFutures = firstByScraper.mapValues { (_, sample) ->
            executor.submit(Callable {
                val sampleUrl = sample.optString("url")
                try {
                    val conn = (URL(sampleUrl).openConnection() as HttpURLConnection).apply {
                        requestMethod = "GET"
                        connectTimeout = 1150
                        readTimeout = 1150
                        instanceFollowRedirects = true
                        setRequestProperty("User-Agent", BROWSER_UA)
                        setRequestProperty("Origin", "https://nxsha.space")
                        setRequestProperty("Referer", "https://nxsha.space/")
                        setRequestProperty("Range", "bytes=0-1023")
                    }
                    val code = conn.responseCode
                    if (code !in 200..299 && code != 206) {
                        conn.disconnect()
                        return@Callable ProbeStatus(false, true, "hls")
                    }
                    val ct = (conn.contentType ?: "").lowercase()
                    if (ct.contains("text/html")) {
                        conn.disconnect()
                        return@Callable ProbeStatus(false, true, "hls")
                    }
                    val acao = (conn.getHeaderField("Access-Control-Allow-Origin") ?: "").trim()
                    val isM3u8 = ct.contains("mpegurl") || sampleUrl.contains(".m3u8") || sampleUrl.contains("/hls") || ct.contains("text/plain")
                    if (isM3u8) {
                        val snippet = conn.inputStream.bufferedReader().use { r ->
                            val buf = CharArray(512)
                            val n = r.read(buf)
                            if (n > 0) String(buf, 0, n) else ""
                        }
                        if (!snippet.contains("#EXTM3U")) {
                            return@Callable ProbeStatus(false, true, "hls")
                        }
                    } else {
                        conn.disconnect()
                    }
                    ProbeStatus(true, acao != "*", if (isM3u8) "hls" else "video")
                } catch (_: Exception) {
                    ProbeStatus(false, true, "hls")
                }
            })
        }

        val scraperStatus = HashMap<String, ProbeStatus>()
        for ((sc, fut) in probeFutures) {
            scraperStatus[sc] = safeGet(fut, ProbeStatus(false, true, "hls"))
        }

        val scoredList = mutableListOf<Pair<Int, JSONObject>>()
        for (c in flatCandidates) {
            val st = scraperStatus[c.optString("scraper")] ?: continue
            if (!st.ok) continue
            val rawUrl = c.optString("url")
            val isHls = st.kind == "hls" || rawUrl.contains(".m3u8") || rawUrl.contains("/hls") || rawUrl.contains("master.txt")
            val proxyUrl = "/api/net/hls-proxy?url=${enc(rawUrl)}"
            val playUrl = if (st.needsProxy) proxyUrl else rawUrl
            val label = c.optString("label")
            val scraper = c.optString("scraper")
            val score = scoreStreamLabel(label, scraper) + (if (isHls) 20 else 0)
            scoredList.add(score to JSONObject().apply {
                put("id", c.optString("id"))
                put("provider", c.optString("providerName"))
                put("scraper", scraper)
                put("label", label)
                put("quality", c.optString("quality"))
                put("kind", if (isHls) "hls" else "video")
                put("playUrl", playUrl)
                put("proxyUrl", proxyUrl)
                put("score", score)
            })
        }
        scoredList.sortByDescending { it.first }
        val verifiedStreams = JSONArray()
        for ((_, obj) in scoredList) verifiedStreams.put(obj)

        val subsData = try {
            subsFuture.get(1200, TimeUnit.MILLISECONDS)
        } catch (_: Exception) {
            null
        }
        val rawSubs = subsData?.optJSONArray("subtitles") ?: JSONArray()
        val subsOut = JSONArray()
        val seenSubLang = HashSet<String>()
        for (i in 0 until rawSubs.length()) {
            if (subsOut.length() >= 12) break
            val sub = rawSubs.optJSONObject(i) ?: continue
            val uriStr = sub.optString("uri")
            if (!uriStr.startsWith("http")) continue
            val lbl = sub.optString("title").ifBlank { sub.optString("language") }
            if (lbl.isBlank() || !seenSubLang.add(lbl.lowercase())) continue
            subsOut.put(JSONObject().apply {
                put("id", sub.optString("id").ifBlank { lbl })
                put("label", lbl)
                put("language", sub.optString("language", "en"))
                put("url", "/api/net/subtitle?url=${enc(uriStr)}")
            })
        }

        val out = JSONObject().apply {
            put("success", true)
            put("tmdbId", tmdbId)
            put("imdbId", imdbId)
            put("streams", verifiedStreams)
            put("subtitles", subsOut)
        }.toString()

        if (verifiedStreams.length() > 0) {
            putCached(cacheKey, out, 15 * 60_000L)
        }
        return jsonResponse(200, out)
    }

    private fun serveNetHlsProxy(rawUrl: String, request: WebResourceRequest): WebResourceResponse {
        if (!rawUrl.startsWith("http")) {
            return plainError(400, "Invalid stream URL")
        }
        return try {
            val conn = (URL(rawUrl).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 8000
                readTimeout = 18000
                instanceFollowRedirects = true
                setRequestProperty("User-Agent", BROWSER_UA)
                setRequestProperty("Origin", "https://nxsha.space")
                setRequestProperty("Referer", "https://nxsha.space/")
                val rangeHeader = request.requestHeaders?.get("Range") ?: request.requestHeaders?.get("range")
                if (!rangeHeader.isNullOrBlank()) {
                    setRequestProperty("Range", rangeHeader)
                }
            }
            val code = conn.responseCode
            if (code !in 200..299 && code != 206) {
                conn.disconnect()
                return plainError(code, "Upstream stream error")
            }
            val finalUrl = conn.url?.toString() ?: rawUrl
            val ct = (conn.contentType ?: "").lowercase()
            val looksLikePlaylist = ct.contains("mpegurl") ||
                ct.contains("text/plain") ||
                finalUrl.contains(".m3u8") ||
                finalUrl.contains("index-a") ||
                finalUrl.contains("index-v") ||
                finalUrl.contains("iframes-v")

            if (looksLikePlaylist) {
                val text = conn.inputStream.bufferedReader().use { it.readText() }
                if (text.trimStart().startsWith("#EXTM3U")) {
                    val baseUri = URI(finalUrl)
                    val rewritten = text.lines().joinToString("\n") { line ->
                        val trimmed = line.trim()
                        when {
                            trimmed.isEmpty() -> line
                            trimmed.startsWith("#") -> {
                                val uriPat = Pattern.compile("""URI="([^"]+)"""")
                                val m = uriPat.matcher(line)
                                val sb = StringBuffer()
                                while (m.find()) {
                                    val ref = m.group(1).orEmpty()
                                    val abs = try { baseUri.resolve(ref).toString() } catch (_: Exception) { ref }
                                    m.appendReplacement(sb, Matcher.quoteReplacement("""URI="/api/net/hls-proxy?url=${enc(abs)}""""))
                                }
                                m.appendTail(sb)
                                sb.toString()
                            }
                            else -> {
                                val abs = try { baseUri.resolve(trimmed).toString() } catch (_: Exception) { trimmed }
                                "/api/net/hls-proxy?url=${enc(abs)}"
                            }
                        }
                    }
                    val headers = mapOf(
                        "Access-Control-Allow-Origin" to "*",
                        "Cache-Control" to "no-store"
                    )
                    return WebResourceResponse(
                        "application/vnd.apple.mpegurl",
                        "UTF-8",
                        200,
                        "OK",
                        headers,
                        ByteArrayInputStream(rewritten.toByteArray(Charsets.UTF_8))
                    )
                }
                return WebResourceResponse(
                    "text/plain",
                    "UTF-8",
                    200,
                    "OK",
                    mapOf("Access-Control-Allow-Origin" to "*"),
                    ByteArrayInputStream(text.toByteArray(Charsets.UTF_8))
                )
            }

            val safeCt = if (ct.startsWith("image/") || ct.contains("text/plain")) "video/mp2t"
            else ct.substringBefore(';').ifBlank { "application/octet-stream" }

            val respHeaders = mutableMapOf(
                "Access-Control-Allow-Origin" to "*",
                "Cache-Control" to "public, max-age=300"
            )
            conn.getHeaderField("Content-Range")?.let { respHeaders["Content-Range"] = it }
            conn.getHeaderField("Accept-Ranges")?.let { respHeaders["Accept-Ranges"] = it }
            conn.getHeaderField("Content-Length")?.let { respHeaders["Content-Length"] = it }

            WebResourceResponse(
                safeCt,
                null,
                code,
                if (code == 206) "Partial Content" else "OK",
                respHeaders,
                conn.inputStream
            )
        } catch (_: Exception) {
            plainError(502, "Stream proxy unavailable")
        }
    }

    private fun serveNetSubtitle(rawUrl: String): WebResourceResponse {
        if (!rawUrl.startsWith("http")) return plainError(400, "Invalid subtitle URL")
        var text = fetchText(rawUrl, 6000) ?: return plainError(502, "Subtitle unavailable")
        text = text.replace("\uFEFF", "").replace("\r", "").replace("\u0000", "")
            .replace(Regex("(\\d{2}:\\d{2}:\\d{2}),(\\d{3})"), "$1.$2")
        if (!text.trimStart().startsWith("WEBVTT")) {
            text = "WEBVTT\n\n$text"
        }
        return WebResourceResponse(
            "text/vtt",
            "UTF-8",
            200,
            "OK",
            mapOf("Access-Control-Allow-Origin" to "*", "Cache-Control" to "public, max-age=3600"),
            ByteArrayInputStream(text.toByteArray(Charsets.UTF_8))
        )
    }

    private fun scoreStreamLabel(label: String, scraper: String): Int {
        val lower = label.lowercase()
        var score = PROVIDER_PRIORITY[scraper] ?: 45
        if (lower.contains("hindi") || lower.contains("हिन्दी") || lower.contains("multi")) score += 25
        if (lower.contains("english")) score += 10
        if (lower.contains("2160") || lower.contains("4k")) score += 18
        else if (lower.contains("1080") || lower.contains("fhd")) score += 14
        else if (lower.contains("720")) score += 8
        if (lower.contains("cam") || lower.contains("ts")) score -= 30
        return score
    }

    private fun evpKdf(password: String, salt: ByteArray): Pair<ByteArray, ByteArray> {
        val passBytes = password.toByteArray(Charsets.UTF_8)
        val md5 = MessageDigest.getInstance("MD5")
        var d = ByteArray(0)
        var prev = ByteArray(0)
        while (d.size < 48) {
            md5.reset()
            if (prev.isNotEmpty()) md5.update(prev)
            md5.update(passBytes)
            md5.update(salt)
            prev = md5.digest()
            d += prev
        }
        return d.copyOfRange(0, 32) to d.copyOfRange(32, 48)
    }

    private fun nxshaEncrypt(obj: JSONObject): String {
        val payload = JSONObject(obj.toString()).apply {
            put("_req_ts", System.currentTimeMillis())
            put("_req_salt", java.lang.Long.toString(kotlin.math.abs(secureRandom.nextLong()), 36).take(10))
        }.toString().toByteArray(Charsets.UTF_8)

        val salt = ByteArray(8).also { secureRandom.nextBytes(it) }
        val (key, iv) = evpKdf(cachedNxshaKey, salt)
        val cipher = Cipher.getInstance("AES/CBC/PKCS5Padding")
        cipher.init(Cipher.ENCRYPT_MODE, SecretKeySpec(key, "AES"), IvParameterSpec(iv))
        val encryptedBody = cipher.doFinal(payload)
        val full = "Salted__".toByteArray(Charsets.UTF_8) + salt + encryptedBody
        return Base64.encodeToString(full, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
    }

    private fun nxshaDecrypt(token: String?): JSONObject? {
        if (token.isNullOrBlank()) return null
        return try {
            var b64 = token.replace('-', '+').replace('_', '/')
            while (b64.length % 4 != 0) b64 += "="
            val buf = Base64.decode(b64, Base64.DEFAULT)
            if (buf.size < 17) return null
            val salt = buf.copyOfRange(8, 16)
            val data = buf.copyOfRange(16, buf.size)
            val (key, iv) = evpKdf(cachedNxshaKey, salt)
            val cipher = Cipher.getInstance("AES/CBC/PKCS5Padding")
            cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(key, "AES"), IvParameterSpec(iv))
            val decrypted = String(cipher.doFinal(data), Charsets.UTF_8)
            parseJsonObject(decrypted)
        } catch (_: Exception) {
            null
        }
    }

    private fun fetchEncryptedNxsha(endpoint: String, headers: Map<String, String>, timeoutMs: Int): JSONObject? {
        return try {
            val conn = (URL(endpoint).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = timeoutMs
                readTimeout = timeoutMs
                instanceFollowRedirects = true
                for ((k, v) in headers) setRequestProperty(k, v)
            }
            if (conn.responseCode !in 200..299) {
                conn.disconnect()
                return null
            }
            val text = conn.inputStream.bufferedReader().use { it.readText() }
            val json = parseJsonObject(text) ?: return null
            nxshaDecrypt(json.optString("_hash"))
        } catch (_: Exception) {
            null
        }
    }

    private fun refreshNxshaKey() {
        try {
            val html = fetchText("https://nxsha.space/embed/movie/1726", 3500) ?: return
            val m = Pattern.compile("""/_next/static/chunks/([a-zA-Z0-9_-]+\.js)""").matcher(html)
            var checked = 0
            val keyPat = Pattern.compile("""41159[^}]{0,250}?"([a-f0-9]{64})"""")
            while (m.find() && checked < 6) {
                checked++
                val chunk = m.group(1).orEmpty()
                val js = fetchText("https://nxsha.space/_next/static/chunks/$chunk", 3000) ?: continue
                val km = keyPat.matcher(js)
                if (km.find()) {
                    cachedNxshaKey = km.group(1).orEmpty()
                    return
                }
            }
        } catch (_: Exception) {
            // keep existing key
        }
    }

    private fun plainError(status: Int, msg: String): WebResourceResponse {
        return WebResourceResponse(
            "text/plain",
            "UTF-8",
            status,
            "Error",
            mapOf("Access-Control-Allow-Origin" to "*"),
            ByteArrayInputStream(msg.toByteArray(Charsets.UTF_8))
        )
    }

    private fun fetchCinemetaCatalog(kind: String, catalog: String, genre: String, skip: Int): JSONArray {
        val extra = mutableListOf<String>()
        if (genre.isNotBlank()) extra.add("genre=${enc(genre)}")
        if (skip > 0) extra.add("skip=$skip")
        val suffix = if (extra.isNotEmpty()) "/${extra.joinToString("&")}" else ""
        val url = "https://v3-cinemeta.strem.io/catalog/$kind/$catalog$suffix.json"
        return fetchCinemetaFromUrl(url, kind)
    }

    private fun fetchCinemetaFromUrl(url: String, defaultType: String): JSONArray {
        val out = JSONArray()
        val json = parseJsonObject(fetchText(url, 5500)) ?: return out
        val metas = json.optJSONArray("metas") ?: return out
        for (i in 0 until metas.length()) {
            val m = metas.optJSONObject(i) ?: continue
            val item = normalizeCinemetaMeta(m, defaultType)
            if (item.optString("poster").isNotEmpty()) out.put(item)
        }
        return out
    }

    private fun normalizeCinemetaMeta(m: JSONObject, defaultType: String): JSONObject {
        val id = m.optString("imdb_id").ifBlank { m.optString("id") }
        val poster = m.optString("poster")
        return JSONObject().apply {
            put("id", id)
            put("imdb_id", id)
            put("name", m.optString("name", "Untitled"))
            put("year", m.optString("year").ifBlank { m.optString("releaseInfo").take(4) })
            put("imdbRating", m.optString("imdbRating"))
            put("poster", poster)
            put("background", m.optString("background").ifBlank { poster })
            put("genres", m.optJSONArray("genres") ?: JSONArray())
            put("description", m.optString("description"))
            put("type", m.optString("type").ifBlank { defaultType })
            put("cast", m.optJSONArray("cast") ?: JSONArray())
            put("director", m.optJSONArray("director") ?: JSONArray())
            put("runtime", m.optString("runtime"))
        }
    }

    private fun resolveTmdbFromImdb(imdbId: String, isTv: Boolean): String {
        val url = "https://fk.nxsha.xyz/api/v1/wxdb/3/find/${enc(imdbId)}?external_source=imdb_id"
        val json = parseJsonObject(fetchText(url, 3200)) ?: return ""
        val arr = if (isTv) json.optJSONArray("tv_results") else json.optJSONArray("movie_results")
        val first = arr?.optJSONObject(0)
            ?: json.optJSONArray("movie_results")?.optJSONObject(0)
            ?: json.optJSONArray("tv_results")?.optJSONObject(0)
        return first?.optInt("id", 0)?.takeIf { it > 0 }?.toString() ?: ""
    }

    private fun resolveTmdbFromTitle(title: String, isTv: Boolean): String {
        val url = "https://fk.nxsha.xyz/api/v1/wxdb/3/search/multi?query=${enc(title)}"
        val results = parseJsonObject(fetchText(url, 3200))?.optJSONArray("results") ?: return ""
        val preferred = if (isTv) "tv" else "movie"
        for (i in 0 until results.length()) {
            val r = results.optJSONObject(i) ?: continue
            if (r.optString("media_type") == preferred) {
                val id = r.optInt("id", 0)
                if (id > 0) return id.toString()
            }
        }
        return results.optJSONObject(0)?.optInt("id", 0)?.takeIf { it > 0 }?.toString() ?: ""
    }

    // =========================================================================
    // PRIMEANIME & SUBANIME
    // =========================================================================
    private fun serveAnimeHome(): WebResourceResponse {
        val cached = getCached("anime:home")
        if (cached != null) return jsonResponse(200, cached)

        val fSeries = executor.submit(Callable { parseAnimeDekhoBrowse("https://animedekho.tv/browse/?type=series") })
        val fMovies = executor.submit(Callable { parseAnimeDekhoBrowse("https://animedekho.tv/browse/?type=movies") })
        val fHindi = executor.submit(Callable { parseAnimeDekhoBrowse("https://animedekho.tv/category/hindi-dub/") })
        val fFallback = executor.submit(Callable { fetchCinemetaCatalog("series", "top", "Animation", 0) })

        var series = safeGet(fSeries, JSONArray())
        var movies = safeGet(fMovies, JSONArray())
        var hindi = safeGet(fHindi, JSONArray())
        val fallback = safeGet(fFallback, JSONArray())

        if (series.length() == 0) series = fallback
        if (hindi.length() == 0) hindi = series
        if (movies.length() == 0) movies = fetchCinemetaCatalog("movie", "top", "Animation", 0)

        val out = JSONObject().apply {
            put("success", true)
            put("series", series)
            put("movies", movies)
            put("trending", series)
            put("topRated", series)
            put("hindiDub", hindi)
        }.toString()

        if (series.length() > 0) putCached("anime:home", out, 15 * 60_000L)
        return jsonResponse(200, out)
    }

    private fun serveAnimeBrowse(cat: String): WebResourceResponse {
        val map = mapOf(
            "series" to "https://animedekho.tv/browse/?type=series",
            "movies" to "https://animedekho.tv/browse/?type=movies",
            "hindi" to "https://animedekho.tv/category/hindi-dub/",
            "tamil" to "https://animedekho.tv/category/tamil/",
            "telugu" to "https://animedekho.tv/category/telugu/",
            "anime" to "https://animedekho.tv/category/anime/",
            "cartoon" to "https://animedekho.tv/category/cartoon/"
        )
        val url = map[cat.lowercase()] ?: map["series"]!!
        var items = parseAnimeDekhoBrowse(url)
        if (items.length() == 0) {
            items = fetchCinemetaCatalog(if (cat == "movies") "movie" else "series", "top", "Animation", 0)
        }
        return jsonResponse(200, JSONObject().apply {
            put("success", true)
            put("category", cat)
            put("items", items)
        }.toString())
    }

    private fun serveAnimeSearch(q: String): WebResourceResponse {
        val clean = q.trim()
        if (clean.length < 2) return jsonResponse(200, """{"success":true,"items":[]}""")
        val out = JSONArray()
        val json = parseJsonObject(fetchText("https://animedekho.tv/wp-json/dgt/v1/suggest?q=${enc(clean)}", 4500))
        if (json != null) {
            val arr = json.optJSONArray("items") ?: JSONArray()
            for (i in 0 until arr.length()) {
                val it = arr.optJSONObject(i) ?: continue
                val title = decodeEntities(it.optString("title"))
                val itemUrl = it.optString("url")
                if (title.isBlank() || itemUrl.isBlank()) continue
                val kind = if (itemUrl.contains("/movie")) "movie" else "series"
                val slug = itemUrl.trimEnd('/').substringAfterLast("/")
                val poster = it.optString("poster")
                out.put(JSONObject().apply {
                    put("id", "anime:$kind:$slug")
                    put("imdb_id", "anime:$kind:$slug")
                    put("name", title)
                    put("year", it.optString("year").ifBlank { "2026" })
                    put("imdbRating", "8.4")
                    put("poster", poster)
                    put("background", poster)
                    put("genres", JSONArray(listOf("Anime", if (kind == "movie") "Movie" else "Series")))
                    put("description", "$title — Watch dubbed anime in HD.")
                    put("type", kind)
                    put("animeKind", kind)
                    put("animeSlug", slug)
                    val sid = it.optInt("id", 0)
                    if (sid > 0) put("seriesId", sid)
                    put("audioBadge", "Hindi Dub")
                })
            }
        }
        return jsonResponse(200, JSONObject().apply {
            put("success", true)
            put("items", out)
        }.toString())
    }

    private fun serveAnimeEpisodes(seriesId: String, season: String): WebResourceResponse {
        val json = parseJsonObject(fetchText("https://animedekho.tv/wp-json/dgt/v1/episodes?series=$seriesId&season=$season", 5000))
        val eps = JSONArray()
        if (json != null) {
            val arr = json.optJSONArray("episodes") ?: JSONArray()
            for (i in 0 until arr.length()) {
                val ep = arr.optJSONObject(i) ?: continue
                val epNum = ep.optInt("episode", i + 1)
                val sNum = ep.optInt("season", season.toIntOrNull() ?: 1)
                eps.put(JSONObject().apply {
                    put("id", "$seriesId:$sNum:$epNum")
                    put("season", sNum)
                    put("episode", epNum)
                    put("name", decodeEntities(ep.optString("name", "Episode $epNum")))
                    put("overview", decodeEntities(ep.optString("overview")))
                    val still = ep.optString("still")
                    if (still.isNotBlank()) put("thumbnail", still)
                })
            }
        }
        return jsonResponse(200, JSONObject().apply {
            put("success", true)
            put("episodes", eps)
        }.toString())
    }

    private fun serveAnimeDetail(kind: String, slug: String, titleHint: String): WebResourceResponse {
        val title = titleHint.ifBlank { slug.replace("-", " ").replaceFirstChar { it.uppercase() } }
        val tmdbId = resolveTmdbFromTitle(title, kind != "movie")
        val detail = JSONObject().apply {
            put("id", "anime:$kind:$slug")
            put("imdb_id", "anime:$kind:$slug")
            if (tmdbId.isNotEmpty()) put("tmdb_id", tmdbId)
            put("name", title)
            put("year", "2026")
            put("imdbRating", "8.4")
            put("poster", "")
            put("background", "")
            put("genres", JSONArray(listOf("Anime")))
            put("description", "$title — Multi-audio anime stream.")
            put("type", if (kind == "movie") "movie" else "series")
            put("animeKind", kind)
            put("animeSlug", slug)
        }
        return jsonResponse(200, JSONObject().apply {
            put("success", true)
            put("movie", detail)
        }.toString())
    }

    private fun serveSubAnimeHome(): WebResourceResponse {
        val cached = getCached("subanime:home")
        if (cached != null) return jsonResponse(200, cached)
        val items = fetchCinemetaCatalog("series", "top", "Animation", 0)
        val out = JSONObject().apply {
            put("success", true)
            put("spotlight", items)
            put("episodes", items)
            put("series", items)
            put("movies", fetchCinemetaCatalog("movie", "top", "Animation", 0))
            put("top10", items)
        }.toString()
        putCached("subanime:home", out, 15 * 60_000L)
        return jsonResponse(200, out)
    }

    private fun serveSubAnimeBrowse(category: String): WebResourceResponse {
        val kind = if (category == "movies") "movie" else "series"
        val items = fetchCinemetaCatalog(kind, "top", "Animation", 0)
        return jsonResponse(200, JSONObject().apply {
            put("success", true)
            put("category", category)
            put("items", items)
        }.toString())
    }

    private fun serveSubAnimeSearch(q: String): WebResourceResponse {
        return serveAnimeSearch(q)
    }

    private fun serveSubAnimeDetail(kind: String, slug: String, title: String): WebResourceResponse {
        return serveAnimeDetail(kind, slug, title)
    }

    private fun parseAnimeDekhoBrowse(url: String): JSONArray {
        val out = JSONArray()
        val html = fetchText(url, 5500) ?: return out
        val articlePat = Pattern.compile(
            """<article[^>]*>.*?<a[^>]*href="(https://animedekho\.tv/(?:series(?:-hindi)?|movie(?:s|-hindi)?|epi)/[^"]+)"[^>]*>.*?<img[^>]*src="([^"]+)"[^>]*>.*?<h2[^>]*>(.*?)</h2>.*?</article>""",
            Pattern.DOTALL or Pattern.CASE_INSENSITIVE
        )
        val m = articlePat.matcher(html)
        val seen = HashSet<String>()
        while (m.find() && out.length() < 30) {
            val href = m.group(1).orEmpty()
            val poster = m.group(2).orEmpty()
            val rawTitle = m.group(3).orEmpty().replace(Regex("<[^>]+>"), "").trim()
            val title = decodeEntities(rawTitle)
            if (title.isBlank() || href.isBlank() || !seen.add(href)) continue
            val kind = if (href.contains("/movie")) "movie" else "series"
            val slug = href.trimEnd('/').substringAfterLast("/")
            out.put(JSONObject().apply {
                put("id", "anime:$kind:$slug")
                put("imdb_id", "anime:$kind:$slug")
                put("name", title)
                put("year", "2026")
                put("imdbRating", "8.4")
                put("poster", poster)
                put("background", poster)
                put("genres", JSONArray(listOf("Anime", if (kind == "movie") "Movie" else "Series")))
                put("description", "$title — Watch dubbed anime.")
                put("type", kind)
                put("animeKind", kind)
                put("animeSlug", slug)
                put("audioBadge", "Hindi Dub")
            })
        }
        return out
    }

    // =========================================================================
    // HELPERS
    // =========================================================================
    private fun fetchText(urlStr: String, timeoutMs: Int): String? {
        return try {
            val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = timeoutMs
                readTimeout = timeoutMs
                instanceFollowRedirects = true
                setRequestProperty("User-Agent", BROWSER_UA)
                setRequestProperty("Accept", "application/json,text/html,*/*")
            }
            if (conn.responseCode in 200..299) {
                conn.inputStream.bufferedReader().use { it.readText() }
            } else {
                conn.disconnect()
                null
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun <T> safeGet(future: java.util.concurrent.Future<T>, fallback: T): T {
        return try {
            future.get()
        } catch (_: Exception) {
            fallback
        }
    }

    private fun getCached(key: String): String? {
        val entry = cache[key] ?: return null
        if (System.currentTimeMillis() < entry.expiresAt) return entry.body
        cache.remove(key)
        return null
    }

    private fun putCached(key: String, body: String, ttlMs: Long) {
        cache[key] = CacheEntry(body, System.currentTimeMillis() + ttlMs)
    }

    private fun parseJsonObject(raw: String?): JSONObject? {
        if (raw.isNullOrBlank()) return null
        val trimmed = raw.trimStart()
        if (!trimmed.startsWith("{")) return null
        return try {
            JSONObject(trimmed)
        } catch (_: Exception) {
            null
        }
    }

    private fun enc(s: String): String = URLEncoder.encode(s, "UTF-8")

    private fun decodeEntities(s: String): String {
        return s.replace("&quot;", "\"")
            .replace("&#039;", "'")
            .replace("&#8217;", "'")
            .replace("&amp;", "&")
            .replace("&lt;", "<")
            .replace("&gt;", ">")
    }

    private fun jsonResponse(status: Int, body: String): WebResourceResponse {
        val headers = mapOf(
            "Access-Control-Allow-Origin" to "*",
            "Cache-Control" to "no-store"
        )
        return WebResourceResponse(
            "application/json",
            "UTF-8",
            status,
            if (status in 200..299) "OK" else "Error",
            headers,
            ByteArrayInputStream(body.toByteArray(Charsets.UTF_8))
        )
    }
}
