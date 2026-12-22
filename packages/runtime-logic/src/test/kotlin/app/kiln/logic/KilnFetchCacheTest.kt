package app.kiln.logic

import com.sun.net.httpserver.HttpServer
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Test
import java.net.InetSocketAddress
import java.nio.file.Files
import java.util.concurrent.atomic.AtomicInteger

class KilnFetchCacheTest {
    @Test
    fun diskCacheIsOffByDefaultAndCachesWhenEnabled() = runBlocking {
        val hits = AtomicInteger(0)
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        server.createContext("/data.json") { exchange ->
            val n = hits.incrementAndGet()
            val body = """{"hit":$n}""".toByteArray()
            exchange.responseHeaders.add("Cache-Control", "max-age=3600")
            exchange.responseHeaders.add("Content-Type", "application/json")
            exchange.sendResponseHeaders(200, body.size.toLong())
            exchange.responseBody.use { it.write(body) }
        }
        server.start()
        val cacheDir = Files.createTempDirectory("kiln-fetch-cache-test").toFile()
        val url = "http://127.0.0.1:${server.address.port}/data.json"
        try {
            configureKilnFetchCache(null)
            val a1 = kilnFetch(url).text()
            val a2 = kilnFetch(url).text()
            assertEquals("""{"hit":1}""", a1)
            assertEquals("""{"hit":2}""", a2)
            assertEquals(2, hits.get())

            configureKilnFetchCache(cacheDir, 1024L * 1024L)
            val b1 = kilnFetch(url).text()
            val b2 = kilnFetch(url).text()
            assertEquals("""{"hit":3}""", b1)
            assertEquals("""{"hit":3}""", b2)
            assertEquals(3, hits.get())
        } finally {
            configureKilnFetchCache(null)
            server.stop(0)
            cacheDir.deleteRecursively()
        }
    }
}
