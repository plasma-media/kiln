pluginManagement {
    includeBuild("../../../targets/compose/gradle-plugin")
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

rootProject.name = "ui-proto-kiln-plasma"
includeBuild("../../../targets/compose/runtime/logic")
includeBuild("../../../targets/compose/runtime/ui")
