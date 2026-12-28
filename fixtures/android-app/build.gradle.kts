plugins {
    id("com.android.application") version "9.5.1"
    id("org.jetbrains.kotlin.plugin.compose") version "2.4.21"
    id("app.kiln.android")
}

android {
    namespace = "app.kiln.fixture"
    compileSdk { version = release(37) { minorApiLevel = 1 } }
    defaultConfig {
        applicationId = "app.kiln.fixture"
        minSdk = 28
        targetSdk = 36
        testInstrumentationRunner = "app.kiln.fixture.DataSmokeRunner"
    }
    buildFeatures { compose = true }
    buildTypes { getByName("release") { isMinifyEnabled = true } }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_21
        targetCompatibility = JavaVersion.VERSION_21
    }
}

kotlin { jvmToolchain(21) }

// Everything the CLI loads while it compiles: a change to any of it must regenerate the sources.
val compilerSources = files(
    "../../.nvmrc",
    "../../pnpm-lock.yaml",
    fileTree("../../spec") { include("css/catalog.json", "css/dialect.json", "css/tokens-v2.json", "diagnostics.json") },
    fileTree("../../core") { include("ir/**", "style/**", "logic/**", "parse/**", "target/**", "api/*.d.ts", "api/keys.json", "package.json") },
    fileTree("../../cli") { include("bin/**", "src/**", "package.json") },
    fileTree("../../targets") { include("compose/emit/**", "compose/index.ts", "compose/check.ts", "compose/platforms.d.ts", "web/platforms.d.ts", "compose/package.json", "web/emit/**", "web/index.ts", "web/package.json") },
)

kiln {
    config.set(layout.projectDirectory.file("../basic/kiln.config.json"))
    cli.set(layout.projectDirectory.file("../../cli/bin/kiln.mjs"))
    compilerInputs.from(compilerSources)
}

dependencies {
    implementation(platform("androidx.compose:compose-bom:2026.12.00"))
    implementation("androidx.compose.material3:material3")
    implementation("androidx.activity:activity-compose:1.13.0")
    implementation("app.kiln:kiln-runtime-compose:0.1.0")
}

val scenarioOutput = layout.buildDirectory.dir("generated/kiln-scenario")
abstract class GenerateScenario : Exec() {
    @get:OutputDirectory
    abstract val destination: DirectoryProperty
}
val generateScenarioSources = tasks.register<GenerateScenario>("generateScenarioSources") {
    inputs.files(fileTree("../basic/scenario"), file("../basic/scenario.kiln.config.json"), file("../basic/theme.json"))
    inputs.files(compilerSources)
    destination.set(scenarioOutput)
    commandLine(
        "node", file("../../cli/bin/kiln.mjs"), "build",
        "--config", file("../basic/scenario.kiln.config.json"),
        "--target", "compose",
        "--out", scenarioOutput.get().asFile,
    )
}
// Фикстуры компилятора (item5, item19a-*, item19b, item81): их Kotlin обязан компилироваться.
val generateFixtureSources = tasks.register<GenerateScenario>("generateFixtureSources") {
    inputs.files(fileTree("..") { include("item5/**", "item19a-r2/**", "item19a-r3/**", "item19b/**", "item81/**"); exclude("**/node_modules/**") })
    inputs.files("generate-fixtures.mjs", compilerSources)
    inputs.files(fileTree("../eval28"), fileTree("../kiln33"), fileTree("../kiln34"), file("../../conformance/scripts/kiln34-project.mjs"), fileTree("../basic") { include("package.json") })
    inputs.files(fileTree("../../docs/guide"), "../../README.md", "../../llms.txt")
    inputs.files("../../tools/docs.mjs", "../../tools/docs-examples.mjs", "../../tools/docs-fixes.json")
    destination.set(layout.buildDirectory.dir("generated/kiln-fixtures"))
    commandLine("node", file("generate-fixtures.mjs"), layout.buildDirectory.dir("generated/kiln-fixtures").get().asFile)
}
androidComponents.onVariants(androidComponents.selector().withBuildType("debug")) { variant ->
    variant.sources.kotlin?.addGeneratedSourceDirectory(generateScenarioSources, GenerateScenario::destination)
    variant.sources.kotlin?.addGeneratedSourceDirectory(generateFixtureSources, GenerateScenario::destination)
}
