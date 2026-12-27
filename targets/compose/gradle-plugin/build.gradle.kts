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

dependencies {
    testImplementation(gradleTestKit())
    testImplementation("org.testng:testng:7.10.2")
}

tasks.test {
    useTestNG()
    // KilnProfileTest reads the rules of the runtime: without this an edit of them leaves the task up to date.
    inputs.files("../runtime/ui/src/main/baseline-prof.txt")
    systemProperty("kiln.root", project.projectDir.resolve("../../..").canonicalPath)
    maxHeapSize = "512m"
}
