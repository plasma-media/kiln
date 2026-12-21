package app.kiln.gradle

import groovy.json.JsonSlurper
import java.io.File
import java.net.URI
import org.gradle.api.logging.Logger
import org.gradle.api.logging.StandardOutputListener

internal class KilnDiagnostics(private val output: File, private val logger: Logger) : StandardOutputListener {
    private val pattern = Regex("""^([ew]): (file:/.*?\.kt):(\d+):(\d+)\s+(.*)$""")
    private val seen = mutableSetOf<String>()

    override fun onOutput(output: CharSequence) {
        output.lineSequence().forEach { line ->
            val translated = translate(line.trim()) ?: return@forEach
            if (seen.add(translated)) logger.lifecycle(translated)
        }
    }

    internal fun translate(line: String): String? {
        val match = pattern.matchEntire(line) ?: return null
        val (level, uri, lineNumber, columnNumber, message) = match.destructured
        val file = runCatching { File(URI(uri)).canonicalFile }.getOrNull() ?: return null
        val root = output.canonicalFile
        if (!file.toPath().startsWith(root.toPath())) return null
        val sidecar = File(file.parentFile, "${file.name}.map.json")
        if (!sidecar.isFile) return null
        val data = runCatching { JsonSlurper().parse(sidecar) as? Map<*, *> }.getOrNull() ?: return null
        val row = lineNumber.toInt()
        val column = columnNumber.toInt()
        val mappings = (data["mappings"] as? List<*>)?.filterIsInstance<Map<*, *>>().orEmpty()
        val loc = mappings.asSequence().filter { entry ->
            val startLine = entry["kotlinLine"] as? Int ?: return@filter false
            val endLine = entry["kotlinEndLine"] as? Int ?: startLine
            val startColumn = entry["kotlinColumn"] as? Int ?: 1
            val endColumn = entry["kotlinEndColumn"] as? Int ?: Int.MAX_VALUE
            row in startLine..endLine && (row > startLine || column >= startColumn) &&
                (row < endLine || column < endColumn)
        }.minWithOrNull(
            compareByDescending<Map<*, *>> { (it["kotlinLine"] as? Int) ?: 0 }
                .thenByDescending { (it["kotlinColumn"] as? Int) ?: 1 }
                .thenBy { (it["kotlinEndLine"] as? Int) ?: (it["kotlinLine"] as? Int) ?: Int.MAX_VALUE }
                .thenBy { (it["kotlinEndColumn"] as? Int) ?: Int.MAX_VALUE }
        ) ?: return null
        val generated = file.relativeTo(root).invariantSeparatorsPath
        val severity = if (level == "e") "error" else "warning"
        return "${loc["sourceFile"]}:${loc["sourceLine"]}:${loc["sourceColumn"]}: $severity K401 [compose]: $message (generated $generated:$row:$column)"
    }
}
