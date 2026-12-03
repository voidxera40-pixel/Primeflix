plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val appBaseUrl = (project.findProperty("APP_BASE_URL") as String?)?.takeIf { it.isNotBlank() }
    ?: System.getenv("APP_BASE_URL")?.takeIf { it.isNotBlank() }
    ?: ""

val cleanBaseUrl = appBaseUrl.trim().trimEnd('/')

android {
    namespace = "com.primeflix.app"
    compileSdk = 35

    defaultConfig {
        minSdk = 24
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"

        buildConfigField("String", "BASE_URL", "\"$cleanBaseUrl\"")
    }

    flavorDimensions += "app"
    productFlavors {
        create("netflix") {
            dimension = "app"
            applicationId = "com.primeflix.netflix"
            resValue("string", "app_name", "Netflix")
            buildConfigField("String", "START_PATH", "\"/?platform=net#/net\"")
        }
        create("spotify") {
            dimension = "app"
            applicationId = "com.primeflix.spotify"
            resValue("string", "app_name", "Spotify")
            buildConfigField("String", "START_PATH", "\"/?platform=spotify#/spotify\"")
        }
        create("primeanime") {
            dimension = "app"
            applicationId = "com.primeflix.primeanime"
            resValue("string", "app_name", "PrimeAnime")
            buildConfigField("String", "START_PATH", "\"/?platform=primeanime#/primeanime\"")
        }
        create("primeflix") {
            dimension = "app"
            applicationId = "com.primeflix.hub"
            resValue("string", "app_name", "PRIMEFLIX")
            buildConfigField("String", "START_PATH", "\"/\"")
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
        }
        debug {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        buildConfig = true
    }

    lint {
        abortOnError = false
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("androidx.webkit:webkit:1.12.1")
}
