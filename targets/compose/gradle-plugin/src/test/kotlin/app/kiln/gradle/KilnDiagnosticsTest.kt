package app.kiln.gradle

import java.io.File
import java.nio.file.Files
import org.gradle.api.logging.Logging
import org.testng.Assert.assertEquals
import org.testng.Assert.assertNull
import org.testng.annotations.Test

class KilnDiagnosticsTest {
    @Test
    fun selectsNarrowestMultilineNestedSpan() {
        val root = Files.createTempDirectory("kiln-diag-test").toFile()
        try {
            val dir = File(root, "compose/m_screens").apply { mkdirs() }
            val kt = File(dir, "Screen_Trace.kt").apply { writeText("// generated\n") }
            File(dir, "Screen_Trace.kt.map.json").writeText(
                """
                {
                  "version": 1,
                  "generatedFile": "Screen_Trace.kt",
                  "mappings": [
                    {
                      "kotlinLine": 120,
                      "kotlinColumn": 50,
                      "kotlinEndLine": 128,
                      "kotlinEndColumn": 10,
                      "sourceFile": "screens/Trace.tsx",
                      "sourceLine": 43,
                      "sourceColumn": 20
                    },
                    {
                      "kotlinLine": 123,
                      "kotlinColumn": 28,
                      "kotlinEndLine": 123,
                      "kotlinEndColumn": 45,
                      "sourceFile": "screens/Trace.tsx",
                      "sourceLine": 46,
                      "sourceColumn": 11
                    }
                  ]
                }
                """.trimIndent(),
            )
            val diag = KilnDiagnostics(root, Logging.getLogger(KilnDiagnosticsTest::class.java))
            val line = "e: ${kt.toURI()} :123:30 Unresolved reference".replace(" :", ":")
            val translated = diag.translate(line)
            assertEquals(
                translated,
                "screens/Trace.tsx:46:11: error K401 [compose]: Unresolved reference (generated compose/m_screens/Screen_Trace.kt:123:30)",
            )
            // Unmapped line returns null.
            assertNull(diag.translate("e: ${kt.toURI()}:1:1 Unmapped boilerplate"))
        } finally {
            root.deleteRecursively()
        }
    }
}
