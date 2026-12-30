plugins {
    id("com.android.library") version "9.5.1"
    id("org.jetbrains.kotlin.plugin.compose") version "2.4.21"
}

group = "app.kiln"
version = "0.1.0"

kotlin { jvmToolchain(21) }

providers.gradleProperty("kilnComposeReports").orNull?.let { dir ->
    composeCompiler {
        reportsDestination.set(file(dir))
        metricsDestination.set(file(dir))
    }
}

android {
    namespace = "app.kiln.runtime"
    compileSdk { version = release(37) { minorApiLevel = 1 } }
    defaultConfig { minSdk = 28 }
    buildFeatures { compose = true }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_21
        targetCompatibility = JavaVersion.VERSION_21
    }
    testOptions.unitTests.isIncludeAndroidResources = true
}

dependencies {
    api("app.kiln:kiln-runtime-logic:0.1.0")
    api(platform("androidx.compose:compose-bom:2026.12.00"))
    api("org.jetbrains.kotlinx:kotlinx-coroutines-core:1.11.0")
    api("androidx.compose.ui:ui")
    api("androidx.compose.foundation:foundation")
    api("androidx.navigation3:navigation3-runtime:1.2.1")
    implementation("androidx.activity:activity-compose:1.13.0")
    implementation("io.coil-kt.coil3:coil-compose:3.6.3")
    implementation("io.coil-kt.coil3:coil-network-okhttp:3.6.3")
    testImplementation("androidx.compose.material3:material3")
    testImplementation("androidx.compose.ui:ui-test-junit4:1.13.1")
    testImplementation("androidx.compose.ui:ui-test-manifest:1.13.1")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.robolectric:robolectric:4.16.1")
    testImplementation("io.github.takahirom.roborazzi:roborazzi:1.82.0")
    testImplementation("io.github.takahirom.roborazzi:roborazzi-compose:1.82.0")
}

tasks.withType<Test>().configureEach {
    val fixtureDir = layout.projectDirectory.dir("../../../../conformance")
    inputs.files(fixtureDir.file("fixtures.json"), fixtureDir.file("chromium.golden.json"), fixtureDir.file("motion.fixtures.json"), fixtureDir.file("scroll-motion.json"))
    inputs.dir(layout.projectDirectory.dir("../../../../spec/focus/scenarios"))
    inputs.file(layout.projectDirectory.file("../../../../spec/focus/key-scenarios.json"))
    inputs.files(layout.projectDirectory.file("../../../../spec/focus/reach-scenarios.json"), layout.projectDirectory.file("../../../../spec/focus/spatial-scenarios.json"))
    inputs.file(layout.projectDirectory.file("../../../../spec/focus/spatial-geometry-scenarios.json"))
    inputs.file(layout.projectDirectory.file("../../../../spec/input/controlled-scenarios.json"))
    inputs.file(fixtureDir.file("focus/paint.json"))
    inputs.file(fixtureDir.file("ui-trace.json"))
    inputs.file(fixtureDir.file("remote.expected.json"))
    inputs.file(fixtureDir.file("kiln34.golden.json"))
    inputs.file(fixtureDir.file("svg-gradient.golden.json"))
    inputs.file(fixtureDir.file("roots.golden.json"))
    inputs.file(fixtureDir.file("width.golden.json"))
    inputs.file(fixtureDir.file("placed.golden.json"))
    inputs.file(fixtureDir.file("themes.golden.json"))
    inputs.file(fixtureDir.file("variants.golden.json"))
    inputs.file(fixtureDir.file("scroll.cases.json"))
    inputs.files(fixtureDir.file("kiln48.cases.json"), fixtureDir.file("kiln48.golden.json"))
    inputs.files(fixtureDir.file("kiln52.cases.json"), fixtureDir.file("kiln52.golden.json"))
    inputs.file(fixtureDir.file("platform.cases.json"))
    inputs.file(fixtureDir.file("granularity.json"))
    providers.systemProperty("kiln.variants.case").orNull?.let { systemProperty("kiln.variants.case", it) }
    inputs.dir(layout.projectDirectory.dir("../../../../docs/evidence/kiln-08b"))
    systemProperty("kiln.layout.fixtures", fixtureDir.asFile.absolutePath)
    systemProperty("kiln.evidence.dir", layout.projectDirectory.dir("../../../../docs/evidence/kiln-08b").asFile.absolutePath)
    systemProperty("kiln.generated.home.dir", layout.buildDirectory.dir("generated/home-tests").get().asFile.absolutePath)
    systemProperty("kiln.generated.ui.dir", layout.buildDirectory.dir("generated/ui-tests").get().asFile.absolutePath)
    systemProperty("kiln.generated.prop-lazy.dir", layout.buildDirectory.dir("generated/prop-lazy-tests").get().asFile.absolutePath)
    providers.gradleProperty("layoutTolerance").orNull?.let { systemProperty("kiln.layout.tolerance", it) }
    providers.systemProperty("kiln.roborazzi.record").orNull?.let { systemProperty("kiln.roborazzi.record", it) }
    testLogging.showStandardStreams = true
}

