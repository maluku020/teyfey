plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.maluku.chartman"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.maluku.chartman"
        minSdk = 26
        targetSdk = 34
        // GitHub Actions sets GITHUB_RUN_NUMBER: every build gets a higher version
        val run = System.getenv("GITHUB_RUN_NUMBER")?.toIntOrNull()
        versionCode = 100 + (run ?: 0)
        versionName = if (run != null) "1.$run" else "1.0-dev"
    }

    // Always the same key, so every update installs over the old app
    signingConfigs {
        create("chartman") {
            storeFile = rootProject.file("chartman.keystore")
            storePassword = "android"
            keyAlias = "androiddebugkey"
            keyPassword = "android"
        }
    }

    buildTypes {
        debug {
            signingConfig = signingConfigs.getByName("chartman")
        }
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("chartman")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
    lint {
        abortOnError = false
        checkReleaseBuilds = false
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
}
