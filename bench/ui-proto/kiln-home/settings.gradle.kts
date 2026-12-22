pluginManagement {
    includeBuild("../../../packages/gradle-plugin")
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

rootProject.name = "ui-proto-kiln-home"
includeBuild("../../../packages/runtime-logic")
includeBuild("../../../packages/runtime-compose")