// Everything the CLI loads while it compiles: a change to any of it must regenerate the sources.
val compilerSources = files(
    "../../.nvmrc",
    "../../pnpm-lock.yaml",
    fileTree("../../spec") { include("css/catalog.json", "css/dialect.json", "css/tokens-v2.json", "diagnostics.json") },
    fileTree("../../../../core") { include("ir/**", "style/**", "logic/**", "parse/**", "target/**", "api/*.d.ts", "api/keys.json", "package.json") },
    fileTree("../../../../cli") { include("bin/**", "src/**", "types.d.ts", "prelude.d.ts", "package.json") },
    fileTree("../../../../targets") { include("compose/emit/**", "compose/index.ts", "compose/check.ts", "compose/platforms.d.ts", "web/platforms.d.ts", "compose/package.json", "web/emit/**", "web/index.ts", "web/package.json") },
)

// Compile the same application contract exercised by the Chromium fixture.
val contracts = layout.projectDirectory.dir("../../../../fixtures/contracts")
val contractCompiler = layout.projectDirectory.dir("../../../../cli")
val contractOutput = layout.buildDirectory.dir("generated/contract-tests")
abstract class GenerateContracts : Exec() {
    @get:OutputDirectory
    abstract val destination: DirectoryProperty
}

val generateContractTestSources = tasks.register<GenerateContracts>("generateContractTestSources") {
    inputs.dir(contracts)
    inputs.files(compilerSources)
    destination.set(contractOutput)
    commandLine("node", contractCompiler.file("bin/kiln.mjs").asFile, "build",
        "--config", contracts.file("kiln.config.json").asFile, "--target", "compose",
        "--out", contractOutput.get().asFile)
}

val uiFixture = layout.projectDirectory.dir("../../../../fixtures/basic")
val uiOutput = layout.buildDirectory.dir("generated/ui-tests")
val generateUiTestSources = tasks.register<GenerateContracts>("generateUiTestSources") {
    inputs.files(fileTree(uiFixture) { exclude("node_modules/**") })
    inputs.files(compilerSources)
    destination.set(uiOutput)
    commandLine("node", contractCompiler.file("bin/kiln.mjs").asFile, "build",
        "--config", uiFixture.file("ui.kiln.config.json").asFile, "--target", "compose", "--out", uiOutput.get().asFile)
}

// KILN-15-FIX 6: голые `return;` в createEffect apply — реальная компиляция всех пяти форм
// из docs/reviews/KILN-15-R1.md (без фикса: «return type mismatch: expected 'Any?', actual 'Unit'»).
val effectReturnFixture = layout.projectDirectory.dir("../../../../fixtures/effect-return")
val effectReturnOutput = layout.buildDirectory.dir("generated/effect-return-tests")
val generateEffectReturnTestSources = tasks.register<GenerateContracts>("generateEffectReturnTestSources") {
    inputs.files(fileTree(effectReturnFixture) { exclude("node_modules/**") })
    inputs.files(compilerSources)
    destination.set(effectReturnOutput)
    commandLine("node", contractCompiler.file("bin/kiln.mjs").asFile, "build",
        "--config", effectReturnFixture.file("kiln.config.json").asFile, "--target", "compose", "--out", effectReturnOutput.get().asFile)
}

// KILN-17: lazy component props — a screen where only the focused card reads the signal.
// KILN-32: custom hooks, module state, context and the shared query cache; Chromium runs the same project in conformance/hooks.mjs.
val hooksFixture = layout.projectDirectory.dir("../../../../conformance/hooks-project")
val hooksOutput = layout.buildDirectory.dir("generated/hooks-tests")
val generateHooksTestSources = tasks.register<GenerateContracts>("generateHooksTestSources") {
    inputs.files(fileTree(hooksFixture) { exclude("node_modules/**") })
    inputs.files(compilerSources)
    destination.set(hooksOutput)
    commandLine("node", contractCompiler.file("bin/kiln.mjs").asFile, "build",
        "--config", hooksFixture.file("kiln.config.json").asFile, "--target", "compose", "--out", hooksOutput.get().asFile)
}

// KILN-75: `useSearch()` of the pages of a router; Chromium runs the same project in conformance/search.mjs.
val searchFixture = layout.projectDirectory.dir("../../../../conformance/search-project")
val searchOutput = layout.buildDirectory.dir("generated/search-tests")
val generateSearchTestSources = tasks.register<GenerateContracts>("generateSearchTestSources") {
    inputs.files(fileTree(searchFixture) { exclude("node_modules/**") })
    inputs.files(compilerSources)
    destination.set(searchOutput)
    commandLine("node", contractCompiler.file("bin/kiln.mjs").asFile, "build",
        "--config", searchFixture.file("kiln.config.json").asFile, "--target", "compose", "--out", searchOutput.get().asFile)
}

