// KILN-12: one settings screen, built once per value of KILN_FLEX_CONTAINER.
plugins {
    id("com.android.application") version "9.5.1"
    id("org.jetbrains.kotlin.plugin.compose") version "2.4.21"
    id("app.kiln.android")
}

val container = providers.environmentVariable("KILN_FLEX_CONTAINER").orElse("flexbox").get()

android {
    namespace = "app.kiln.bench.flex"
    compileSdk { version = release(37) { minorApiLevel = 1 } }

    defaultConfig {
        // Both builds stay installed side by side.
        applicationId = "app.kiln.bench.flex.${container.replace("-", "")}"
        minSdk = 28
        targetSdk = 37
        versionCode = 1
        versionName = "0.1.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            signingConfig = signingConfigs.getByName("debug")
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_21
        targetCompatibility = JavaVersion.VERSION_21
    }

    buildFeatures {
        compose = true
    }
}

kotlin { jvmToolchain(21) }

kiln {
    config.set(layout.projectDirectory.file("kiln.config.json"))
    cli.set(layout.projectDirectory.file("../../cli/bin/kiln.mjs"))
    compilerInputs.from(fileTree("../../core") { include("parse/**", "ir/**", "style/**", "logic/**", "target/**") })
    compilerInputs.from(fileTree("../../cli") { include("src/**") })
    compilerInputs.from(fileTree("../../targets") { include("compose/emit/**", "compose/index.ts", "compose/check.ts", "compose/platforms.d.ts", "web/platforms.d.ts", "web/emit/**", "web/index.ts") })
}

dependencies {
    implementation(platform("androidx.compose:compose-bom:2026.12.00"))
    implementation("androidx.compose.foundation:foundation")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.activity:activity-compose:1.13.0")
    implementation("app.kiln:kiln-runtime-compose:0.1.0")
}
