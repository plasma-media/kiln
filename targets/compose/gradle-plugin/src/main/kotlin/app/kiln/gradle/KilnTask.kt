package app.kiln.gradle

import java.io.ByteArrayOutputStream
import java.io.File
import javax.inject.Inject
import org.gradle.api.DefaultTask
import org.gradle.api.GradleException
import org.gradle.api.file.ConfigurableFileCollection
import org.gradle.api.file.DirectoryProperty
import org.gradle.api.file.RegularFileProperty
import org.gradle.api.provider.Property
import org.gradle.api.tasks.CacheableTask
import org.gradle.api.tasks.Input
import org.gradle.api.tasks.InputFile
import org.gradle.api.tasks.InputFiles
import org.gradle.api.tasks.OutputDirectory
import org.gradle.api.tasks.PathSensitive
import org.gradle.api.tasks.PathSensitivity
import org.gradle.api.tasks.TaskAction
import org.gradle.process.ExecOperations

@CacheableTask
abstract class KilnTask : DefaultTask() {
    @get:InputFile
    @get:PathSensitive(PathSensitivity.RELATIVE)
    abstract val config: RegularFileProperty

    @get:InputFile
    @get:PathSensitive(PathSensitivity.RELATIVE)
    abstract val cli: RegularFileProperty

    @get:Input
    abstract val nodeExecutable: Property<String>

    /** Value of `usePlatform()`; part of the cache key. */
    @get:Input
    val platform: String = "android"

    @get:InputFiles
    @get:PathSensitive(PathSensitivity.RELATIVE)
    abstract val compilerInputs: ConfigurableFileCollection

    @get:InputFiles
    @get:PathSensitive(PathSensitivity.RELATIVE)
    abstract val projectInputs: ConfigurableFileCollection

    /** Relative paths and hashes from [KilnInputsTask], including files outside the project folder. */
    @get:InputFile
    @get:PathSensitive(PathSensitivity.NONE)
    abstract val inputList: RegularFileProperty

    @get:OutputDirectory
    abstract val generatedDirectory: DirectoryProperty

    @get:OutputDirectory
    abstract val generatedAssetsDirectory: DirectoryProperty

    /** Rules of the baseline profile for the packages the compiler has printed. */
    @get:OutputDirectory
    abstract val baselineProfileDirectory: DirectoryProperty

    @get:Inject
    abstract val exec: ExecOperations

    @TaskAction
    fun compile() {
        val stderr = ByteArrayOutputStream()
        val outDir = generatedDirectory.get().asFile
        val result = exec.exec { spec ->
            spec.executable(nodeExecutable.get())
            spec.args(
                cli.get().asFile.absolutePath, "build",
                "--config", config.get().asFile.absolutePath,
                "--target", "compose",
                "--platform", platform,
                "--out", outDir.absolutePath,
            )
            spec.errorOutput = stderr
            spec.isIgnoreExitValue = true
        }
        stderr.toString(Charsets.UTF_8).lineSequence().filter { it.isNotBlank() }.forEach { line ->
            if (result.exitValue == 0) logger.warn(line) else logger.error(line)
        }
        if (result.exitValue != 0) throw GradleException("Kiln exited with code ${result.exitValue}.")
        val assetsOut = generatedAssetsDirectory.get().asFile
        if (assetsOut.exists()) assetsOut.deleteRecursively()
        assetsOut.mkdirs()
        val emittedAssets = outDir.resolve("assets")
        if (emittedAssets.isDirectory) {
            emittedAssets.copyRecursively(assetsOut, overwrite = true)
        }
        writeBaselineProfile(outDir, baselineProfileDirectory.get().asFile)
    }

    // `;` before `->`: after a single `*` profgen matches no method without it.
    // The packages are read from the output: `contractsPackage` may put a part of it anywhere.
    private fun writeBaselineProfile(generated: File, directory: File) {
        val declaration = Regex("^package\\s+([A-Za-z0-9_.]+)", RegexOption.MULTILINE)
        val packages = generated.walkTopDown()
            .filter { it.isFile && it.extension == "kt" }
            .mapNotNull { declaration.find(it.readText())?.groupValues?.get(1)?.replace('.', '/') }
            .toSortedSet()
        directory.deleteRecursively()
        directory.mkdirs()
        directory.resolve("kiln-baseline-prof.txt")
            .writeText(packages.joinToString("") { "HSPL$it/*;->**(**)**\nL$it/*;\n" })
    }
}