val granularityFixture = layout.projectDirectory.dir("../../../../conformance/kiln85-project")
val granularityOutput = layout.buildDirectory.dir("generated/granularity-tests")
val generateGranularityTestSources = tasks.register<GenerateContracts>("generateGranularityTestSources") {
    inputs.dir(granularityFixture)
    inputs.files(compilerSources)
    destination.set(granularityOutput)
    commandLine("node", contractCompiler.file("bin/kiln.mjs").asFile, "build",
        "--config", granularityFixture.file("kiln.config.json").asFile, "--target", "compose", "--out", granularityOutput.get().asFile)
}

// KILN-79: a button with a name of its own is one node for accessibility.
val kiln79Fixture = layout.projectDirectory.dir("../../../../conformance/kiln79-project")
val kiln79Output = layout.buildDirectory.dir("generated/kiln79-tests")
val generateKiln79TestSources = tasks.register<GenerateContracts>("generateKiln79TestSources") {
    inputs.files(fileTree(kiln79Fixture) { exclude("node_modules/**") })
    inputs.files(compilerSources)
    destination.set(kiln79Output)
    commandLine("node", contractCompiler.file("bin/kiln.mjs").asFile, "build",
        "--config", kiln79Fixture.file("kiln.config.json").asFile, "--target", "compose", "--out", kiln79Output.get().asFile)
}

// KILN-82: optional / nullable function props whose return type is nullable.
val kiln82Fixture = layout.projectDirectory.dir("../../../../conformance/kiln82-project")
val kiln82Output = layout.buildDirectory.dir("generated/kiln82-tests")
val generateKiln82TestSources = tasks.register<GenerateContracts>("generateKiln82TestSources") {
    inputs.files(fileTree(kiln82Fixture) { exclude("node_modules/**") })
    inputs.files(compilerSources)
    destination.set(kiln82Output)
    commandLine("node", contractCompiler.file("bin/kiln.mjs").asFile, "build",
        "--config", kiln82Fixture.file("kiln.config.json").asFile, "--target", "compose", "--out", kiln82Output.get().asFile)
}

// KILN-83: re-exported functions and custom hooks preserve optional, default, and rest parameters.
val kiln83Fixture = layout.projectDirectory.dir("../../../../conformance/kiln83-project")
val kiln83Output = layout.buildDirectory.dir("generated/kiln83-tests")
val generateKiln83TestSources = tasks.register<GenerateContracts>("generateKiln83TestSources") {
    inputs.files(fileTree(kiln83Fixture) { exclude("node_modules/**") })
    inputs.files(compilerSources)
    destination.set(kiln83Output)
    commandLine("node", contractCompiler.file("bin/kiln.mjs").asFile, "build",
        "--config", kiln83Fixture.file("kiln.config.json").asFile, "--target", "compose", "--out", kiln83Output.get().asFile)
}

// KILN-86: keyed by function name and value forms in For and VirtualList.
val kiln86Fixture = layout.projectDirectory.dir("../../../../conformance/kiln86-project")
val kiln86Output = layout.buildDirectory.dir("generated/kiln86-tests")
val generateKiln86TestSources = tasks.register<GenerateContracts>("generateKiln86TestSources") {
    inputs.files(fileTree(kiln86Fixture) { exclude("node_modules/**") })
    inputs.files(compilerSources)
    destination.set(kiln86Output)
    commandLine("node", contractCompiler.file("bin/kiln.mjs").asFile, "build",
        "--config", kiln86Fixture.file("kiln.config.json").asFile, "--target", "compose", "--out", kiln86Output.get().asFile)
}

// KILN-88: one press on a vertical smooth list whose next item is outside the viewport.
val kiln88Fixture = layout.projectDirectory.dir("../../../../conformance/kiln88-project")
val kiln88Output = layout.buildDirectory.dir("generated/kiln88-tests")
val generateKiln88TestSources = tasks.register<GenerateContracts>("generateKiln88TestSources") {
    inputs.files(fileTree(kiln88Fixture) { exclude("node_modules/**") })
    inputs.files(compilerSources)
    destination.set(kiln88Output)
    commandLine("node", contractCompiler.file("bin/kiln.mjs").asFile, "build",
        "--config", kiln88Fixture.file("kiln.config.json").asFile, "--target", "compose", "--out", kiln88Output.get().asFile)
}

val propLazyFixture = layout.projectDirectory.dir("../../../../fixtures/prop-lazy")
val propLazyOutput = layout.buildDirectory.dir("generated/prop-lazy-tests")
val generatePropLazyTestSources = tasks.register<GenerateContracts>("generatePropLazyTestSources") {
    inputs.files(fileTree(propLazyFixture) { exclude("node_modules/**") })
    inputs.files(compilerSources)
    destination.set(propLazyOutput)
    commandLine("node", contractCompiler.file("bin/kiln.mjs").asFile, "build",
        "--config", propLazyFixture.file("kiln.config.json").asFile, "--target", "compose",
        "--out", propLazyOutput.get().asFile)
}

