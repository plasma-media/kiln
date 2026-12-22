pluginManagement {
    includeBuild("../../targets/compose/gradle-plugin")
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "bench-kiln-flex"
includeBuild("../../targets/compose/runtime/logic")
includeBuild("../../targets/compose/runtime/ui")
