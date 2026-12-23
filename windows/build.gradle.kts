import java.time.LocalDate
import java.time.format.DateTimeFormatter
import org.jetbrains.compose.desktop.application.dsl.TargetFormat

plugins {
    kotlin("jvm") version "2.1.20"
    id("org.jetbrains.compose") version "1.7.3"
    id("org.jetbrains.kotlin.plugin.compose") version "2.1.20"
}

group = "com.maluku.teyfey"
version = "1.0.0"

dependencies {
    implementation(compose.desktop.currentOs)
    implementation(compose.material3)
    implementation(compose.materialIconsExtended)
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-swing:1.9.0")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("org.json:json:20240303")
    implementation("com.google.code.gson:gson:2.11.0")
    implementation("com.google.zxing:core:3.5.3") // QR code of the test result
    // Video: VLC (must be installed on the PC, 64-bit)
    implementation("uk.co.caprica:vlcj:4.8.2")
    // Images
    implementation("io.coil-kt.coil3:coil-compose:3.0.4")
    implementation("io.coil-kt.coil3:coil-network-okhttp:3.0.4")

    // Test robot (src/test), see .github/workflows/test.yml
    testImplementation("junit:junit:4.13.2")
    @OptIn(org.jetbrains.compose.ExperimentalComposeLibrary::class)
    testImplementation(compose.uiTest)
}

// The tests use their own empty home folder, never your real login.
tasks.withType<Test>().configureEach {
    val home = layout.buildDirectory.dir("testhome").get().asFile
    doFirst { home.deleteRecursively(); home.mkdirs() }
    environment("APPDATA", "")
    systemProperty("user.home", home.absolutePath)
    systemProperty("teyfey.testvideo", System.getenv("TESTVIDEO") ?: "")
    systemProperty("teyfey.shots", layout.buildDirectory.dir("shots").get().asFile.absolutePath)
    maxHeapSize = "2g"
    testLogging {
        events("passed", "skipped", "failed")
        exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL
        showStandardStreams = true
    }
}

kotlin {
    jvmToolchain(17)
}

compose.desktop {
    application {
        mainClass = "com.maluku.teyfey.MainKt"
        // Build date + code version, shown at the bottom of Instellingen (to see if an update worked).
        val built = LocalDate.now().format(DateTimeFormatter.ofPattern("d-M-yyyy"))
        val sha = (System.getenv("GITHUB_SHA") ?: "lokaal").take(7)
        jvmArgs += listOf("-Xmx2g", "-Dfile.encoding=UTF-8", "-Dteyfey.built=$built", "-Dteyfey.sha=$sha")
        nativeDistributions {
            targetFormats(TargetFormat.Msi, TargetFormat.Dmg)
            packageName = "Teyfey"
            // MSI needs a higher version each build, otherwise it won't install over the old one
            packageVersion = "1.1.${System.getenv("GITHUB_RUN_NUMBER") ?: "0"}"
            vendor = "MALUKU"
            description = "Teyfey IPTV-speler"
            includeAllModules = true
            // VLC (libvlc + plugins) is copied in here by the GitHub workflow
            appResourcesRootDir.set(project.layout.projectDirectory.dir("appresources"))
            macOS {
                bundleID = "com.maluku.teyfey"
                // teyfey.icns is made from icon.png by the Mac workflow
                if (project.file("teyfey.icns").exists()) iconFile.set(project.file("teyfey.icns"))
            }
            windows {
                iconFile.set(project.file("icon.ico"))
                menu = true
                menuGroup = "Teyfey"
                shortcut = true
                dirChooser = true
                perUserInstall = true
                upgradeUuid = "6b7d2f1e-3c9a-4e55-9a7c-2f1d8c0e7a41"
            }
        }
    }
}