val scenarioOutput = layout.buildDirectory.dir("generated/scenario-tests")
val generateScenarioTestSources = tasks.register<GenerateContracts>("generateScenarioTestSources") {
    inputs.files(fileTree(uiFixture) { exclude("node_modules/**") })
    inputs.files(compilerSources)
    destination.set(scenarioOutput)
    commandLine("node", contractCompiler.file("bin/kiln.mjs").asFile, "build",
        "--config", uiFixture.file("scenario.kiln.config.json").asFile, "--target", "compose", "--out", scenarioOutput.get().asFile)
}

val compiledParityOutput = layout.buildDirectory.dir("generated/compiled-parity-tests")
val generateCompiledParityTestSources = tasks.register<GenerateContracts>("generateCompiledParityTestSources") {
    inputs.file(layout.projectDirectory.file("../../../../conformance/scripts/generate-compiled-parity.mjs"))
    inputs.file(layout.projectDirectory.file("../../../../conformance/fixtures.json"))
    inputs.file(layout.projectDirectory.file("src/test/resources/compiled-parity-extra.golden.json"))
    inputs.files(compilerSources)
    destination.set(compiledParityOutput)
    commandLine("node", layout.projectDirectory.file("../../../../conformance/scripts/generate-compiled-parity.mjs").asFile,
        compiledParityOutput.get().asFile)
}

val compiledVariantsOutput = layout.buildDirectory.dir("generated/compiled-variants-tests")
val generateCompiledVariantsTestSources = tasks.register<GenerateContracts>("generateCompiledVariantsTestSources") {
    inputs.file(layout.projectDirectory.file("../../../../conformance/scripts/generate-compiled-variants.mjs"))
    inputs.file(layout.projectDirectory.file("../../../../conformance/variants.cases.mjs"))
    inputs.files(compilerSources)
    destination.set(compiledVariantsOutput)
    commandLine("node", layout.projectDirectory.file("../../../../conformance/scripts/generate-compiled-variants.mjs").asFile,
        compiledVariantsOutput.get().asFile)
}

val compiledScrollOutput = layout.buildDirectory.dir("generated/compiled-scroll-tests")
val generateCompiledScrollTestSources = tasks.register<GenerateContracts>("generateCompiledScrollTestSources") {
    inputs.file(layout.projectDirectory.file("../../../../conformance/scripts/generate-compiled-scroll.mjs"))
    inputs.file(layout.projectDirectory.file("../../../../conformance/scripts/scroll-screens.mjs"))
    inputs.files(compilerSources)
    destination.set(compiledScrollOutput)
    commandLine("node", layout.projectDirectory.file("../../../../conformance/scripts/generate-compiled-scroll.mjs").asFile,
        compiledScrollOutput.get().asFile)
}

val compiledBehaviourOutput = layout.buildDirectory.dir("generated/compiled-behaviour-tests")
val generateCompiledBehaviourTestSources = tasks.register<GenerateContracts>("generateCompiledBehaviourTestSources") {
    inputs.file(layout.projectDirectory.file("../../../../conformance/scripts/generate-compiled-behaviour.mjs"))
    inputs.file(layout.projectDirectory.file("../../../../conformance/scripts/behaviour-screens.mjs"))
    inputs.file(layout.projectDirectory.file("../../../../docs/guide/reference/key-controls.md"))
    inputs.files(compilerSources)
    destination.set(compiledBehaviourOutput)
    commandLine("node", layout.projectDirectory.file("../../../../conformance/scripts/generate-compiled-behaviour.mjs").asFile,
        compiledBehaviourOutput.get().asFile)
}

val compiledPlatformOutput = layout.buildDirectory.dir("generated/compiled-platform-tests")
val generateCompiledPlatformTestSources = tasks.register<GenerateContracts>("generateCompiledPlatformTestSources") {
    inputs.file(layout.projectDirectory.file("../../../../conformance/scripts/generate-compiled-platform.mjs"))
    inputs.file(layout.projectDirectory.file("../../../../conformance/scripts/platform-screens.mjs"))
    inputs.file(layout.projectDirectory.file("../../../../conformance/scripts/prune-screens.mjs"))
    inputs.files(compilerSources)
    destination.set(compiledPlatformOutput)
    commandLine("node", layout.projectDirectory.file("../../../../conformance/scripts/generate-compiled-platform.mjs").asFile,
        compiledPlatformOutput.get().asFile)
}

