plugins {
    id("com.android.application") version "9.5.1"
    id("org.jetbrains.kotlin.plugin.compose") version "2.4.21"
}

// -PbenchSuffix=.x installs a second build of the same flavor next to the first one (A/B runs).
val benchSuffix = providers.gradleProperty("benchSuffix").orNull ?: ""

android {
    namespace = "app.kiln.bench.svg"
    compileSdk { version = release(37) { minorApiLevel = 1 } }

    defaultConfig {
        applicationId = "app.kiln.bench.svg"
        minSdk = 28
        targetSdk = 37
        versionCode = 1
        versionName = "1"
    }

    flavorDimensions += "icons"
    productFlavors {
        // 0: no <svg>; 1: one icon; 9: logo and 8 icons. Everything else is identical.
        listOf("none" to 0, "one" to 1, "full" to 9).forEach { (name, count) ->
            create(name) {
                dimension = "icons"
                applicationIdSuffix = ".$name$benchSuffix"
                buildConfigField("int", "ICONS", count.toString())
                manifestPlaceholders["appLabel"] = "svg-$name$benchSuffix"
            }
        }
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
        buildConfig = true
    }
}

kotlin { jvmToolchain(21) }

dependencies {
    implementation(platform("androidx.compose:compose-bom:2026.12.00"))
    implementation("androidx.compose.foundation:foundation")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.activity:activity-compose:1.13.0")
    implementation("app.kiln:kiln-runtime-compose:0.1.0")
}
