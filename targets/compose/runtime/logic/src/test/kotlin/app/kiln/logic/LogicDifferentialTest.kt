package app.kiln.logic

import app.kiln.logic.diff.LogicDiffRunner
import mockwebserver3.Dispatcher
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import mockwebserver3.RecordedRequest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class LogicDifferentialTest {
    @Test
    fun allDifferentialFixturesMatchExpectedOnJvm() {
        val results = MockWebServer().use { server ->
            server.dispatcher = object : Dispatcher() {
                override fun dispatch(request: RecordedRequest): MockResponse = when (request.url.encodedPath) {
                    "/catalog" -> MockResponse.Builder()
                        .addHeader("X-Row", "trending")
                        .addHeader("Set-Cookie", "session=fixture-hidden")
                        .addHeader("Set-Cookie2", "legacy=fixture-hidden")
                        .body("{\"title\":\"catalog\",\"received\":" +
                            kilnJsonQuoteString(request.headers["x-fixture"] + ":" + request.body?.utf8()) + "}")
                        .build()
                    "/row" -> MockResponse.Builder().body("catalog data").build()
                    else -> MockResponse.Builder().code(404).body("missing").build()
                }
            }
            server.start()
            KilnCommands.register("catalog.rows") { args ->
                val row = kilnJsonExpectString(kilnJsonExpectField(kilnJsonExpectObject(args, "$"), "row", "$"), "$")
                when (row) {
                    "disabled" -> KilnInvokeResult_error(KilnJsonObj(linkedMapOf("code" to KilnJsonStr("disabled"))))
                    "invalid" -> KilnInvokeResult_ok(KilnJsonBool(false))
                    "failure" -> error("fixture handler failure")
                    else -> KilnInvokeResult_ok(KilnJsonObj(linkedMapOf("title" to KilnJsonStr("Trending"))))
                }
            }.use {
                LogicDiffRunner.runAll(server.url("/").toString().removeSuffix("/"))
            }
        }
        assertTrue("Expected at least 125 fixtures, got ${results.size}", results.size >= 125)

        val outDir = System.getProperty("kiln.logic.diff.out")
        if (!outDir.isNullOrBlank()) {
            val dir = File(outDir)
            dir.mkdirs()
            val json = buildString {
                append("{\n")
                val entries = results.entries.toList()
                for ((idx, entry) in entries.withIndex()) {
                    val comma = if (idx < entries.size - 1) "," else ""
                    append("  \"${escapeJson(entry.key)}\": \"${escapeJson(entry.value)}\"$comma\n")
                }
                append("}\n")
            }
            File(dir, "jvm-results.json").writeText(json, Charsets.UTF_8)
            val trace = LogicDiffRunner.captureStackProbeTrace()
            File(dir, "jvm-stacktrace.txt").writeText(trace, Charsets.UTF_8)
        }

        val failures = mutableListOf<String>()
        for (fixture in LogicDiffRunner.fixtures) {
            val actual = results[fixture.id]
            if (actual != fixture.expected) {
                failures.add("${fixture.id}: expected <${fixture.expected}> but was <$actual>")
            }
        }
        assertEquals("Differential JVM fixture mismatches:\n" + failures.joinToString("\n"), emptyList<String>(), failures)
    }

    @Test
    fun runtimeExceptionStackTraceIncludesGeneratedKotlinLine() {
        val trace = LogicDiffRunner.captureStackProbeTrace()
        assertTrue("Stack trace should contain Stack_probeLogic.kt:<line>, got:\n$trace",
            Regex("""Stack_probeLogic\.kt:\d+""").containsMatchIn(trace))
    }

    private fun escapeJson(s: String): String = buildString {
        for (ch in s) {
            when (ch) {
                '\\' -> append("\\\\")
                '"' -> append("\\\"")
                '\n' -> append("\\n")
                '\r' -> append("\\r")
                '\t' -> append("\\t")
                else -> append(ch)
            }
        }
    }
}