// KILN-50: styles which switch over content which stays; the field of Plasma walked by the remote.
val compiledSwitchOutput = layout.buildDirectory.dir("generated/compiled-switch-tests")
val generateCompiledSwitchTestSources = tasks.register<GenerateContracts>("generateCompiledSwitchTestSources") {
    inputs.file(layout.projectDirectory.file("../../../../conformance/scripts/generate-compiled-switch.mjs"))
    inputs.file(layout.projectDirectory.file("../../../../conformance/scripts/switch-screens.mjs"))
    inputs.files(compilerSources)
    destination.set(compiledSwitchOutput)
    commandLine("node", layout.projectDirectory.file("../../../../conformance/scripts/generate-compiled-switch.mjs").asFile,
        compiledSwitchOutput.get().asFile)
}

// KILN-33: the recipe of rows of cards and the form with a dialog, walked by the remote; Chromium walks them in conformance/remote.mjs.
val compiledRemoteOutput = layout.buildDirectory.dir("generated/compiled-remote-tests")
val generateCompiledRemoteTestSources = tasks.register<GenerateContracts>("generateCompiledRemoteTestSources") {
    inputs.file(layout.projectDirectory.file("../../../../conformance/scripts/generate-compiled-remote.mjs"))
    inputs.file(layout.projectDirectory.file("../../../../conformance/scripts/remote-screens.mjs"))
    inputs.file(layout.projectDirectory.file("../../../../docs/guide/reference/lists.md"))
    inputs.dir(layout.projectDirectory.dir("../../../../fixtures/eval28/profile"))
    inputs.files(compilerSources)
    destination.set(compiledRemoteOutput)
    commandLine("node", layout.projectDirectory.file("../../../../conformance/scripts/generate-compiled-remote.mjs").asFile,
        compiledRemoteOutput.get().asFile)
}

// KILN-47: the table of component roots, the same as conformance/roots.mjs shows in Chromium.
val compiledRootsOutput = layout.buildDirectory.dir("generated/compiled-roots-tests")
val generateCompiledRootsTestSources = tasks.register<GenerateContracts>("generateCompiledRootsTestSources") {
    inputs.file(layout.projectDirectory.file("../../../../conformance/scripts/generate-compiled-roots.mjs"))
    inputs.file(layout.projectDirectory.file("../../../../conformance/scripts/roots-project.mjs"))
    inputs.files(compilerSources)
    destination.set(compiledRootsOutput)
    commandLine("node", layout.projectDirectory.file("../../../../conformance/scripts/generate-compiled-roots.mjs").asFile,
        compiledRootsOutput.get().asFile)
}

// KILN-73: sizes in motion between lengths and percentages; Chromium in conformance/width.mjs.
val compiledWidthOutput = layout.buildDirectory.dir("generated/compiled-width-tests")
val generateCompiledWidthTestSources = tasks.register<GenerateContracts>("generateCompiledWidthTestSources") {
    inputs.file(layout.projectDirectory.file("../../../../conformance/scripts/generate-compiled-width.mjs"))
    inputs.file(layout.projectDirectory.file("../../../../conformance/scripts/width-project.mjs"))
    inputs.files(compilerSources)
    destination.set(compiledWidthOutput)
    commandLine("node", layout.projectDirectory.file("../../../../conformance/scripts/generate-compiled-width.mjs").asFile,
        compiledWidthOutput.get().asFile)
}

// KILN-74: absolute component roots whose geometry their state selects; Chromium in conformance/placed.mjs.
val compiledPlacedOutput = layout.buildDirectory.dir("generated/compiled-placed-tests")
val generateCompiledPlacedTestSources = tasks.register<GenerateContracts>("generateCompiledPlacedTestSources") {
    inputs.file(layout.projectDirectory.file("../../../../conformance/scripts/generate-compiled-placed.mjs"))
    inputs.file(layout.projectDirectory.file("../../../../conformance/scripts/placed-project.mjs"))
    inputs.files(compilerSources)
    destination.set(compiledPlacedOutput)
    commandLine("node", layout.projectDirectory.file("../../../../conformance/scripts/generate-compiled-placed.mjs").asFile,
        compiledPlacedOutput.get().asFile)
}

// KILN-76: percentages of known and unknown sizes; Chromium in conformance/percent.mjs.
val compiledPercentOutput = layout.buildDirectory.dir("generated/compiled-percent-tests")
val generateCompiledPercentTestSources = tasks.register<GenerateContracts>("generateCompiledPercentTestSources") {
    inputs.file(layout.projectDirectory.file("../../../../conformance/scripts/generate-compiled-percent.mjs"))
    inputs.file(layout.projectDirectory.file("../../../../conformance/scripts/percent-project.mjs"))
    inputs.files(compilerSources)
    destination.set(compiledPercentOutput)
    commandLine("node", layout.projectDirectory.file("../../../../conformance/scripts/generate-compiled-percent.mjs").asFile,
        compiledPercentOutput.get().asFile)
}

