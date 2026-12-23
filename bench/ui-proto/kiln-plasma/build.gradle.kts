plugins {
    id("com.android.application") version "9.5.1"
    id("org.jetbrains.kotlin.plugin.compose") version "2.4.21"
    id("app.kiln.android")
}

// Раскладка flex: "flexbox" (Google FlexBox) или своя Kiln. Переменную читает и компилятор Kiln.
val flexContainer = providers.environmentVariable("KILN_FLEX_CONTAINER").orElse("flexbox").get()

android {
    namespace = "app.plasmatv.proto.kilnplasma"
    compileSdk { version = release(37) { minorApiLevel = 1 } }

    defaultConfig {
        applicationId = if (flexContainer == "flexbox") "app.plasmatv.proto.kilnplasma.flexbox" else "app.plasmatv.proto.kilnplasma.kilnflex"
        minSdk = 28
        targetSdk = 37
        versionCode = 1
        versionName = "0.1.0"
        manifestPlaceholders["appLabel"] = if (flexContainer == "flexbox") "Kiln FlexBox" else "Kiln KilnFlex"
        ndk {
            abiFilters += listOf("armeabi-v7a", "arm64-v8a", "x86")
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            signingConfig = signingConfigs.getByName("debug")
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro",
            )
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

providers.gradleProperty("kilnComposeReports").orNull?.let { dir ->
    composeCompiler {
        reportsDestination.set(file(dir))
        metricsDestination.set(file(dir))
    }
}

kiln {
    config.set(layout.projectDirectory.file("kiln.config.json"))
    cli.set(layout.projectDirectory.file("../../../cli/bin/kiln.mjs"))
    compilerInputs.from(layout.projectDirectory.files("../../../.nvmrc", "../../../pnpm-lock.yaml"))
    compilerInputs.from(fileTree("../../../spec") {
        include("css/catalog.json", "css/dialect.json", "css/tokens-v2.json", "diagnostics.json")
    })
    compilerInputs.from(fileTree("../../../core") { include("parse/**", "ir/**", "style/**", "logic/**", "target/**", "api/*.d.ts", "package.json") })
    compilerInputs.from(fileTree("../../../cli") { include("src/**", "types.d.ts", "prelude.d.ts", "package.json") })
    compilerInputs.from(fileTree("../../../targets") { include("compose/emit/**", "compose/index.ts", "compose/check.ts", "compose/platforms.d.ts", "web/platforms.d.ts", "compose/package.json", "web/emit/**", "web/index.ts", "web/package.json") })
}

dependencies {
    implementation(platform("androidx.compose:compose-bom:2026.12.00"))
    implementation("androidx.compose.foundation:foundation")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.activity:activity-compose:1.13.0")
    implementation("app.kiln:kiln-runtime-compose:0.1.0")
}
