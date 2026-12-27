package app.kiln.gradle

import java.io.File
import java.nio.file.Files
import java.util.zip.ZipFile
import org.gradle.testkit.runner.GradleRunner
import org.testng.Assert.*
import org.testng.annotations.Test

/** The binary baseline profile of a release APK, read back through the R8 mapping. */
class KilnProfileTest {
    private val root = File(System.getProperty("kiln.root"))

    private fun path(relative: String) = File(root, relative).invariantSeparatorsPath

    private fun profgen(): File {
        val sdk = checkNotNull(System.getenv("ANDROID_HOME") ?: System.getenv("ANDROID_SDK_ROOT")) { "ANDROID_HOME is not set" }
        return File(sdk, "cmdline-tools/latest/bin/profgen").also { check(it.canExecute()) { "profgen is missing: $it" } }
    }

    /** Methods and classes the profile inside the APK names, with the names of before R8. */
    private fun profile(dir: File): List<String> {
        val apk = File(dir, "build/outputs/apk/release").listFiles()!!.single { it.extension == "apk" }
        val binary = File(dir, "build/baseline.prof")
        ZipFile(apk).use { zip ->
            val entry = checkNotNull(zip.getEntry("assets/dexopt/baseline.prof")) { "no profile in $apk" }
            zip.getInputStream(entry).use { input -> binary.outputStream().use(input::copyTo) }
            assertNotNull(zip.getEntry("META-INF/androidx.profileinstaller_profileinstaller.version"), "no profileinstaller")
        }
        val text = File(dir, "build/profile.txt")
        val process = ProcessBuilder(
            profgen().path, "dumpProfile", "--profile", binary.path, "--apk", apk.path,
            "--map", File(dir, "build/outputs/mapping/release/mapping.txt").path, "--output", text.path,
        ).redirectErrorStream(true).start()
        val log = process.inputStream.readBytes().decodeToString()
        assertEquals(process.waitFor(), 0, log)
        return text.readLines()
    }

    private fun assertMethods(rules: List<String>, prefix: String) =
        assertTrue(rules.any { it.startsWith("HSPL$prefix") && "->" in it }, "no methods of $prefix in the profile")