// KILN-78: `calc()` as Chromium computes it; Chromium in conformance/calc.mjs.
val compiledCalcOutput = layout.buildDirectory.dir("generated/compiled-calc-tests")
val generateCompiledCalcTestSources = tasks.register<GenerateContracts>("generateCompiledCalcTestSources") {
    inputs.file(layout.projectDirectory.file("../../../../conformance/scripts/generate-compiled-calc.mjs"))
    inputs.file(layout.projectDirectory.file("../../../../conformance/scripts/calc-project.mjs"))
    inputs.files(compilerSources)
    destination.set(compiledCalcOutput)
    commandLine("node", layout.projectDirectory.file("../../../../conformance/scripts/generate-compiled-calc.mjs").asFile,
        compiledCalcOutput.get().asFile)
}

// KILN-80: single-value positions and `scale(0)` as Chromium renders them; Chromium in conformance/position-scale.mjs.
val compiledPositionScaleOutput = layout.buildDirectory.dir("generated/compiled-position-scale-tests")
val generateCompiledPositionScaleTestSources = tasks.register<GenerateContracts>("generateCompiledPositionScaleTestSources") {
    inputs.file(layout.projectDirectory.file("../../../../conformance/scripts/generate-compiled-position-scale.mjs"))
    inputs.file(layout.projectDirectory.file("../../../../conformance/scripts/position-scale-project.mjs"))
    inputs.files(compilerSources)
    destination.set(compiledPositionScaleOutput)
    commandLine("node", layout.projectDirectory.file("../../../../conformance/scripts/generate-compiled-position-scale.mjs").asFile,
        compiledPositionScaleOutput.get().asFile)
}

// KILN-34: screens as a person writes them from llms.txt; Chromium shows the same ones in conformance/kiln34.mjs.
val compiledKiln34Output = layout.buildDirectory.dir("generated/compiled-kiln34-tests")
val generateCompiledKiln34TestSources = tasks.register<GenerateContracts>("generateCompiledKiln34TestSources") {
    inputs.file(layout.projectDirectory.file("../../../../conformance/scripts/generate-compiled-kiln34.mjs"))
    inputs.file(layout.projectDirectory.file("../../../../conformance/scripts/kiln34-project.mjs"))
    inputs.dir(layout.projectDirectory.dir("../../../../fixtures/kiln34"))
    inputs.files(compilerSources)
    destination.set(compiledKiln34Output)
    commandLine("node", layout.projectDirectory.file("../../../../conformance/scripts/generate-compiled-kiln34.mjs").asFile,
        compiledKiln34Output.get().asFile)
}

// KILN-48: scroll containers with padding and lists with `itemSize`; Chromium in conformance/kiln48.mjs.
val compiledKiln48Output = layout.buildDirectory.dir("generated/compiled-kiln48-tests")
val generateCompiledKiln48TestSources = tasks.register<GenerateContracts>("generateCompiledKiln48TestSources") {
    inputs.file(layout.projectDirectory.file("../../../../conformance/scripts/generate-compiled-kiln48.mjs"))
    inputs.file(layout.projectDirectory.file("../../../../conformance/scripts/kiln48-project.mjs"))
    inputs.dir(layout.projectDirectory.dir("../../../../fixtures/kiln48"))
    inputs.files(compilerSources)
    destination.set(compiledKiln48Output)
    commandLine("node", layout.projectDirectory.file("../../../../conformance/scripts/generate-compiled-kiln48.mjs").asFile,
        compiledKiln48Output.get().asFile)
}

// KILN-52: `.a:state .b`; Chromium in conformance/kiln52.mjs.
val compiledKiln52Output = layout.buildDirectory.dir("generated/compiled-kiln52-tests")
val generateCompiledKiln52TestSources = tasks.register<GenerateContracts>("generateCompiledKiln52TestSources") {
    inputs.file(layout.projectDirectory.file("../../../../conformance/scripts/generate-compiled-kiln52.mjs"))
    inputs.file(layout.projectDirectory.file("../../../../conformance/scripts/kiln52-project.mjs"))
    inputs.dir(layout.projectDirectory.dir("../../../../fixtures/kiln52"))
    inputs.files(compilerSources)
    destination.set(compiledKiln52Output)
    commandLine("node", layout.projectDirectory.file("../../../../conformance/scripts/generate-compiled-kiln52.mjs").asFile,
        compiledKiln52Output.get().asFile)
}

// KILN-62: `<linearGradient>`; Chromium in conformance/svg-gradient.mjs.
val compiledSvgGradientOutput = layout.buildDirectory.dir("generated/compiled-svg-gradient-tests")
val generateCompiledSvgGradientTestSources = tasks.register<GenerateContracts>("generateCompiledSvgGradientTestSources") {
    inputs.file(layout.projectDirectory.file("../../../../conformance/scripts/generate-compiled-svg-gradient.mjs"))
    inputs.file(layout.projectDirectory.file("../../../../conformance/scripts/svg-gradient-project.mjs"))
    inputs.dir(layout.projectDirectory.dir("../../../../fixtures/svg-gradient"))
    inputs.files(compilerSources)
    destination.set(compiledSvgGradientOutput)
    commandLine("node", layout.projectDirectory.file("../../../../conformance/scripts/generate-compiled-svg-gradient.mjs").asFile,
        compiledSvgGradientOutput.get().asFile)
}

