plugins {
    id("org.jetbrains.kotlin.jvm") version "2.4.21"
}

group = "app.kiln"
version = "0.1.0"

kotlin { jvmToolchain(21) }

dependencies {
    api("org.jetbrains.kotlinx:kotlinx-coroutines-core:1.11.0")
    implementation("com.squareup.okhttp3:okhttp-coroutines:5.5.1")
    testImplementation("junit:junit:4.13.2")
    testImplementation("com.squareup.okhttp3:mockwebserver3:5.5.1")
    implementation("com.soil-kt.soil:query-core:1.0.0-alpha15")
}

val logicDiffOutput = layout.buildDirectory.dir("generated/logic-diff")

abstract class GenerateLogicDiff : Exec() {
    @get:OutputDirectory
    abstract val destination: DirectoryProperty
}

val generateLogicDiffSources = tasks.register<GenerateLogicDiff>("generateLogicDiffSources") {
    inputs.files(
        fileTree("../../../../core/logic"),
        fileTree("../../../../core/ir"),
        fileTree("../../../../core/test/logic"),
        file("../../../../core/package.json"),
        fileTree("../../../../conformance/logic"),
        fileTree("../../../../targets/web/runtime/src"),
        file("../../../../targets/web/runtime/package.json"),
        fileTree("../../../../targets/compose/emit"),
        fileTree("../../../../targets/web/emit"),
        file("../../../../package.json"),
        file("../../../../pnpm-lock.yaml"),
    )
    destination.set(logicDiffOutput)
    commandLine(
        "node",
        layout.projectDirectory.file("../../../../conformance/logic/generate-diff.ts").asFile,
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
    // Текст расхождения должен остаться в логе: XML-отчёт затирается следующим прогоном.
    testLogging.exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL
}
