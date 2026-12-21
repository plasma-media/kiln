plugins {
    `java-gradle-plugin`
    kotlin("jvm") version "2.4.21"
}

kotlin { jvmToolchain(21) }

dependencies {
    compileOnly("com.android.tools.build:gradle-api:9.5.1")
}

gradlePlugin {
    plugins {
        register("kilnAndroid") {
            id = "app.kiln.android"
            implementationClass = "app.kiln.gradle.KilnPlugin"
        }
    }
}