    @Test fun releaseApkCarriesRulesOfRuntimeAndScreens() {
        val dir = Files.createTempDirectory("kiln-profile-").toFile()
        try {
            val src = File(dir, "ui/src").apply { mkdirs() }
            // Contracts outside kiln.generated: the rules must follow what the compiler prints.
            File(dir, "ui/kiln.config.json").writeText(
                """{"sourceRoot":"src","tsconfig":"tsconfig.json","translations":"locale","contractsPackage":"app.kiln.profile.contracts"}""",
            )
            File(root, "fixtures/basic/locale").copyRecursively(File(dir, "ui/locale"))
            File(dir, "ui/tsconfig.json").writeText("""
                {
                  "compilerOptions": {
                    "target": "ES2022", "lib": ["ES2023", "DOM"], "module": "ESNext", "moduleResolution": "bundler",
                    "jsx": "preserve", "jsxImportSource": "@plasma-media/kiln", "strict": true, "noEmit": true,
                    "paths": {
                      "@plasma-media/kiln": ["${path("cli/types.d.ts")}"],
                      "@plasma-media/kiln/jsx-runtime": ["${path("cli/jsx-runtime.d.ts")}"]
                    }
                  },
                  "include": ["src"]
                }
            """.trimIndent())
            File(dir, "settings.gradle.kts").writeText("""
                pluginManagement {
                    includeBuild("${path("targets/compose/gradle-plugin")}")
                    repositories { google(); mavenCentral(); gradlePluginPortal() }
                }
                dependencyResolutionManagement { repositories { google(); mavenCentral() } }
                rootProject.name = "kiln-profile-test"
                includeBuild("${path("targets/compose/runtime/logic")}")
                includeBuild("${path("targets/compose/runtime/ui")}")
            """.trimIndent())
            File(dir, "gradle.properties").writeText("org.gradle.jvmargs=-Xmx3g\n")
            File(dir, "build.gradle.kts").writeText("""
                plugins {
                    id("com.android.application") version "9.5.1"
                    id("org.jetbrains.kotlin.plugin.compose") version "2.4.21"
                    id("app.kiln.android")
                }
                android {
                    namespace = "app.kiln.profile"
                    compileSdk { version = release(37) { minorApiLevel = 1 } }
                    defaultConfig { minSdk = 28; targetSdk = 36 }
                    buildTypes { getByName("release") {
                        isMinifyEnabled = true
                        signingConfig = signingConfigs.getByName("debug")
                        proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
                    } }
                    buildFeatures { compose = true }
                    lint { checkReleaseBuilds = false }
                    compileOptions { sourceCompatibility = JavaVersion.VERSION_21; targetCompatibility = JavaVersion.VERSION_21 }
                }
                kotlin { jvmToolchain(21) }
                kiln {
                    config.set(layout.projectDirectory.file("ui/kiln.config.json"))
                    cli.set(file("${path("cli/bin/kiln.mjs")}"))
                }
                dependencies {
                    implementation(platform("androidx.compose:compose-bom:2026.12.00"))
                    implementation("androidx.activity:activity-compose:1.13.0")
                    implementation("app.kiln:kiln-runtime-compose:0.1.0")
                }
            """.trimIndent())
            File(dir, "src/main/AndroidManifest.xml").apply { parentFile.mkdirs() }.writeText("""
                <manifest xmlns:android="http://schemas.android.com/apk/res/android">
                    <application><activity android:name=".MainActivity" android:exported="true" /></application>
                </manifest>
            """.trimIndent())
            File(dir, "src/main/kotlin/app/kiln/profile/MainActivity.kt").apply { parentFile.mkdirs() }.writeText("""
                package app.kiln.profile

                import androidx.activity.ComponentActivity
                import androidx.activity.compose.setContent

                class MainActivity : ComponentActivity() {
                    override fun onCreate(state: android.os.Bundle?) {
                        super.onCreate(state)
                        app.kiln.profile.contracts.setLocale("ru")
                        setContent { kiln.generated.m_screens.m_Home_2e_tsx.Screen_Home() }
                    }
                }
            """.trimIndent())
            val home = File(src, "screens/Home.tsx").apply { parentFile.mkdirs() }
            // A logic module over a list, so that app.kiln.logic survives R8.
            File(src, "model/label.ts").apply { parentFile.mkdirs() }.writeText(
                """export function label(n: number): string { return [n, n + 1].map((x) => String(x)).join(","); }""" + "\n",
            )
            val body = """const [n, setN] = createSignal(0); return <button onClick={() => setN(n() + 1)}><div>{label(n())}</div></button>;"""
            val imports = """import { createSignal } from "@plasma-media/kiln"; import { label } from "../model/label";"""
            home.writeText("$imports export function Home() { $body }\n")

            fun build(): List<String> {
                GradleRunner.create().withProjectDir(dir).withArguments("assembleRelease", "--stacktrace").build()
                return profile(dir)
            }

            val first = build()
            // R8 moves a few methods of library rules into runtime classes, so one method proves nothing.
            val runtime = first.count { it.startsWith("HSPLapp/kiln/runtime/") && "->" in it }
            assertTrue(runtime > 50, "$runtime methods of app/kiln/runtime/ in the profile")
            assertMethods(first, "app/kiln/logic/")
            assertMethods(first, "kiln/generated/m_screens/m_Home_2e_tsx/")
            assertMethods(first, "app/kiln/profile/contracts/")
            assertEquals(first.filter { "app/kiln/profile/MainActivity" in it.substringBefore("->") }.joinToString("\n"), "", "a rule outside the generated packages")
            assertFalse(first.any { "m_About_2e_tsx" in it })

            // A new screen: nothing but its source and its use.
            File(src, "screens/About.tsx").writeText(
                """export function About() { return <div><button onClick={() => {}}><div /></button></div>; }""" + "\n",
            )
            home.writeText("import { About } from \"./About\"; $imports export function Home() { return <div><About /></div>; }\n")
            assertMethods(build(), "kiln/generated/m_screens/m_About_2e_tsx/")
        } finally { dir.deleteRecursively() }
    }
}
