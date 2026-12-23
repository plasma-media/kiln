package app.kiln.gradle

import java.io.ByteArrayOutputStream
import javax.inject.Inject
import org.gradle.api.DefaultTask
import org.gradle.api.file.RegularFileProperty
import org.gradle.api.provider.Property
import org.gradle.api.tasks.InputFile
import org.gradle.api.tasks.Internal
import org.gradle.api.tasks.OutputFile
import org.gradle.api.tasks.TaskAction
import org.gradle.process.ExecOperations
import org.gradle.work.DisableCachingByDefault

/**
 * Hashes of everything the compiler reads. Files imported from folders outside the project are only
 * known after the imports are followed, so this runs on every build and [KilnTask] takes the list
 * as an input of its up-to-date check and cache key.
 */
@DisableCachingByDefault(because = "Finds the inputs of the cached task")
abstract class KilnInputsTask : DefaultTask() {
    @get:InputFile
    abstract val config: RegularFileProperty

    @get:InputFile
    abstract val cli: RegularFileProperty

    @get:Internal
    abstract val nodeExecutable: Property<String>

    @get:OutputFile
    abstract val inputList: RegularFileProperty

    @get:Inject
    abstract val exec: ExecOperations

    init {
        outputs.upToDateWhen { false }
    }

    @TaskAction
    fun list() {
        val stdout = ByteArrayOutputStream()
        // A broken project is reported by the compile task; here the list is simply shorter.
        exec.exec { spec ->
            spec.executable(nodeExecutable.get())
            spec.args(cli.get().asFile.absolutePath, "inputs", "--config", config.get().asFile.absolutePath)
            spec.standardOutput = stdout
            spec.errorOutput = ByteArrayOutputStream()
            spec.isIgnoreExitValue = true
        }
        inputList.get().asFile.writeBytes(stdout.toByteArray())
    }
}