val homeFixture = layout.projectDirectory.dir("../../../../bench/ui-proto/kiln-home")
val homeOutput = layout.buildDirectory.dir("generated/home-tests")
val generateHomeTestSources = tasks.register<GenerateContracts>("generateHomeTestSources") {
    inputs.files(fileTree(homeFixture.dir("web")), homeFixture.file("kiln.config.json"))
    inputs.files(compilerSources)
    destination.set(homeOutput)
    commandLine("node", contractCompiler.file("bin/kiln.mjs").asFile, "build",
        "--config", homeFixture.file("kiln.config.json").asFile, "--target", "compose", "--out", homeOutput.get().asFile)
    doLast {
        // Namespace generated TV Home test copy to avoid Screen_HomeKt collision with ui-tests
        homeOutput.get().asFile.walkTopDown().filter { it.isFile && it.extension == "kt" }.forEach { f ->
            val updated = f.readText()
                .replace("package kiln.generated.", "package kiln.generated.benchhome.")
                .replace("import kiln.generated.", "import kiln.generated.benchhome.")
                .replace("kiln.generated.m_screens.", "kiln.generated.benchhome.m_screens.")
            f.writeText(updated)
        }
    }
}

// KILN-23: the screen of the Plasma prototype itself, whose motion order its TSX describes.
val plasmaFixture = layout.projectDirectory.dir("../../../../bench/ui-proto/kiln-plasma")
val plasmaOutput = layout.buildDirectory.dir("generated/plasma-tests")
val generatePlasmaTestSources = tasks.register<GenerateContracts>("generatePlasmaTestSources") {
    inputs.files(fileTree(plasmaFixture.dir("web")), plasmaFixture.file("kiln.config.json"))
    inputs.files(compilerSources)
    destination.set(plasmaOutput)
    commandLine("node", contractCompiler.file("bin/kiln.mjs").asFile, "build",
        "--config", plasmaFixture.file("kiln.config.json").asFile, "--target", "compose", "--out", plasmaOutput.get().asFile)
    doLast {
        // Its own namespace: the other home screen is a `Screen_Home` too.
        plasmaOutput.get().asFile.walkTopDown().filter { it.isFile && it.extension == "kt" }.forEach { f ->
            val updated = f.readText()
                .replace("package kiln.generated.", "package kiln.generated.benchplasma.")
                .replace("import kiln.generated.", "import kiln.generated.benchplasma.")
                .replace("kiln.generated.m_screens.", "kiln.generated.benchplasma.m_screens.")
            f.writeText(updated)
        }
    }
}

// KILN-22: the screen with covered pictures and baked scrims, in a package of its own.
val paintFixture = layout.projectDirectory.dir("../../../../fixtures/paint-cover")
val paintCoverOutput = layout.buildDirectory.dir("generated/paint-cover-tests")
val generatePaintCoverTestSources = tasks.register<GenerateContracts>("generatePaintCoverTestSources") {
    inputs.files(fileTree(paintFixture) { exclude("node_modules/**") })
    inputs.files(compilerSources)
    destination.set(paintCoverOutput)
    commandLine("node", contractCompiler.file("bin/kiln.mjs").asFile, "build",
        "--config", paintFixture.file("kiln.config.json").asFile, "--target", "compose",
        "--out", paintCoverOutput.get().asFile)
    doLast {
        paintCoverOutput.get().asFile.walkTopDown().filter { it.isFile && it.extension == "kt" }.forEach { f ->
            f.writeText(f.readText().replace("kiln.generated.", "kiln.generated.paint."))
        }
    }
}

val compiledKiln34AssetsOutput = layout.buildDirectory.dir("generated/compiled-kiln34-assets")
val syncCompiledKiln34Assets = tasks.register<Sync>("syncCompiledKiln34Assets") {
    dependsOn(generateCompiledKiln34TestSources)
    from(compiledKiln34Output.map { it.dir("assets") })
    into(compiledKiln34AssetsOutput)
}

android.sourceSets.named("test") {
    assets.srcDir(compiledKiln34AssetsOutput.get().asFile)
}
tasks.matching { it.name.startsWith("merge") && it.name.endsWith("UnitTestAssets") }.configureEach {
    dependsOn(syncCompiledKiln34Assets)
}

abstract class GenerateKeyTable : DefaultTask() {
    @get:InputFile abstract val table: RegularFileProperty
    @get:OutputDirectory abstract val destination: DirectoryProperty

