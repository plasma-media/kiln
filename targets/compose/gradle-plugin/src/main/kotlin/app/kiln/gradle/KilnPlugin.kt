package app.kiln.gradle

import com.android.build.api.variant.ApplicationAndroidComponentsExtension
import org.gradle.api.Plugin
import org.gradle.api.Project
import org.gradle.api.file.ConfigurableFileCollection
import org.gradle.api.file.RegularFileProperty
import org.gradle.api.provider.Property

abstract class KilnExtension {
    abstract val config: RegularFileProperty
    abstract val cli: RegularFileProperty
    abstract val nodeExecutable: Property<String>
    abstract val compilerInputs: ConfigurableFileCollection
}

class KilnPlugin : Plugin<Project> {
    override fun apply(project: Project) {
        val kiln = project.extensions.create("kiln", KilnExtension::class.java)
        kiln.nodeExecutable.convention("node")
        project.pluginManager.withPlugin("com.android.application") {
            val android = project.extensions.getByType(ApplicationAndroidComponentsExtension::class.java)
            android.onVariants { variant ->
                val suffix = variant.name.replaceFirstChar { it.uppercaseChar() }
                val list = project.tasks.register("listKiln${suffix}Inputs", KilnInputsTask::class.java) { task ->
                    task.config.set(kiln.config)
                    task.cli.set(kiln.cli)
                    task.nodeExecutable.set(kiln.nodeExecutable)
                    task.inputList.set(project.layout.buildDirectory.file("intermediates/kiln/${variant.name}.inputs"))
                }
                val generate = project.tasks.register("compileKiln$suffix", KilnTask::class.java) { task ->
                    task.config.set(kiln.config)
                    task.cli.set(kiln.cli)
                    task.nodeExecutable.set(kiln.nodeExecutable)
                    task.compilerInputs.from(kiln.compilerInputs)
                    task.inputList.set(list.flatMap { it.inputList })
                    task.projectInputs.from(kiln.config.map { config ->
                        project.fileTree(config.asFile.parentFile) { tree ->
                            tree.exclude("**/node_modules/**", "**/build/**", "**/dist/**", "**/.git/**")
                        }
                    })
                    task.generatedDirectory.set(project.layout.buildDirectory.dir("generated/kiln/${variant.name}"))
                    task.generatedAssetsDirectory.set(project.layout.buildDirectory.dir("generated/kiln-assets/${variant.name}"))
                    task.baselineProfileDirectory.set(project.layout.buildDirectory.dir("generated/kiln-profile/${variant.name}"))
                }
                val output = generate.flatMap { it.generatedDirectory }
                project.tasks.matching { it.name == "compile${suffix}Kotlin" }.configureEach { compile ->
                    compile.doFirst {
                        val diagnostics = KilnDiagnostics(output.get().asFile, compile.logger)
                        compile.logging.addStandardErrorListener(diagnostics)
                        compile.logging.addStandardOutputListener(diagnostics)
                    }
                }
                checkNotNull(variant.sources.kotlin) { "Kiln requires AGP built-in Kotlin." }
                    .addGeneratedSourceDirectory(generate, KilnTask::generatedDirectory)
                variant.sources.assets?.addGeneratedSourceDirectory(generate, KilnTask::generatedAssetsDirectory)
                variant.sources.baselineProfiles?.addGeneratedSourceDirectory(generate, KilnTask::baselineProfileDirectory)
            }
        }
    }
}
