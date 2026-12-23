package app.kiln.gradle

import java.io.File
import java.nio.file.Files
import org.gradle.testkit.runner.GradleRunner
import org.gradle.testkit.runner.TaskOutcome
import org.testng.Assert.*
import org.testng.annotations.Test

class KilnPluginTest {
    private val root = File(System.getProperty("kiln.root"))

    private fun project(parent: File, name: String, cache: File): File {
        val dir = File(parent, name).apply { mkdirs() }
        File(root, "fixtures/basic").copyRecursively(File(dir, "basic"), overwrite = true)
        File(dir, "settings.gradle.kts").writeText("""
            pluginManagement { includeBuild("${File(root, "targets/compose/gradle-plugin").invariantSeparatorsPath}"); repositories { google(); mavenCentral(); gradlePluginPortal() } }
            dependencyResolutionManagement { repositories { google(); mavenCentral() } }
            buildCache { local { directory = file("${cache.invariantSeparatorsPath}") } }
            rootProject.name = "kiln-test"
        """.trimIndent())
        File(dir, "build.gradle.kts").writeText("""
            plugins { id("com.android.application") version "9.5.1"; id("app.kiln.android") }
            android { namespace = "app.kiln.test"; compileSdk { version = release(37) { minorApiLevel = 1 } }; defaultConfig { minSdk = 28 } }
            kiln {
                config.set(layout.projectDirectory.file("basic/kiln.config.json"))
                cli.set(file("${File(root, "cli/bin/kiln.mjs").invariantSeparatorsPath}"))
            }
        """.trimIndent())
        return dir
    }

    private fun run(dir: File, fail: Boolean = false, cache: Boolean = false): org.gradle.testkit.runner.BuildResult {
        val args = mutableListOf("compileKilnDebug", "--stacktrace")
        if (cache) args.add("--build-cache")
        val runner = GradleRunner.create().withProjectDir(dir).withArguments(args)
        return if (fail) runner.buildAndFail() else runner.build()
    }

    @Test fun inputsDeletionAndDiagnostics() {
        val temp = Files.createTempDirectory("kiln-testkit-").toFile()
        try {
            val dir = project(temp, "first", File(temp, "cache"))
            val source = File(dir, "basic/src/screens/Home.tsx")
            val tokens = File(dir, "basic/theme.json")
            val config = File(dir, "basic/kiln.config.json")
            fun outcome() = run(dir).task(":compileKilnDebug")!!.outcome
            assertEquals(TaskOutcome.SUCCESS, outcome())
            assertEquals(TaskOutcome.UP_TO_DATE, outcome())
            source.appendText("\n// changed\n")
            assertEquals(TaskOutcome.SUCCESS, outcome())
            tokens.writeText(tokens.readText().replace("112px", "113px"))
            assertEquals(TaskOutcome.SUCCESS, outcome())
            config.appendText("\n")
            assertEquals(TaskOutcome.SUCCESS, outcome())
            val generated = File(dir, "build/generated/kiln/debug/compose/m_screens/m_Home_2e_tsx/Screen_Home.kt")
            assertTrue(generated.isFile, "generated screen missing: $generated")
            assertTrue(source.delete())
            assertEquals(TaskOutcome.SUCCESS, outcome())
            assertFalse(generated.exists())
            source.writeText("export function Home() { const invalid: string = 123; return <Box />; }\n")
            val result = run(dir, fail = true)
            assertEquals(TaskOutcome.FAILED, result.task(":compileKilnDebug")!!.outcome)
            assertTrue(Regex("screens/Home\\.tsx:\\d+:\\d+: error KFR0001").containsMatchIn(result.output), result.output)
        } finally { temp.deleteRecursively() }
    }

    // A file outside the project folder is an input of the up-to-date check and of the cache key.
    @Test fun externalSourcesAreInputs() {
        val temp = Files.createTempDirectory("kiln-external-").toFile()
        try {
            val dir = project(temp, "first", File(temp, "cache"))
            File(root, "fixtures/external").copyRecursively(File(temp, "external"))
            // A copy, never a symbolic link: deleteRecursively follows links into the repository.
            File(root, "fixtures/basic/node_modules/@plasma-media/kiln")
                .copyRecursively(File(temp, "external/node_modules/@plasma-media/kiln"))
            val build = File(dir, "build.gradle.kts")
            build.writeText(build.readText().replace("basic/kiln.config.json", "../external/app/kiln.config.json"))
            val source = File(temp, "external/lib/suffix.ts")
            val original = source.readText()
            fun outcome() = run(dir, cache = true).task(":compileKilnDebug")!!.outcome
            assertEquals(TaskOutcome.SUCCESS, outcome())
            assertEquals(TaskOutcome.UP_TO_DATE, outcome())
            source.writeText(original.replace("SUFFIX", "CHANGED"))
            assertEquals(TaskOutcome.SUCCESS, outcome())
            val generated = File(dir, "build/generated/kiln/debug/compose/kiln/generated/logic/m_kilnext/m_up2/m_lib/m_suffix/SuffixLogic.kt")
            assertTrue("CHANGED" in generated.readText())
            source.writeText(original)
            File(dir, "build").deleteRecursively()
            assertEquals(TaskOutcome.FROM_CACHE, outcome())
            assertTrue("SUFFIX" in generated.readText())
        } finally { temp.deleteRecursively() }
    }

    @Test fun cacheIsRelocatable() {
        val temp = Files.createTempDirectory("kiln-cache-").toFile()
        try {
            val cache = File(temp, "cache")
            val first = project(temp, "first", cache)
            val second = project(temp, "second", cache)
            assertEquals(TaskOutcome.SUCCESS, run(first, cache = true).task(":compileKilnDebug")!!.outcome)
            assertEquals(TaskOutcome.FROM_CACHE, run(second, cache = true).task(":compileKilnDebug")!!.outcome)
            assertTrue(File(second, "build/generated/kiln/debug/manifest.json").isFile)
        } finally { temp.deleteRecursively() }
    }
}