    @TaskAction fun generate() {
        val rows = groovy.json.JsonSlurper().parse(table.get().asFile) as Map<*, *>
        val output = destination.file("app/kiln/runtime/KilnKeyTable.kt").get().asFile
        output.parentFile.mkdirs()
        output.writeText(buildString {
            appendLine("package app.kiln.runtime")
            appendLine("internal val kilnAndroidKeys = mapOf(")
            for ((name, value) in rows) {
                val row = value as List<*>
                val kind = row.getOrNull(2) ?: ""
                val quoted = groovy.json.JsonOutput.toJson(name).replace("$", "\\$")
                for (code in row[0] as List<*>) appendLine("    $code to ($quoted to \"$kind\"),")
            }
            appendLine(")")
        })
    }
}

val generateKeyTable = tasks.register<GenerateKeyTable>("generateKeyTable") {
    table.set(layout.projectDirectory.file("../../../../core/api/keys.json"))
    destination.set(layout.buildDirectory.dir("generated/key-table"))
}

androidComponents.onVariants { variant ->
    variant.sources.kotlin?.addGeneratedSourceDirectory(generateKeyTable, GenerateKeyTable::destination)
    variant.hostTests[com.android.build.api.variant.HostTestBuilder.UNIT_TEST_TYPE]?.sources?.kotlin?.let { kt ->
        kt.addGeneratedSourceDirectory(generateContractTestSources, GenerateContracts::destination)
        kt.addGeneratedSourceDirectory(generateUiTestSources, GenerateContracts::destination)
        kt.addGeneratedSourceDirectory(generateEffectReturnTestSources, GenerateContracts::destination)
        kt.addGeneratedSourceDirectory(generateScenarioTestSources, GenerateContracts::destination)
        kt.addGeneratedSourceDirectory(generatePropLazyTestSources, GenerateContracts::destination)
        kt.addGeneratedSourceDirectory(generateKiln88TestSources, GenerateContracts::destination)
        kt.addGeneratedSourceDirectory(generateHooksTestSources, GenerateContracts::destination)
        kt.addGeneratedSourceDirectory(generateSearchTestSources, GenerateContracts::destination)
        kt.addGeneratedSourceDirectory(generateGranularityTestSources, GenerateContracts::destination)
        kt.addGeneratedSourceDirectory(generateCompiledParityTestSources, GenerateContracts::destination)
        kt.addGeneratedSourceDirectory(generateHomeTestSources, GenerateContracts::destination)
        kt.addGeneratedSourceDirectory(generateKiln79TestSources, GenerateContracts::destination)
        kt.addGeneratedSourceDirectory(generateKiln82TestSources, GenerateContracts::destination)
        kt.addGeneratedSourceDirectory(generateKiln83TestSources, GenerateContracts::destination)
        kt.addGeneratedSourceDirectory(generateKiln86TestSources, GenerateContracts::destination)
        kt.addGeneratedSourceDirectory(generatePlasmaTestSources, GenerateContracts::destination)
        kt.addGeneratedSourceDirectory(generateCompiledVariantsTestSources, GenerateContracts::destination)
        kt.addGeneratedSourceDirectory(generateCompiledScrollTestSources, GenerateContracts::destination)
        kt.addGeneratedSourceDirectory(generateCompiledBehaviourTestSources, GenerateContracts::destination)
        kt.addGeneratedSourceDirectory(generateCompiledSwitchTestSources, GenerateContracts::destination)
        kt.addGeneratedSourceDirectory(generateCompiledPlatformTestSources, GenerateContracts::destination)
        kt.addGeneratedSourceDirectory(generatePaintCoverTestSources, GenerateContracts::destination)
        kt.addGeneratedSourceDirectory(generateCompiledRemoteTestSources, GenerateContracts::destination)
        kt.addGeneratedSourceDirectory(generateCompiledKiln34TestSources, GenerateContracts::destination)
        kt.addGeneratedSourceDirectory(generateCompiledKiln48TestSources, GenerateContracts::destination)
        kt.addGeneratedSourceDirectory(generateCompiledKiln52TestSources, GenerateContracts::destination)
        kt.addGeneratedSourceDirectory(generateCompiledSvgGradientTestSources, GenerateContracts::destination)
        kt.addGeneratedSourceDirectory(generateCompiledRootsTestSources, GenerateContracts::destination)
        kt.addGeneratedSourceDirectory(generateCompiledWidthTestSources, GenerateContracts::destination)
        kt.addGeneratedSourceDirectory(generateCompiledPlacedTestSources, GenerateContracts::destination)
        kt.addGeneratedSourceDirectory(generateCompiledPercentTestSources, GenerateContracts::destination)
        kt.addGeneratedSourceDirectory(generateCompiledCalcTestSources, GenerateContracts::destination)
        kt.addGeneratedSourceDirectory(generateCompiledPositionScaleTestSources, GenerateContracts::destination)
    }
}
