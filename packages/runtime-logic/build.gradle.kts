plugins {
    id("org.jetbrains.kotlin.jvm") version "2.4.21"
}

group = "app.kiln"
version = "0.1.0"

kotlin { jvmToolchain(21) }

dependencies {
    api("org.jetbrains.kotlinx:kotlinx-coroutines-core:1.11.0")
    testImplementation("junit:junit:4.13.2")
}

val logicDiffOutput = layout.buildDirectory.dir("generated/logic-diff")

abstract class GenerateLogicDiff : Exec() {
    @get:OutputDirectory
    abstract val destination: DirectoryProperty
}

val generateLogicDiffSources = tasks.register<GenerateLogicDiff>("generateLogicDiffSources") {
    inputs.files(
        fileTree("../logic/src"),
        fileTree("../logic/test"),
        file("../logic/package.json"),
        fileTree("../ir/src"),
        file("../ir/package.json"),
        fileTree("../runtime-web/src"),
        file("../runtime-web/package.json"),
        file("../../package.json"),
        file("../../pnpm-lock.yaml"),
    )
    destination.set(logicDiffOutput)
    commandLine(
        "node",
        layout.projectDirectory.file("../logic/test/generate-diff.ts").asFile,
        "--kt-out",
        logicDiffOutput.get().asFile,
    )
}

sourceSets.named("test") {
    kotlin.srcDir(generateLogicDiffSources.flatMap { it.destination })
}

tasks.withType<Test>().configureEach {
    providers.systemProperty("kiln.logic.diff.out").orNull?.let {
        systemProperty("kiln.logic.diff.out", it)
    }
    providers.systemProperty("kiln.number.parity.count").orNull?.let {
        systemProperty("kiln.number.parity.count", it)
    }
    testLogging.showStandardStreams = true
}
