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
            source.writeText("export function Home() { const invalid: string = 123; return <div />; }\n")
            val result = run(dir, fail = true)
            assertEquals(TaskOutcome.FAILED, result.task(":compileKilnDebug")!!.outcome)
            assertTrue(Regex("screens/Home\\.tsx:\\d+:\\d+: error KFR0001").containsMatchIn(result.output), result.output)
        } finally { temp.deleteRecursively() }
    }

    // A warning of the compiler is printed and the build succeeds.
    @Test fun compilerWarningsReachTheBuildLog() {
        val temp = Files.createTempDirectory("kiln-warning-").toFile()
        try {
            val dir = project(temp, "first", File(temp, "cache"))
            File(dir, "basic/src/screens/Home.tsx").writeText(
                "import { FocusGroup } from \"@plasma-media/kiln\";\n" +
                "export function Home() { return <div><FocusGroup id=\"g\" targets={[\"a\"]} /><button id=\"a\" /><button id=\"lost\" /></div>; }\n")
            val result = run(dir)
            assertEquals(TaskOutcome.SUCCESS, result.task(":compileKilnDebug")!!.outcome)
            assertTrue(Regex("screens/Home\\.tsx:2:\\d+: warning KFOC0005: ").containsMatchIn(result.output), result.output)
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

    // KILN-41/7: consecutive Kotlin compilations must survive type-only modules, added modules,
    // modules becoming type-only/empty, and removed modules without incremental Unresolved reference errors.
    @Test fun incrementalKotlinCompilationHandlesTypeOnlyAddedRemovedAndEmptiedModules() {
        val temp = Files.createTempDirectory("kiln-incr-kt-").toFile()
        try {
            val dir = File(temp, "app").apply { mkdirs() }
            val src = File(dir, "ui/src").apply { mkdirs() }
            File(dir, "ui/kiln.config.json").writeText("""{"sourceRoot":"src","tsconfig":"tsconfig.json"}""")
            File(dir, "ui/tsconfig.json").writeText("""
                {
                  "compilerOptions": {
                    "target": "ES2022", "lib": ["ES2023", "DOM"], "module": "ESNext", "moduleResolution": "bundler",
                    "jsx": "preserve", "jsxImportSource": "@plasma-media/kiln", "strict": true, "noEmit": true,
                    "paths": {
                      "@plasma-media/kiln": ["${File(root, "cli/types.d.ts").invariantSeparatorsPath}"],
                      "@plasma-media/kiln/jsx-runtime": ["${File(root, "cli/jsx-runtime.d.ts").invariantSeparatorsPath}"]
                    }
                  },
                  "include": ["src"]
                }
            """.trimIndent())
            File(dir, "settings.gradle.kts").writeText("""
                pluginManagement {
                    includeBuild("${File(root, "targets/compose/gradle-plugin").invariantSeparatorsPath}")
                    repositories { google(); mavenCentral(); gradlePluginPortal() }
                }
                dependencyResolutionManagement { repositories { google(); mavenCentral() } }
                rootProject.name = "kiln-incr-test"
                includeBuild("${File(root, "targets/compose/runtime/logic").invariantSeparatorsPath}")
                includeBuild("${File(root, "targets/compose/runtime/ui").invariantSeparatorsPath}")
            """.trimIndent())
            File(dir, "build.gradle.kts").writeText("""
                plugins {
                    id("com.android.application") version "9.5.1"
                    id("org.jetbrains.kotlin.plugin.compose") version "2.4.21"
                    id("app.kiln.android")
                }
                android {
                    namespace = "app.kiln.incr"
                    compileSdk { version = release(37) { minorApiLevel = 1 } }
                    defaultConfig { minSdk = 28; targetSdk = 36 }
                    buildFeatures { compose = true }
                    compileOptions { sourceCompatibility = JavaVersion.VERSION_21; targetCompatibility = JavaVersion.VERSION_21 }
                }
                kotlin { jvmToolchain(21) }
                kiln {
                    config.set(layout.projectDirectory.file("ui/kiln.config.json"))
                    cli.set(file("${File(root, "cli/bin/kiln.mjs").invariantSeparatorsPath}"))
                }
                dependencies {
                    implementation(platform("androidx.compose:compose-bom:2026.12.00"))
                    implementation("app.kiln:kiln-runtime-compose:0.1.0")
                }
            """.trimIndent())
            File(dir, "src/main/AndroidManifest.xml").apply { parentFile.mkdirs() }
                .writeText("""<manifest />""")

            val types = File(src, "types.ts")
            val helper = File(src, "helper.ts")
            val home = File(src, "Home.tsx")
            types.writeText("""export type Mode = "a" | "b";""" + "\n")
            helper.writeText("""import type { Mode } from "./types"; export function show(m: Mode): string { return m; }""" + "\n")
            home.writeText("""import type { Mode } from "./types"; import { show } from "./helper"; export function Home() { const m: Mode = "a"; return <div>{show(m)}</div>; }""" + "\n")

            fun compileKotlin(): TaskOutcome {
                val res = GradleRunner.create().withProjectDir(dir)
                    .withArguments("compileDebugKotlin", "--stacktrace").build()
                return res.task(":compileDebugKotlin")!!.outcome
            }

            // 1. Clean build with type-only module
            assertEquals(TaskOutcome.SUCCESS, compileKotlin())
            // 2. Incremental edit to Home.tsx (repro of 07-type-only-module)
            home.writeText("""import type { Mode } from "./types"; import { show } from "./helper"; export function Home() { const m: Mode = "b"; return <div id="root">{show(m)}</div>; }""" + "\n")
            assertEquals(TaskOutcome.SUCCESS, compileKotlin())
            // 3. New module appears
            val extra = File(src, "extra.ts")
            extra.writeText("""export function badge(): string { return "ok"; }""" + "\n")
            home.writeText("""import type { Mode } from "./types"; import { show } from "./helper"; import { badge } from "./extra"; export function Home() { const m: Mode = "b"; return <div id="root">{show(m) + badge()}</div>; }""" + "\n")
            assertEquals(TaskOutcome.SUCCESS, compileKotlin())
            // 4. Module empties (becomes type-only)
            extra.writeText("""export type Badge = "ok" | "no";""" + "\n")
            home.writeText("""import type { Mode } from "./types"; import type { Badge } from "./extra"; import { show } from "./helper"; export function Home() { const m: Mode = "b"; const b: Badge = "ok"; return <div id="root">{show(m) + b}</div>; }""" + "\n")
            assertEquals(TaskOutcome.SUCCESS, compileKotlin())
            // 5. Module disappears
            assertTrue(extra.delete())
            home.writeText("""import type { Mode } from "./types"; import { show } from "./helper"; export function Home() { const m: Mode = "a"; return <div id="root">{show(m)}</div>; }""" + "\n")
            assertEquals(TaskOutcome.SUCCESS, compileKotlin())
        } finally { temp.deleteRecursively() }
    }
}
